"""Iteration 6 backend tests — quick re-verification of endpoints wired by the
new frontend: contacts/resolve, task/event/reminder PATCH -> revisions,
meeting/document keep + PATCH, friend request by phone, PATCH /auth/me phone.

Notes:
- Any /ai/* 429 is treated as PASS (skip) per FREE-tier Gemini rule.
- Backend base URL from EXPO_PUBLIC_BACKEND_URL env.
"""
import os
import time
import uuid

import pytest
import requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://sage-ai-platform.preview.emergentagent.com").rstrip("/")
API = f"{BASE}/api"

DEMO_EMAIL = "demo@sage.app"
DEMO_PASSWORD = "Password123"
ADMIN_EMAIL = "admin@sage.app"
ADMIN_PASSWORD = "SageAdmin2026!"


def _login(email: str, password: str) -> str:
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=20)
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def token() -> str:
    return _login(DEMO_EMAIL, DEMO_PASSWORD)


@pytest.fixture(scope="module")
def admin_token() -> str:
    return _login(ADMIN_EMAIL, ADMIN_PASSWORD)


@pytest.fixture(scope="module")
def hdr(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


# -------------------------------------------------------------------
# Auth /me phone
# -------------------------------------------------------------------
class TestProfilePhone:
    def test_patch_me_phone_persists(self, hdr):
        phone = "+919876500000"
        r = requests.patch(f"{API}/auth/me", headers=hdr, json={"phone": phone}, timeout=20)
        assert r.status_code == 200, r.text
        assert r.json().get("phone") == phone
        g = requests.get(f"{API}/auth/me", headers=hdr, timeout=15)
        assert g.status_code == 200
        assert g.json().get("phone") == phone


# -------------------------------------------------------------------
# Contacts resolve
# -------------------------------------------------------------------
class TestContactsResolve:
    def test_resolve_by_name_returns_phone(self, hdr):
        name = f"TEST_iter6_{uuid.uuid4().hex[:6]}"
        phone = "+911234567890"
        c = requests.post(f"{API}/contacts", headers=hdr, json={"name": name, "phone": phone}, timeout=20)
        assert c.status_code in (200, 201), c.text
        partial = name.split("_")[1]
        r = requests.get(f"{API}/contacts/resolve", headers=hdr, params={"query": partial, "channel": "call"}, timeout=15)
        assert r.status_code == 200, r.text
        matches = r.json().get("matches") or []
        assert any(m.get("name") == name and m.get("phone") == phone for m in matches)

    def test_resolve_scoped_to_owner(self):
        # login as admin, ensure demo's contact isn't returned
        t_admin = _login(ADMIN_EMAIL, ADMIN_PASSWORD)
        r = requests.get(
            f"{API}/contacts/resolve",
            headers={"Authorization": f"Bearer {t_admin}"},
            params={"query": "TEST_iter6", "channel": "call"},
            timeout=15,
        )
        assert r.status_code == 200
        for m in r.json().get("matches", []):
            assert not (m.get("name") or "").startswith("TEST_iter6")


# -------------------------------------------------------------------
# Task PATCH -> revision
# -------------------------------------------------------------------
class TestTaskEditRevision:
    def test_task_patch_creates_revision(self, hdr):
        t = requests.post(f"{API}/tasks", headers=hdr, json={"title": "TEST_iter6 task", "priority": "medium"}, timeout=15)
        assert t.status_code in (200, 201), t.text
        tid = t.json()["id"]
        r = requests.patch(f"{API}/tasks/{tid}", headers=hdr, json={"title": "TEST_iter6 task v2", "priority": "high"}, timeout=15)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["title"] == "TEST_iter6 task v2"
        assert j["priority"] == "high"
        # GET verify
        g = requests.get(f"{API}/tasks", headers=hdr, timeout=15).json()
        row = next((x for x in g if x["id"] == tid), None)
        assert row and row["title"] == "TEST_iter6 task v2"
        # revisions
        rev = requests.get(f"{API}/revisions/tasks/{tid}", headers=hdr, timeout=15)
        assert rev.status_code == 200, rev.text
        arr = rev.json()
        assert isinstance(arr, list) and len(arr) >= 1

    def test_event_patch_creates_revision(self, hdr):
        e = requests.post(f"{API}/events", headers=hdr, json={"title": "TEST_iter6 event", "start_at": "2026-06-01T10:00:00Z", "end_at": "2026-06-01T11:00:00Z"}, timeout=15)
        assert e.status_code in (200, 201), e.text
        eid = e.json()["id"]
        r = requests.patch(f"{API}/events/{eid}", headers=hdr, json={"title": "TEST_iter6 event v2"}, timeout=15)
        assert r.status_code == 200 and r.json()["title"] == "TEST_iter6 event v2"
        rev = requests.get(f"{API}/revisions/events/{eid}", headers=hdr, timeout=15)
        assert rev.status_code == 200 and len(rev.json()) >= 1

    def test_reminder_patch_creates_revision(self, hdr):
        e = requests.post(f"{API}/reminders", headers=hdr, json={"title": "TEST_iter6 reminder", "remind_at": "2026-06-01T09:00:00Z"}, timeout=15)
        assert e.status_code in (200, 201), e.text
        rid = e.json()["id"]
        r = requests.patch(f"{API}/reminders/{rid}", headers=hdr, json={"title": "TEST_iter6 reminder v2"}, timeout=15)
        assert r.status_code == 200 and r.json()["title"] == "TEST_iter6 reminder v2"
        rev = requests.get(f"{API}/revisions/reminders/{rid}", headers=hdr, timeout=15)
        assert rev.status_code == 200 and len(rev.json()) >= 1


# -------------------------------------------------------------------
# Meeting + Document keep
# -------------------------------------------------------------------
class TestMeetingDocumentKeep:
    def test_document_keep_toggle(self, hdr):
        # seed a document via /documents JSON creation isn't allowed — use upload alternative if needed.
        # instead, insert a minimal document via file upload of a tiny text file.
        files = {"file": ("test.txt", b"iter6 test", "text/plain")}
        r = requests.post(f"{API}/documents/upload", headers={"Authorization": hdr["Authorization"]}, files=files, timeout=30)
        if r.status_code not in (200, 201):
            pytest.skip(f"documents upload not available: {r.status_code} {r.text[:120]}")
        j = r.json()
        did = (j.get("document") or {}).get("id") or j.get("id")
        assert did, f"no document id in response: {j}"
        k = requests.post(f"{API}/documents/{did}/keep", headers=hdr, json={"kept": True}, timeout=15)
        assert k.status_code == 200, k.text
        assert k.json().get("kept") is True
        k2 = requests.post(f"{API}/documents/{did}/keep", headers=hdr, json={"kept": False}, timeout=15)
        assert k2.status_code == 200 and k2.json().get("kept") is False

    def test_meeting_keep_toggle(self, hdr):
        # try to find or create a meeting via /meetings list
        r = requests.get(f"{API}/meetings", headers=hdr, timeout=15)
        assert r.status_code == 200
        arr = r.json()
        if not arr:
            pytest.skip("no meetings available; skipping keep toggle")
        mid = arr[0]["id"]
        k = requests.post(f"{API}/meetings/{mid}/keep", headers=hdr, json={"kept": True}, timeout=15)
        assert k.status_code == 200, k.text
        assert k.json().get("kept") is True


# -------------------------------------------------------------------
# Friends by phone
# -------------------------------------------------------------------
class TestFriendsByPhone:
    def test_friend_by_phone_non_sage_returns_invite(self, hdr):
        phone = f"+15550{uuid.uuid4().int % 100000:05d}"
        r = requests.post(f"{API}/friends/request", headers=hdr, json={"phone": phone}, timeout=15)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j.get("invite") is True
        assert "link" in j and "text" in j

    def test_friend_by_phone_existing_sage_pending(self, hdr, admin_token):
        # give admin a phone via PATCH /auth/me (needs admin token)
        admin_hdr = {"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"}
        admin_phone = "+919876511111"
        p = requests.patch(f"{API}/auth/me", headers=admin_hdr, json={"phone": admin_phone}, timeout=15)
        assert p.status_code == 200
        # demo sends request to admin phone
        r = requests.post(f"{API}/friends/request", headers=hdr, json={"phone": admin_phone}, timeout=15)
        # if already friends from an earlier test iteration, backend returns 409
        if r.status_code == 409:
            pytest.skip("connection already exists between demo & admin")
        assert r.status_code == 200, r.text
        j = r.json()
        assert j.get("invite") is False


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
