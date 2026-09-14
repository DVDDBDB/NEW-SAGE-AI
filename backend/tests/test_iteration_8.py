"""Iteration 8 tests: task/event detail endpoints, home ranking + overdue,
briefing real-data & no-data path, task completion, past events, scheduler-created
notifications with action_url.
"""
import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests

from conftest import API


# ---------------- helpers ----------------
def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _new_signup():
    email = f"TEST_iter8_{uuid.uuid4().hex[:8]}@sage.app"
    r = requests.post(f"{API}/auth/signup", json={
        "email": email, "password": "Password123", "name": "Iter8 Empty"
    }, timeout=30)
    assert r.status_code in (200, 201), r.text
    return email, r.json()["access_token"]


@pytest.fixture(scope="module")
def h(demo_headers):
    return demo_headers


@pytest.fixture(scope="module")
def created_ids(h):
    # Track ids we create for cleanup
    return {"tasks": [], "events": [], "projects": []}


def _cleanup(h, created_ids):
    for tid in created_ids["tasks"]:
        requests.delete(f"{API}/tasks/{tid}", headers=h, timeout=10)
    for eid in created_ids["events"]:
        requests.delete(f"{API}/events/{eid}", headers=h, timeout=10)
    for pid in created_ids["projects"]:
        requests.delete(f"{API}/projects/{pid}", headers=h, timeout=10)


# ---------------- Tests ----------------

class TestTaskEventDetail:
    """GET /api/tasks/{id} and /api/events/{id}: item, project_name, 404s."""

    def test_task_detail_and_project_name(self, h, created_ids):
        # Create project
        rp = requests.post(f"{API}/projects", headers=h, json={"name": "TEST_iter8_proj"}, timeout=10)
        assert rp.status_code == 200, rp.text
        pid = rp.json()["id"]
        created_ids["projects"].append(pid)

        # Create task linked to that project
        due = datetime.now(timezone.utc) + timedelta(hours=3)
        rt = requests.post(f"{API}/tasks", headers=h, json={
            "title": "TEST_iter8_detail_task", "priority": "high",
            "due_at": _iso(due), "project_id": pid
        }, timeout=10)
        assert rt.status_code == 200, rt.text
        tid = rt.json()["id"]
        created_ids["tasks"].append(tid)

        g = requests.get(f"{API}/tasks/{tid}", headers=h, timeout=10)
        assert g.status_code == 200, g.text
        body = g.json()
        assert body["id"] == tid
        assert body["title"] == "TEST_iter8_detail_task"
        assert body["priority"] == "high"
        assert body["project_id"] == pid
        assert body.get("project_name") == "TEST_iter8_proj"

    def test_task_not_found(self, h):
        r = requests.get(f"{API}/tasks/does-not-exist-xyz", headers=h, timeout=10)
        assert r.status_code == 404

    def test_event_detail_and_project_name(self, h, created_ids):
        rp = requests.post(f"{API}/projects", headers=h, json={"name": "TEST_iter8_ev_proj"}, timeout=10)
        pid = rp.json()["id"]
        created_ids["projects"].append(pid)

        start = datetime.now(timezone.utc) + timedelta(hours=2)
        end = start + timedelta(hours=1)
        re = requests.post(f"{API}/events", headers=h, json={
            "title": "TEST_iter8_detail_event",
            "start_at": _iso(start), "end_at": _iso(end),
            "project_id": pid
        }, timeout=10)
        assert re.status_code == 200, re.text
        eid = re.json()["id"]
        created_ids["events"].append(eid)

        g = requests.get(f"{API}/events/{eid}", headers=h, timeout=10)
        assert g.status_code == 200
        body = g.json()
        assert body["id"] == eid
        assert body["project_id"] == pid
        assert body.get("project_name") == "TEST_iter8_ev_proj"

    def test_event_not_found(self, h):
        r = requests.get(f"{API}/events/nonexistent-xyz", headers=h, timeout=10)
        assert r.status_code == 404


