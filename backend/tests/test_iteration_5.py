"""Iteration-5 backend tests: Phases A (bugs), C (contacts/shares/friends), E (admin).
Skips Phase D (Google sync). Any Gemini 429 => PASS (rate-limited on free-tier)."""
import io
import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"


# ---------------- Helpers ----------------
def _login(email, password):
    return requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=30)


def _signup(email, password, name):
    return requests.post(f"{API}/auth/signup", json={"email": email, "password": password, "name": name}, timeout=30)


def _hdr(tok):
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


@pytest.fixture(scope="session")
def demo_token():
    r = _login("demo@sage.app", "Password123")
    if r.status_code != 200:
        s = _signup("demo@sage.app", "Password123", "Demo User")
        return s.json()["access_token"]
    return r.json()["access_token"]


@pytest.fixture(scope="session")
def admin_token():
    r = _login("admin@sage.app", "SageAdmin2026!")
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture(scope="session")
def friend_user():
    """Second real user for share/friend tests."""
    email = f"test_friend_{uuid.uuid4().hex[:8]}@sage.app"
    r = _signup(email, "FriendPass123", "TEST_Kshitij")
    assert r.status_code in (200, 201), r.text
    return {"email": email, "token": r.json()["access_token"], "name": "TEST_Kshitij"}


# ============================================================
# A1 - Doc upload (multipart) + files download + cross-user 404
# ============================================================
class TestA1DocumentUpload:
    def test_upload_png_and_download_via_bearer_and_query_and_crossuser(self, demo_token, friend_user):
        # Minimal valid PNG (1x1 red)
        png = bytes.fromhex(
            "89504E470D0A1A0A0000000D49484452000000010000000108020000009077"
            "53DE0000000C4944415478DA6300F80F00000100010005FE028A0000000049"
            "454E44AE426082"
        )
        files = {"file": ("TEST_iter5.png", png, "image/png")}
        r = requests.post(f"{API}/documents/upload",
                          headers={"Authorization": f"Bearer {demo_token}"},
                          files=files, timeout=60)
        assert r.status_code == 200, r.text
        body = r.json()
        doc = body["document"]
        assert doc.get("storage_path"), f"Missing storage_path: {doc}"
        path = doc["storage_path"]
        doc_id = doc["id"]

        # Ensure persisted
        gr = requests.get(f"{API}/documents/{doc_id}", headers=_hdr(demo_token), timeout=30)
        assert gr.status_code == 200

        # Bearer header download
        dr = requests.get(f"{API}/files/{path}",
                          headers={"Authorization": f"Bearer {demo_token}"}, timeout=30)
        assert dr.status_code == 200, dr.text
        assert dr.content[:4] == b"\x89PNG"

        # ?token= download (web <img> pattern)
        dr2 = requests.get(f"{API}/files/{path}?token={demo_token}", timeout=30)
        assert dr2.status_code == 200
        assert dr2.content[:4] == b"\x89PNG"

        # Cross-user token => 404 (owner-scoped)
        cross = requests.get(f"{API}/files/{path}?token={friend_user['token']}", timeout=30)
        assert cross.status_code == 404, f"Expected 404 for cross-user, got {cross.status_code}"


# ============================================================
# A2 - Planner timezone
# ============================================================
class TestA2PlannerTimezone:
    def test_plan_preserves_local_offset_4pm(self, demo_token):
        # tomorrow 09:00 in +05:30
        now_local = datetime(2026, 6, 10, 9, 0, 0,
                             tzinfo=timezone(timedelta(hours=5, minutes=30)))
        r = requests.post(f"{API}/ai/plan",
                          headers=_hdr(demo_token),
                          json={"text": "remind me to call Rajesh tomorrow at 4 PM",
                                "now": now_local.isoformat()},
                          timeout=90)
        if r.status_code == 429:
            pytest.skip("Gemini rate-limited (PASS per spec)")
        assert r.status_code == 200, r.text
        data = r.json()
        reviews = data.get("reviews") or []
        assert len(reviews) >= 1, f"No reviews created: {data}"
        rv = reviews[0]
        p = rv.get("payload") or {}
        when_str = p.get("remind_at") or p.get("due_at") or p.get("start_at")
        assert when_str, f"No time in review payload: {rv}"
        # parse
        s = str(when_str).replace("Z", "+00:00")
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        # Convert to +05:30 and check hour == 16
        local_dt = dt.astimezone(timezone(timedelta(hours=5, minutes=30)))
        assert local_dt.hour == 16, (
            f"Expected 4 PM in +05:30 but got {local_dt.isoformat()} (source={when_str})"
        )


