"""Iteration 7 tests:
- GET /api/briefing/day (Daily briefing sections + overdue + completed)
- POST /api/schedule/query (Date-aware Ask Sage — Today/Tomorrow/This week/Next 7 days/Next week + non-date)
- Contacts hide/restore semantics for manual vs google source + import de-dup ignore
- Friend request lifecycle via GET /friends/{id}, POST /friends/{id}/respond (accept)
  and invalid / non-participant permission checks.
"""
import os
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://sage-ai-platform.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"


def _local_today(offset_min: int = 0) -> str:
    return (datetime.now(timezone.utc) + timedelta(minutes=offset_min)).date().isoformat()


# --------------- Fixtures ---------------
@pytest.fixture(scope="module")
def demo_headers():
    r = requests.post(f"{API}/auth/login", json={"email": "demo@sage.app", "password": "Password123"}, timeout=30)
    assert r.status_code == 200, f"demo login failed: {r.text}"
    return {"Authorization": f"Bearer {r.json()['access_token']}", "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def demo_user_id(demo_headers):
    me = requests.get(f"{API}/auth/me", headers=demo_headers, timeout=30)
    assert me.status_code == 200
    return me.json()["id"]


@pytest.fixture(scope="module")
def second_user():
    """Create a fresh secondary user for the friend-request flow."""
    email = f"TEST_iter7_fr+{uuid.uuid4().hex[:8]}@sage.app"
    password = "Password123"
    s = requests.post(f"{API}/auth/signup", json={"email": email, "password": password, "name": "Iter7 Tester"}, timeout=30)
    assert s.status_code in (200, 201), f"signup failed: {s.text}"
    token = s.json()["access_token"]
    uid = s.json()["user"]["id"]
    return {"email": email, "token": token, "headers": {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}, "id": uid}


# --------------- Briefing ---------------
class TestBriefingDay:
    def test_briefing_today_shape(self, demo_headers):
        today = _local_today(0)
        r = requests.get(f"{API}/briefing/day", params={"date": today, "offset": 0}, headers=demo_headers, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        for k in ("date", "weekday", "is_today", "counts", "all_day_events", "timed_events", "tasks_due", "overdue", "completed"):
            assert k in data, f"missing key {k}"
        assert data["date"] == today
        assert data["is_today"] is True
        assert set(data["counts"].keys()) == {"events", "tasks"}

    def test_today_task_and_event_in_sections(self, demo_headers):
        # Create a task due ~now and an event ~now
        now = datetime.now(timezone.utc)
        due = (now + timedelta(hours=1)).isoformat()
        start = (now + timedelta(hours=2)).isoformat()
        end = (now + timedelta(hours=3)).isoformat()
        task_title = f"TEST_iter7_task_today_{uuid.uuid4().hex[:6]}"
        event_title = f"TEST_iter7_event_today_{uuid.uuid4().hex[:6]}"
        t = requests.post(f"{API}/tasks", json={"title": task_title, "due_at": due, "priority": "medium"}, headers=demo_headers, timeout=30)
        assert t.status_code in (200, 201), t.text
        task_id = t.json()["id"]
        e = requests.post(f"{API}/events", json={"title": event_title, "start_at": start, "end_at": end}, headers=demo_headers, timeout=30)
        assert e.status_code in (200, 201), e.text
        event_id = e.json()["id"]

        today = _local_today(0)
        b = requests.get(f"{API}/briefing/day", params={"date": today, "offset": 0}, headers=demo_headers, timeout=30).json()
        task_ids = [x["id"] for x in b["tasks_due"]]
        assert task_id in task_ids, f"created task not in tasks_due (ids: {task_ids})"
        ev_ids = [x["id"] for x in b["timed_events"]] + [x["id"] for x in b["all_day_events"]]
        assert event_id in ev_ids
        assert b["counts"]["tasks"] >= 1 and b["counts"]["events"] >= 1

        # cleanup
        requests.delete(f"{API}/tasks/{task_id}", headers=demo_headers, timeout=30)
        requests.delete(f"{API}/events/{event_id}", headers=demo_headers, timeout=30)

    def test_overdue_task_and_completed(self, demo_headers):
        now = datetime.now(timezone.utc)
        overdue_due = (now - timedelta(days=1)).isoformat()
        title = f"TEST_iter7_overdue_{uuid.uuid4().hex[:6]}"
        t = requests.post(f"{API}/tasks", json={"title": title, "due_at": overdue_due}, headers=demo_headers, timeout=30)
        assert t.status_code in (200, 201), t.text
        tid = t.json()["id"]

        today = _local_today(0)
        b = requests.get(f"{API}/briefing/day", params={"date": today, "offset": 0}, headers=demo_headers, timeout=30).json()
        over_ids = [x["id"] for x in b["overdue"]]
        assert tid in over_ids, f"overdue task not surfaced. overdue ids: {over_ids}"

        # Mark completed -> should move out of overdue & into completed for today
        pr = requests.patch(f"{API}/tasks/{tid}", json={"status": "completed", "completed_at": now.isoformat()}, headers=demo_headers, timeout=30)
        assert pr.status_code in (200, 204), pr.text
        b2 = requests.get(f"{API}/briefing/day", params={"date": today, "offset": 0}, headers=demo_headers, timeout=30).json()
        assert tid not in [x["id"] for x in b2["overdue"]]
        # Completed section for the DUE day (yesterday), since completed_at may be today
        yesterday = (datetime.now(timezone.utc) - timedelta(days=1)).date().isoformat()
        by = requests.get(f"{API}/briefing/day", params={"date": today, "offset": 0}, headers=demo_headers, timeout=30).json()
        by_y = requests.get(f"{API}/briefing/day", params={"date": yesterday, "offset": 0}, headers=demo_headers, timeout=30).json()
        completed_ids = [x["id"] for x in by["completed"]] + [x["id"] for x in by_y["completed"]]
        assert tid in completed_ids, f"completed task not found in completed section (today+yesterday). ids: {completed_ids}"

        # cleanup
        requests.delete(f"{API}/tasks/{tid}", headers=demo_headers, timeout=30)


# --------------- Schedule query (Ask Sage) ---------------
class TestScheduleQuery:
    def test_today(self, demo_headers):
        r = requests.post(f"{API}/schedule/query",
                          json={"text": "show my tasks for today", "date": _local_today(0), "offset": 0},
                          headers=demo_headers, timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["applicable"] is True
        assert d["range"] == "Today"
        assert d["want_tasks"] is True and d["want_events"] is False

    def test_tomorrow_events_only(self, demo_headers):
        r = requests.post(f"{API}/schedule/query",
                          json={"text": "what events do I have tomorrow", "date": _local_today(0), "offset": 0},
                          headers=demo_headers, timeout=30)
        d = r.json()
        assert d["applicable"] is True and d["range"] == "Tomorrow"
        assert d["want_events"] is True and d["want_tasks"] is False

    def test_this_week_mon_sun(self, demo_headers):
        r = requests.post(f"{API}/schedule/query",
                          json={"text": "what do I have this week", "date": _local_today(0), "offset": 0},
                          headers=demo_headers, timeout=30)
        d = r.json()
        assert d["applicable"] is True and d["range"] == "This week"
        start = datetime.fromisoformat(d["start"]).date()
        end = datetime.fromisoformat(d["end"]).date()
        assert start.weekday() == 0 and end.weekday() == 6
        assert (end - start).days == 6

    def test_next_7_days(self, demo_headers):
        r = requests.post(f"{API}/schedule/query",
                          json={"text": "next 7 days", "date": _local_today(0), "offset": 0},
                          headers=demo_headers, timeout=30)
        d = r.json()
        assert d["applicable"] is True and d["range"] == "Next 7 days"
        start = datetime.fromisoformat(d["start"]).date()
        end = datetime.fromisoformat(d["end"]).date()
        assert (end - start).days == 6

    def test_next_week(self, demo_headers):
        r = requests.post(f"{API}/schedule/query",
                          json={"text": "next week", "date": _local_today(0), "offset": 0},
                          headers=demo_headers, timeout=30)
        d = r.json()
        assert d["applicable"] is True and d["range"] == "Next week"
        start = datetime.fromisoformat(d["start"]).date()
        end = datetime.fromisoformat(d["end"]).date()
        assert start.weekday() == 0 and end.weekday() == 6
        # start must be strictly after this week's monday
        today = datetime.now(timezone.utc).date()
        monday = today - timedelta(days=today.weekday())
        assert start == monday + timedelta(days=7)

    def test_non_date_not_applicable(self, demo_headers):
        r = requests.post(f"{API}/schedule/query",
                          json={"text": "who is my dentist", "date": _local_today(0), "offset": 0},
                          headers=demo_headers, timeout=30)
        assert r.status_code == 200 and r.json() == {"applicable": False}

    def test_real_db_task_for_tomorrow(self, demo_headers):
        now = datetime.now(timezone.utc)
        tomorrow_dt = (now + timedelta(days=1)).replace(hour=12, minute=0, second=0, microsecond=0)
        title = f"TEST_iter7_tmr_{uuid.uuid4().hex[:6]}"
        t = requests.post(f"{API}/tasks", json={"title": title, "due_at": tomorrow_dt.isoformat()}, headers=demo_headers, timeout=30)
        assert t.status_code in (200, 201)
        tid = t.json()["id"]
        r = requests.post(f"{API}/schedule/query",
                          json={"text": "what tasks do I have tomorrow", "date": _local_today(0), "offset": 0},
                          headers=demo_headers, timeout=30)
        d = r.json()
        all_task_ids = [x["id"] for day in d["days"] for x in day["tasks"]]
        assert tid in all_task_ids
        requests.delete(f"{API}/tasks/{tid}", headers=demo_headers, timeout=30)


# --------------- Contacts hide/restore ---------------
class TestContacts:
    def test_manual_delete_removes(self, demo_headers):
        name = f"TEST_iter7_manual_{uuid.uuid4().hex[:6]}"
        r = requests.post(f"{API}/contacts", json={"name": name, "phone": "5551110000", "source": "manual"},
                          headers=demo_headers, timeout=30)
        assert r.status_code in (200, 201)
        cid = r.json()["id"]
        d = requests.delete(f"{API}/contacts/{cid}", headers=demo_headers, timeout=30)
        assert d.status_code == 200
        body = d.json()
        assert body.get("hidden") is False, body
        lst = requests.get(f"{API}/contacts", headers=demo_headers, timeout=30).json()
        assert cid not in [x["id"] for x in lst]

    def test_google_delete_hides_and_import_skips(self, demo_headers):
        ext = f"people/c{uuid.uuid4().hex[:8]}"
        name = f"TEST_iter7_gcontact_{uuid.uuid4().hex[:6]}"
        phone = "5552223333"
        email = f"iter7_g_{uuid.uuid4().hex[:6]}@example.com"
        r = requests.post(f"{API}/contacts", json={"name": name, "phone": phone, "email": email,
                                                    "source": "google", "external_id": ext},
                          headers=demo_headers, timeout=30)
        assert r.status_code in (200, 201), r.text
        cid = r.json()["id"]

        d = requests.delete(f"{API}/contacts/{cid}", headers=demo_headers, timeout=30)
        assert d.status_code == 200
        assert d.json().get("hidden") is True

        default_list = requests.get(f"{API}/contacts", headers=demo_headers, timeout=30).json()
        assert cid not in [x["id"] for x in default_list]

        hidden_list = requests.get(f"{API}/contacts", params={"hidden": "true"}, headers=demo_headers, timeout=30).json()
        assert cid in [x["id"] for x in hidden_list], "hidden contact should be listed with ?hidden=true"

        # Try re-importing the same google contact → should be skipped
        imp = requests.post(f"{API}/contacts/import",
                            json={"source": "google", "contacts": [
                                {"name": name, "phone": phone, "email": email, "external_id": ext}]},
                            headers=demo_headers, timeout=30)
        assert imp.status_code == 200, imp.text
        assert imp.json().get("skipped", 0) >= 1, imp.json()

        # Restore
        rs = requests.post(f"{API}/contacts/{cid}/restore", headers=demo_headers, timeout=30)
        assert rs.status_code == 200
        assert rs.json().get("hidden") is False
        default_list2 = requests.get(f"{API}/contacts", headers=demo_headers, timeout=30).json()
        assert cid in [x["id"] for x in default_list2]

        # cleanup: after restore it is a google contact — DELETE will hide again; ok for now
        requests.delete(f"{API}/contacts/{cid}", headers=demo_headers, timeout=30)

    def test_delete_contact_does_not_delete_related(self, demo_headers):
        # Create a manual contact + a task & event referencing nothing about the contact
        # (contacts and tasks are independent; verify tasks/events untouched after contact delete)
        name = f"TEST_iter7_related_{uuid.uuid4().hex[:6]}"
        r = requests.post(f"{API}/contacts", json={"name": name, "source": "manual", "phone": "5554446666"},
                          headers=demo_headers, timeout=30)
        cid = r.json()["id"]
        t = requests.post(f"{API}/tasks", json={"title": f"TEST_iter7_untouched_{uuid.uuid4().hex[:6]}"},
                          headers=demo_headers, timeout=30)
        tid = t.json()["id"]
        # delete contact
        requests.delete(f"{API}/contacts/{cid}", headers=demo_headers, timeout=30)
        # task still exists (verified via list)
        lst = requests.get(f"{API}/tasks", headers=demo_headers, timeout=30)
        assert lst.status_code == 200
        assert tid in [x["id"] for x in lst.json()], "task should be untouched by contact deletion"
        requests.delete(f"{API}/tasks/{tid}", headers=demo_headers, timeout=30)


# --------------- Friend request lifecycle ---------------
class TestFriendRequest:
    def test_pending_get_accept_notifications(self, second_user, demo_headers, demo_user_id):
        # user2 sends friend request to demo
        r = requests.post(f"{API}/friends/request", json={"email": "demo@sage.app"},
                          headers=second_user["headers"], timeout=30)
        assert r.status_code in (200, 409), r.text
        if r.status_code == 409:
            pytest.skip("Friendship already exists between demo and this test user (rare re-use)")
        req_id = r.json()["request_id"]

        # As demo — GET /friends/{id}
        g = requests.get(f"{API}/friends/{req_id}", headers=demo_headers, timeout=30)
        assert g.status_code == 200, g.text
        data = g.json()
        assert data["status"] == "pending"
        assert data["is_recipient"] is True
        assert "user" in data and "email" in data["user"]
        assert data["user"]["email"] == second_user["email"].lower()

        # Invalid id -> 404
        bad = requests.get(f"{API}/friends/doesnotexistid123", headers=demo_headers, timeout=30)
        assert bad.status_code == 404

        # A third user cannot access this request
        third = requests.post(f"{API}/auth/signup", json={
            "email": f"TEST_iter7_third+{uuid.uuid4().hex[:8]}@sage.app",
            "password": "Password123", "name": "Third"}, timeout=30)
        assert third.status_code in (200, 201)
        third_h = {"Authorization": f"Bearer {third.json()['access_token']}"}
        forbidden = requests.get(f"{API}/friends/{req_id}", headers=third_h, timeout=30)
        assert forbidden.status_code == 403

        # Accept
        resp = requests.post(f"{API}/friends/{req_id}/respond", json={"action": "accept"},
                             headers=demo_headers, timeout=30)
        assert resp.status_code == 200 and resp.json()["status"] == "accepted"

        # Both users get notified
        demo_notifs = requests.get(f"{API}/notifications", headers=demo_headers, timeout=30).json()
        u2_notifs = requests.get(f"{API}/notifications", headers=second_user["headers"], timeout=30).json()
        assert any(n.get("type") == "friend_accepted" for n in demo_notifs), "demo missing friend_accepted"
        assert any(n.get("type") == "friend_accepted" for n in u2_notifs), "user2 missing friend_accepted"

        # Both appear in each other's friends list
        demo_friends = requests.get(f"{API}/friends", headers=demo_headers, timeout=30).json()
        u2_friends = requests.get(f"{API}/friends", headers=second_user["headers"], timeout=30).json()
        assert any(f["user"]["email"] == second_user["email"].lower() for f in demo_friends["friends"])
        assert any(f["user"]["id"] == demo_user_id for f in u2_friends["friends"])

        # cleanup
        requests.delete(f"{API}/friends/{req_id}", headers=demo_headers, timeout=30)