class TestHomeAndImportantRanking:
    """Home: important task ranking (overdue → due-soon → priority), no completed,
    next_event excludes past events."""

    def test_important_ranking_and_overdue_flag(self, created_ids):
        # Fresh user so ranking is deterministic (demo has other tasks).
        _, tok = _new_signup()
        h = {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}
        now = datetime.now(timezone.utc)
        # Create tasks: overdue-medium, upcoming-urgent, upcoming-low, completed-urgent
        overdue_r = requests.post(f"{API}/tasks", headers=h, json={
            "title": "TEST_iter8_overdue_med", "priority": "medium",
            "due_at": _iso(now - timedelta(hours=2))
        }, timeout=10)
        assert overdue_r.status_code == 200
        overdue_id = overdue_r.json()["id"]

        upcoming_urgent = requests.post(f"{API}/tasks", headers=h, json={
            "title": "TEST_iter8_up_urgent", "priority": "urgent",
            "due_at": _iso(now + timedelta(hours=5))
        }, timeout=10).json()["id"]

        upcoming_low = requests.post(f"{API}/tasks", headers=h, json={
            "title": "TEST_iter8_up_low", "priority": "low",
            "due_at": _iso(now + timedelta(hours=1))
        }, timeout=10).json()["id"]

        # Completed task, urgent — must NOT appear in important
        completed = requests.post(f"{API}/tasks", headers=h, json={
            "title": "TEST_iter8_completed_urgent", "priority": "urgent",
            "due_at": _iso(now - timedelta(hours=1)), "status": "completed"
        }, timeout=10).json()["id"]

        r = requests.get(f"{API}/home", headers=h, timeout=15)
        assert r.status_code == 200
        data = r.json()
        important = data["important_tasks"]
        ids = [t["id"] for t in important]

        # Completed must never appear
        assert completed not in ids

        # Overdue must come before upcoming ones
        idx_o = ids.index(overdue_id) if overdue_id in ids else -1
        idx_u = ids.index(upcoming_urgent) if upcoming_urgent in ids else -1
        idx_l = ids.index(upcoming_low) if upcoming_low in ids else -1
        assert idx_o != -1 and idx_u != -1 and idx_l != -1
        assert idx_o < idx_u, f"overdue should rank first: {ids}"
        # Within non-overdue: urgent should rank before low
        assert idx_u < idx_l, f"urgent should rank before low: {ids}"

        # overdue flag present
        overdue_row = next(t for t in important if t["id"] == overdue_id)
        assert overdue_row.get("overdue") is True
        up_row = next(t for t in important if t["id"] == upcoming_urgent)
        assert up_row.get("overdue") is False

    def test_next_event_excludes_past(self, h, created_ids):
        now = datetime.now(timezone.utc)
        # Past event
        past = requests.post(f"{API}/events", headers=h, json={
            "title": "TEST_iter8_past_event",
            "start_at": _iso(now - timedelta(hours=3)),
            "end_at": _iso(now - timedelta(hours=1)),
        }, timeout=10).json()["id"]
        created_ids["events"].append(past)

        # Future event
        future = requests.post(f"{API}/events", headers=h, json={
            "title": "TEST_iter8_future_event",
            "start_at": _iso(now + timedelta(hours=4)),
            "end_at": _iso(now + timedelta(hours=5)),
        }, timeout=10).json()["id"]
        created_ids["events"].append(future)

        r = requests.get(f"{API}/home", headers=h, timeout=10)
        ne = r.json().get("next_event")
        assert ne is not None
        # Next event id must be the future, not past (though other older events may exist);
        # verify: next_event.start_at >= now
        start_str = ne["start_at"]
        s = datetime.fromisoformat(start_str.replace("Z", "+00:00"))
        assert s >= now - timedelta(minutes=1), f"next_event is in the past: {start_str}"


class TestCompletionFlow:
    """PATCH /tasks/{id} status=completed sets completed_at; open clears it.
    Completed tasks removed from home important."""

    def test_complete_then_reopen(self, h, created_ids):
        now = datetime.now(timezone.utc)
        r = requests.post(f"{API}/tasks", headers=h, json={
            "title": "TEST_iter8_complete_flow", "priority": "high",
            "due_at": _iso(now + timedelta(hours=2))
        }, timeout=10)
        tid = r.json()["id"]
        created_ids["tasks"].append(tid)

        # Complete
        pc = requests.patch(f"{API}/tasks/{tid}", headers=h, json={"status": "completed"}, timeout=10)
        assert pc.status_code == 200
        assert pc.json().get("completed_at") is not None
        assert pc.json().get("status") == "completed"

        # Verify no longer in home important
        home = requests.get(f"{API}/home", headers=h, timeout=10).json()
        assert tid not in [t["id"] for t in home["important_tasks"]]

        # Verify appears under completed filter
        lc = requests.get(f"{API}/tasks?status=completed", headers=h, timeout=10)
        assert lc.status_code == 200
        assert tid in [t["id"] for t in lc.json()]

        # Reopen
        po = requests.patch(f"{API}/tasks/{tid}", headers=h, json={"status": "open"}, timeout=10)
        assert po.status_code == 200
        assert po.json().get("completed_at") in (None,)
        assert po.json().get("status") == "open"

        # Active filter includes it again
        la = requests.get(f"{API}/tasks?status=open", headers=h, timeout=10).json()
        assert tid in [t["id"] for t in la]