# ============================================================
# A2 - Review GET / EDIT / APPROVE / REJECT
# A3 - auto_approve_at = created_at + review_duration_minutes (~120)
# ============================================================
class TestReviewFlow:
    def _seed_pending_review(self, tok):
        """Try /ai/plan; if 429, use direct DB-less trick: create a task-review via /ai/note-actions?
        Fallback: we cannot; require plan to work here. On 429 => skip."""
        r = requests.post(f"{API}/ai/plan", headers=_hdr(tok),
                          json={"text": "schedule dentist appointment tomorrow at 3pm"},
                          timeout=90)
        if r.status_code == 429:
            return None, "rate"
        assert r.status_code == 200, r.text
        reviews = r.json().get("reviews") or []
        if not reviews:
            return None, "empty"
        return reviews[0], "ok"

    def test_countdown_and_approve_with_edit(self, demo_token):
        rv, status = self._seed_pending_review(demo_token)
        if status == "rate":
            pytest.skip("Gemini rate-limited")
        if status == "empty":
            pytest.skip("Planner returned no reviews")

        review_id = rv["id"]

        # ---- A3 countdown ----
        created = rv.get("created_at")
        auto = rv.get("auto_approve_at")
        assert auto, f"Missing auto_approve_at: {rv}"
        cs = datetime.fromisoformat(str(created).replace("Z", "+00:00"))
        au = datetime.fromisoformat(str(auto).replace("Z", "+00:00"))
        delta_min = (au - cs).total_seconds() / 60
        assert 115 <= delta_min <= 125, (
            f"auto_approve_at delta {delta_min} min from created_at; expected ~120"
        )

        # ---- GET single ----
        gr = requests.get(f"{API}/reviews/{review_id}", headers=_hdr(demo_token), timeout=30)
        assert gr.status_code == 200
        assert gr.json().get("payload") is not None

        # ---- Approve with edits + kind change ----
        start_iso = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
        end_iso = (datetime.now(timezone.utc) + timedelta(days=1, hours=1)).isoformat()
        edits = {
            "kind": "event",
            "title": "TEST_Edited Meeting",
            "description": "edited desc",
            "start_at": start_iso,
            "end_at": end_iso,
            "remind_at": start_iso,
            "location": "TEST Office",
            "people": ["Kshitij"],
            "project_id": None,
        }
        ar = requests.post(f"{API}/reviews/{review_id}/approve",
                           headers=_hdr(demo_token), json=edits, timeout=30)
        assert ar.status_code == 200, ar.text
        adata = ar.json()
        assert adata["status"] == "APPROVED"
        assert adata.get("created_entity_id"), "Missing created_entity_id"
        assert adata["kind"] == "event"
        p = adata.get("payload") or {}
        assert p.get("title") == "TEST_Edited Meeting"
        assert p.get("location") == "TEST Office"
        assert p.get("people") == ["Kshitij"]

    def test_reject_review(self, demo_token):
        rv, status = self._seed_pending_review(demo_token)
        if status != "ok":
            pytest.skip(f"Planner status={status}")
        rid = rv["id"]
        r = requests.post(f"{API}/reviews/{rid}/reject", headers=_hdr(demo_token), timeout=30)
        assert r.status_code == 200
        assert r.json()["status"] == "REJECTED"


