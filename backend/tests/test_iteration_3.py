"""Iteration-3 tests: unified intent engine /api/ai/plan (reviews[] + actions[]),
editable review approval (task/event/note/project), complete_task intent,
settings persistence (auto_stop / autostop-*), library=/api/home regression."""
import time
import requests


AI_STATUS_OK = ("200", "429")  # 429 (rate-limit) = graceful pass per spec


# -------------------- /api/ai/plan (unified intent engine) --------------------
class TestUnifiedPlan:
    def test_plan_multi_command(self, api, demo_headers):
        text = ("remind me to call Rajesh tomorrow, whatsapp Pranali that I will "
                "reach by five, add a note buy milk, and find the quotation")
        r = requests.post(f"{api}/ai/plan", headers=demo_headers,
                          json={"text": text}, timeout=90)
        assert r.status_code in (200, 429), r.text
        if r.status_code == 429:
            import pytest
            pytest.skip("AI rate-limited (accepted as graceful pass)")
        data = r.json()
        assert "batch_id" in data and "reviews" in data and "actions" in data
        assert isinstance(data["reviews"], list) and isinstance(data["actions"], list)
        # reviews validation
        allowed_kinds = {"task", "event", "reminder", "note", "project"}
        allowed_status = {"PENDING_REVIEW", "NEEDS_ATTENTION"}
        for rv in data["reviews"]:
            assert rv.get("kind") in allowed_kinds, rv
            assert rv.get("status") in allowed_status, rv
            if rv.get("status") == "PENDING_REVIEW":
                assert rv.get("auto_approve_at"), rv
        # actions validation
        allowed_intents = {"search", "whatsapp", "email", "call", "music", "complete_task"}
        for a in data["actions"]:
            assert a.get("intent") in allowed_intents, a
        # There should be at least one persisted review AND one immediate action
        assert len(data["reviews"]) >= 1, data
        assert len(data["actions"]) >= 1, data
        # Store for reuse
        TestUnifiedPlan._first_review_id = data["reviews"][0]["id"] if data["reviews"] else None
        TestUnifiedPlan._batch_id = data["batch_id"]

    def test_plan_complete_task(self, api, demo_headers):
        # First create a task
        cr = requests.post(f"{api}/tasks", headers=demo_headers,
                           json={"title": "TEST_complete_target"}, timeout=15)
        assert cr.status_code in (200, 201)
        # Ask the AI to complete it
        r = requests.post(f"{api}/ai/plan", headers=demo_headers,
                          json={"text": "complete TEST_complete_target"}, timeout=45)
        assert r.status_code in (200, 429), r.text
        if r.status_code == 429:
            import pytest
            pytest.skip("AI rate-limited")
        data = r.json()
        ct = [a for a in data["actions"] if a.get("intent") == "complete_task"]
        assert ct, f"expected complete_task action, got {data}"


# -------------------- Editable approval --------------------
class TestEditableApproval:
    def test_approve_task_with_edits(self, api, demo_headers):
        # Seed a review directly via /api/ai/plan (skip if 429)
        r = requests.post(f"{api}/ai/plan", headers=demo_headers,
                          json={"text": "remind me to prepare TEST_slides tomorrow at 6pm"}, timeout=60)
        if r.status_code == 429:
            import pytest
            pytest.skip("AI rate-limited")
        assert r.status_code == 200, r.text
        reviews_ = r.json().get("reviews") or []
        if not reviews_:
            import pytest
            pytest.skip("AI returned no reviews for this prompt")
        rid = reviews_[0]["id"]
        # Approve with edited title + priority
        ap = requests.post(f"{api}/reviews/{rid}/approve", headers=demo_headers,
                           json={"title": "TEST_edited_title", "priority": "high"}, timeout=15)
        assert ap.status_code == 200, ap.text
        approved = ap.json()
        assert approved.get("status") == "APPROVED"
        assert approved.get("created_entity_id")

    def test_reject_review(self, api, demo_headers):
        r = requests.post(f"{api}/ai/plan", headers=demo_headers,
                          json={"text": "note TEST_reject_me"}, timeout=45)
        if r.status_code == 429:
            import pytest
            pytest.skip("AI rate-limited")
        assert r.status_code == 200
        revs = r.json().get("reviews") or []
        if not revs:
            import pytest
            pytest.skip("AI returned no reviews")
        rid = revs[0]["id"]
        rj = requests.post(f"{api}/reviews/{rid}/reject", headers=demo_headers, timeout=15)
        assert rj.status_code == 200
        assert rj.json().get("status") == "REJECTED"


# -------------------- Settings persistence (auto-stop) --------------------
class TestSettings:
    def test_auto_stop_persist(self, api, demo_headers):
        for sens in ("fast", "normal", "relaxed"):
            r = requests.patch(f"{api}/auth/settings", headers=demo_headers,
                               json={"settings": {"auto_stop": True, "auto_stop_sensitivity": sens}}, timeout=15)
            assert r.status_code == 200, r.text
            data = r.json()
            settings = data.get("settings") or data.get("user", {}).get("settings") or {}
            # Verify via /me
            me = requests.get(f"{api}/auth/me", headers=demo_headers, timeout=15)
            assert me.status_code == 200
            s = me.json().get("settings") or {}
            assert s.get("auto_stop") is True
            assert s.get("auto_stop_sensitivity") == sens


# -------------------- Regression --------------------
class TestRegression:
    def test_home_ok(self, api, demo_headers):
        assert requests.get(f"{api}/home", headers=demo_headers, timeout=15).status_code == 200

    def test_projects_tasks_events_reminders_notes(self, api, demo_headers):
        for path in ("projects", "tasks", "events", "reminders", "notes"):
            r = requests.get(f"{api}/{path}", headers=demo_headers, timeout=15)
            assert r.status_code == 200, f"{path}: {r.status_code}"

    def test_admin_403_for_user(self, api, demo_headers):
        r = requests.get(f"{api}/admin/dashboard", headers=demo_headers, timeout=15)
        assert r.status_code == 403

    def test_admin_endpoints(self, api, admin_headers):
        for path in ("dashboard", "ai-config", "users", "system-status"):
            r = requests.get(f"{api}/admin/{path}", headers=admin_headers, timeout=15)
            assert r.status_code == 200, f"{path}: {r.status_code}"

    def test_plans(self, api, demo_headers):
        r = requests.get(f"{api}/plans", headers=demo_headers, timeout=15)
        assert r.status_code == 200 and len(r.json()) >= 1