class TestBriefingWithData:
    """GET /api/ai/briefing?offset=0 must include real events, tasks_due,
    overdue, payments; 429 is a PASS."""

    def test_briefing_real_data(self, h, created_ids):
        now = datetime.now(timezone.utc)
        # Today's event (starting soon)
        ev = requests.post(f"{API}/events", headers=h, json={
            "title": "TEST_iter8_today_event",
            "start_at": _iso(now + timedelta(hours=2)),
            "end_at": _iso(now + timedelta(hours=3)),
        }, timeout=10).json()["id"]
        created_ids["events"].append(ev)

        # Task due later today (must be > now)
        tdue = requests.post(f"{API}/tasks", headers=h, json={
            "title": "TEST_iter8_task_due_today", "priority": "medium",
            "due_at": _iso(now + timedelta(hours=4))
        }, timeout=10).json()["id"]
        created_ids["tasks"].append(tdue)

        # Overdue task
        ovd = requests.post(f"{API}/tasks", headers=h, json={
            "title": "TEST_iter8_overdue_task", "priority": "high",
            "due_at": _iso(now - timedelta(days=1))
        }, timeout=10).json()["id"]
        created_ids["tasks"].append(ovd)

        # Electricity bill task due today
        bill = requests.post(f"{API}/tasks", headers=h, json={
            "title": "Electricity bill TEST_iter8", "priority": "high",
            "due_at": _iso(now + timedelta(hours=5))
        }, timeout=10).json()["id"]
        created_ids["tasks"].append(bill)

        r = requests.get(f"{API}/ai/briefing?offset=0", headers=h, timeout=60)
        if r.status_code == 429:
            pytest.skip("Gemini rate-limited (429) — pass per iter-8 rules")
        assert r.status_code == 200, r.text
        j = r.json()
        assert "context" in j
        ctx = j["context"]
        counts = ctx.get("counts", {})
        assert counts.get("events", 0) >= 1, f"events count should be >=1: {counts}"
        assert counts.get("tasks_due", 0) >= 2, f"tasks_due >=2 expected: {counts}"
        assert counts.get("overdue", 0) >= 1, f"overdue >=1 expected: {counts}"
        # Payment for bill
        payments_titles = [p["title"] for p in ctx.get("payments", [])]
        assert any("Electricity bill" in p for p in payments_titles), payments_titles
        # Briefing text should be non-empty and not the empty-day message
        text = j.get("briefing", "")
        assert text and text != "You have no scheduled tasks or events for today."


class TestBriefingNoData:
    """No-data user gets the exact empty message; no AI call is required."""

    def test_briefing_no_data_message(self):
        email, tok = _new_signup()
        headers = {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}
        r = requests.get(f"{API}/ai/briefing?offset=0", headers=headers, timeout=30)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["briefing"] == "You have no scheduled tasks or events for today.", j


class TestSchedulerNotifications:
    """Overdue-task and event-reminder notifications with correct action_url.
    Scheduler cadence 30s — allow ~40s."""

    def test_task_overdue_notification(self, h, created_ids):
        now = datetime.now(timezone.utc)
        # Task due 1 min in the past
        t = requests.post(f"{API}/tasks", headers=h, json={
            "title": "TEST_iter8_sched_overdue", "priority": "high",
            "due_at": _iso(now - timedelta(minutes=1))
        }, timeout=10).json()
        tid = t["id"]
        created_ids["tasks"].append(tid)

        expected_url = f"/task/{tid}"
        deadline = time.time() + 45
        found = None
        while time.time() < deadline:
            r = requests.get(f"{API}/notifications", headers=h, timeout=10)
            if r.status_code == 200:
                for n in r.json():
                    if (n.get("type") == "task_overdue"
                            and (n.get("data") or {}).get("action_url") == expected_url):
                        found = n
                        break
            if found:
                break
            time.sleep(4)
        assert found is not None, f"No task_overdue notification created for {tid} within 45s"

    def test_event_reminder_notification(self, h, created_ids):
        now = datetime.now(timezone.utc)
        rem = requests.post(f"{API}/events", headers=h, json={
            "title": "TEST_iter8_sched_event",
            "start_at": _iso(now + timedelta(minutes=30)),
            "end_at": _iso(now + timedelta(minutes=60)),
            "reminder_at": _iso(now - timedelta(minutes=1)),
        }, timeout=10).json()
        eid = rem["id"]
        created_ids["events"].append(eid)

        expected_url = f"/event/{eid}"
        deadline = time.time() + 45
        found = None
        while time.time() < deadline:
            r = requests.get(f"{API}/notifications", headers=h, timeout=10)
            if r.status_code == 200:
                for n in r.json():
                    if (n.get("type") == "event_reminder"
                            and (n.get("data") or {}).get("action_url") == expected_url):
                        found = n
                        break
            if found:
                break
            time.sleep(4)
        assert found is not None, f"No event_reminder notification for {eid} within 45s"


# ---------------- Final cleanup fixture ----------------
@pytest.fixture(scope="module", autouse=True)
def _cleanup_at_end(h, created_ids):
    yield
    _cleanup(h, created_ids)