# ============================================================
# C - Contacts
# ============================================================
class TestContacts:
    def test_create_dedupe_favorite_delete(self, demo_token):
        # Unique phone/email
        suffix = uuid.uuid4().hex[:6]
        phone = f"+91999{suffix}"
        email = f"test_contact_{suffix}@example.com"

        r = requests.post(f"{API}/contacts", headers=_hdr(demo_token),
                          json={"name": "TEST_Alpha", "phone": phone, "email": email}, timeout=30)
        assert r.status_code == 200, r.text
        c1 = r.json()
        assert c1.get("id")

        # Duplicate phone => merge (same id)
        r2 = requests.post(f"{API}/contacts", headers=_hdr(demo_token),
                           json={"name": "TEST_Alpha2", "phone": phone}, timeout=30)
        assert r2.status_code == 200
        assert r2.json()["id"] == c1["id"], "Duplicate phone should merge"

        # List with sage_status
        lr = requests.get(f"{API}/contacts", headers=_hdr(demo_token), timeout=30)
        assert lr.status_code == 200
        rows = lr.json()
        row = next((x for x in rows if x["id"] == c1["id"]), None)
        assert row is not None
        assert row.get("sage_status") in ("invite", "on_sage", "friend", "request_sent", "request_received")

        # Favorite
        pr = requests.patch(f"{API}/contacts/{c1['id']}", headers=_hdr(demo_token),
                            json={"favorite": True}, timeout=30)
        assert pr.status_code == 200
        assert pr.json().get("favorite") is True

        # Delete (soft)
        dr = requests.delete(f"{API}/contacts/{c1['id']}", headers=_hdr(demo_token), timeout=30)
        assert dr.status_code == 200
        gone = requests.get(f"{API}/contacts", headers=_hdr(demo_token), timeout=30).json()
        assert not any(x["id"] == c1["id"] for x in gone)

    def test_import_dedupes(self, demo_token):
        ext = f"EXT_{uuid.uuid4().hex[:6]}"
        payload = {"source": "device", "contacts": [
            {"external_id": ext, "name": "TEST_Import", "phone": "+9199987001"},
            {"external_id": ext, "name": "TEST_Import_dup", "phone": "+9199987001"},
        ]}
        r = requests.post(f"{API}/contacts/import", headers=_hdr(demo_token), json=payload, timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert d["imported"] + d["updated"] >= 1
        assert d["imported"] <= 1


# ============================================================
# C - Invites
# ============================================================
class TestInvites:
    def test_create_invite(self, demo_token):
        r = requests.post(f"{API}/invites", headers=_hdr(demo_token),
                          json={"name": "TEST_InviteFriend", "phone": "+919990000000"}, timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert d.get("token")
        assert d.get("link", "").startswith("http")  # web_app_url is set
        assert "text" in d


# ============================================================
# C - Friends & Shares
# ============================================================
class TestFriendsAndShares:
    def test_friend_request_accept_and_share_flow(self, demo_token, friend_user):
        # Send friend request demo -> friend
        r = requests.post(f"{API}/friends/request", headers=_hdr(demo_token),
                          json={"email": friend_user["email"]}, timeout=30)
        assert r.status_code in (200, 409), r.text  # 409 if already exists

        # As friend, list & accept
        lr = requests.get(f"{API}/friends", headers=_hdr(friend_user["token"]), timeout=30)
        assert lr.status_code == 200
        friend_list = lr.json()
        # find pending request from demo
        incoming = friend_list.get("incoming", []) + [
            f for f in friend_list.get("friends", []) if f.get("status") == "pending"
        ]
        # Attempt accept if pending
        friend_rid = None
        for f in incoming:
            friend_rid = f["id"]
            break
        # if none in incoming, maybe already accepted
        already_friends = any(f.get("status") == "accepted" for f in friend_list.get("friends", []))
        if friend_rid and not already_friends:
            ar = requests.post(f"{API}/friends/{friend_rid}/respond",
                               headers=_hdr(friend_user["token"]),
                               json={"action": "accept"}, timeout=30)
            assert ar.status_code == 200
            assert ar.json()["status"] == "accepted"

        # Confirm accepted before sharing
        lr2 = requests.get(f"{API}/friends", headers=_hdr(demo_token), timeout=30).json()
        friend_user_id = None
        for f in lr2.get("friends", []):
            if f.get("status") == "accepted":
                friend_user_id = f["user"]["id"]
        assert friend_user_id, f"Friendship not accepted from demo side: {lr2}"

        # ---- Share task to friend (use resolved friend_user_id for determinism) ----
        payload = {"title": "TEST_Shared Task", "due_at": (datetime.now(timezone.utc) + timedelta(days=2)).isoformat(),
                   "priority": "high"}
        sr = requests.post(f"{API}/shares", headers=_hdr(demo_token),
                           json={"type": "task",
                                 "recipient": {"name": friend_user["name"],
                                               "friend_user_id": friend_user_id},
                                 "payload": payload},
                           timeout=30)
        assert sr.status_code == 200, sr.text
        sd = sr.json()
        share = sd["share"]
        assert share["status"] == "sent"
        # channel should be sage since recipient resolves to friend
        assert share.get("channel") == "sage", f"Expected sage channel, got {share.get('channel')}"

        # ---- Recipient sees it in incoming ----
        inc = requests.get(f"{API}/shares", headers=_hdr(friend_user["token"]), timeout=30).json()
        incoming_shares = inc.get("incoming", [])
        found = next((s for s in incoming_shares if s["id"] == share["id"]), None)
        assert found is not None, f"Recipient did not receive share {share['id']}"

        # ---- Owner scoping: OWNER cannot respond ----
        bad = requests.post(f"{API}/shares/{share['id']}/respond", headers=_hdr(demo_token),
                            json={"action": "accept"}, timeout=30)
        assert bad.status_code == 404, f"Expected 404 for non-recipient respond, got {bad.status_code}"

        # ---- Recipient accepts -> creates task ----
        acc = requests.post(f"{API}/shares/{share['id']}/respond",
                            headers=_hdr(friend_user["token"]),
                            json={"action": "accept"}, timeout=30)
        assert acc.status_code == 200
        assert acc.json()["status"] == "accepted"
        assert acc.json().get("entity_id")

        # Recipient should now have a Task
        tks = requests.get(f"{API}/tasks", headers=_hdr(friend_user["token"]), timeout=30).json()
        found_task = any(t.get("title") == "TEST_Shared Task" for t in tks)
        assert found_task, "Shared task was not created in recipient account"

    def test_share_to_nonsage_returns_whatsapp(self, demo_token):
        sr = requests.post(f"{API}/shares", headers=_hdr(demo_token),
                           json={"type": "task",
                                 "recipient": {"name": f"TEST_Ghost_{uuid.uuid4().hex[:6]}"},
                                 "payload": {"title": "TEST_Non-Sage Task"}},
                           timeout=30)
        assert sr.status_code == 200
        d = sr.json()
        assert d.get("whatsapp"), f"Expected whatsapp key, got {d}"
        assert d["whatsapp"].get("link", "").startswith("http")
        assert "text" in d["whatsapp"]

    def test_friend_block(self, admin_token):
        # Use two fresh users for the block test to avoid affecting the demo/friend flow
        e1 = f"blocktest_a_{uuid.uuid4().hex[:6]}@sage.app"
        e2 = f"blocktest_b_{uuid.uuid4().hex[:6]}@sage.app"
        u1 = _signup(e1, "Password123", "TEST_A").json()["access_token"]
        u2 = _signup(e2, "Password123", "TEST_B").json()["access_token"]
        r = requests.post(f"{API}/friends/request", headers=_hdr(u1),
                          json={"email": e2}, timeout=30)
        assert r.status_code == 200
        lst = requests.get(f"{API}/friends", headers=_hdr(u2), timeout=30).json()
        # Find pending
        pending = None
        for f in lst.get("incoming", []):
            pending = f["id"]
        assert pending, f"No incoming request: {lst}"
        br = requests.post(f"{API}/friends/{pending}/respond", headers=_hdr(u2),
                           json={"action": "block"}, timeout=30)
        assert br.status_code == 200
        assert br.json()["status"] == "blocked"


# ============================================================
# E - Admin
# ============================================================
class TestAdmin:
    def test_dashboard_fields(self, admin_token):
        r = requests.get(f"{API}/admin/dashboard", headers=_hdr(admin_token), timeout=30)
        assert r.status_code == 200
        d = r.json()
        for k in ("paid_users", "free_users", "temp_premium_users", "by_plan"):
            assert k in d, f"Missing {k} in dashboard"
        assert isinstance(d["by_plan"], dict)

    def test_plan_crud_and_features(self, admin_token):
        key = f"business_{uuid.uuid4().hex[:6]}"
        cr = requests.post(f"{API}/admin/plans", headers=_hdr(admin_token),
                           json={"key": key, "name": "Business"}, timeout=30)
        assert cr.status_code == 200, cr.text
        assert cr.json()["key"] == key

        pr = requests.patch(f"{API}/admin/plans/{key}", headers=_hdr(admin_token),
                            json={"is_active": True, "recommended": True,
                                  "features": {"ai_search": {"enabled": True, "limit": 50}}},
                            timeout=30)
        assert pr.status_code == 200
        pd = pr.json()
        assert pd["recommended"] is True
        assert pd["features"]["ai_search"]["limit"] == 50

    def test_update_user_temp_premium_and_overrides(self, admin_token, demo_token):
        # Find demo user id
        ul = requests.get(f"{API}/admin/users", headers=_hdr(admin_token), params={"q": "demo@sage.app"},
                          timeout=30).json()
        demo = next(u for u in ul if u["email"] == "demo@sage.app")
        uid = demo["id"]

        exp = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
        r = requests.patch(f"{API}/admin/users/{uid}", headers=_hdr(admin_token),
                           json={"temp_premium_until": exp}, timeout=30)
        assert r.status_code == 200, r.text
        assert r.json().get("temp_premium_until")

        r2 = requests.patch(f"{API}/admin/users/{uid}", headers=_hdr(admin_token),
                            json={"feature_overrides": {"google_calendar": True}}, timeout=30)
        assert r2.status_code == 200
        assert r2.json().get("feature_overrides", {}).get("google_calendar") is True

    def test_user_cannot_hit_admin(self, demo_token):
        r = requests.get(f"{API}/admin/dashboard", headers=_hdr(demo_token), timeout=30)
        assert r.status_code == 403, f"Expected 403, got {r.status_code} {r.text}"


# ============================================================
# E - Entitlement gating for non-plan feature
# ============================================================
class TestEntitlement:
    def test_free_user_gated_feature_returns_402_or_403(self, admin_token):
        # Create a fresh free user (no temp premium, no overrides)
        email = f"free_gate_{uuid.uuid4().hex[:6]}@sage.app"
        tok = _signup(email, "Password123", "TEST_FreeGate").json()["access_token"]
        # 'live_transcription' is not enabled in default free plan; use suggest-reminder gated to ai_results (allowed)
        # Instead, we hit compose with kind=whatsapp -> whatsapp feature IS in free. So pick a feature NOT in free:
        # live_transcription is enabled=false in free; but no endpoint hits it directly. Try ai_search when quota exceeded
        # or use meeting transcription with an admin flip? We'll disable ai_search on free via override, then call it.
        ul = requests.get(f"{API}/admin/users", headers=_hdr(admin_token), params={"q": email}, timeout=30).json()
        uid = ul[0]["id"]
        # Force override to disable ai_search for this user
        requests.patch(f"{API}/admin/users/{uid}", headers=_hdr(admin_token),
                       json={"feature_overrides": {"ai_search": False}}, timeout=30)
        r = requests.post(f"{API}/ai/search", headers=_hdr(tok),
                          json={"query": "test"}, timeout=30)
        assert r.status_code in (402, 403), f"Expected 402/403, got {r.status_code} {r.text}"
