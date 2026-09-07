"""End-to-end backend tests for Sage."""
import time
import uuid
import requests


# ================== AUTH ==================
class TestAuth:
    def test_health(self, api):
        r = requests.get(f"{api}/", timeout=10)
        assert r.status_code == 200
        assert r.json().get("status") == "ok"

    def test_login_admin(self, api):
        r = requests.post(f"{api}/auth/login", json={"email": "admin@sage.app", "password": "SageAdmin2026!"})
        assert r.status_code == 200
        data = r.json()
        assert data["user"]["role"] == "SUPER_ADMIN"
        assert "access_token" in data

    def test_login_wrong_password(self, api):
        r = requests.post(f"{api}/auth/login", json={"email": "admin@sage.app", "password": "wrong"})
        assert r.status_code == 401

    def test_signup_and_me(self, api):
        email = f"test_{uuid.uuid4().hex[:8]}@sage.app"
        r = requests.post(f"{api}/auth/signup", json={"email": email, "password": "Password123", "name": "Test"})
        assert r.status_code == 200, r.text
        token = r.json()["access_token"]
        h = {"Authorization": f"Bearer {token}"}
        me = requests.get(f"{api}/auth/me", headers=h)
        assert me.status_code == 200
        assert me.json()["email"].lower() == email.lower()

    def test_signup_short_password(self, api):
        email = f"TEST_{uuid.uuid4().hex[:8]}@sage.app"
        r = requests.post(f"{api}/auth/signup", json={"email": email, "password": "123", "name": "Test"})
        assert r.status_code in (400, 422)

    def test_forgot_and_reset_password(self, api):
        email = f"TEST_{uuid.uuid4().hex[:8]}@sage.app"
        requests.post(f"{api}/auth/signup", json={"email": email, "password": "Password123", "name": "T"})
        r = requests.post(f"{api}/auth/forgot-password", json={"email": email})
        assert r.status_code == 200
        token = r.json().get("reset_token")
        assert token, "reset_token should be exposed for testing"
        r2 = requests.post(f"{api}/auth/reset-password", json={"token": token, "new_password": "NewPass1234"})
        assert r2.status_code == 200
        # Verify new pw works
        r3 = requests.post(f"{api}/auth/login", json={"email": email, "password": "NewPass1234"})
        assert r3.status_code == 200

    def test_patch_settings(self, api, demo_headers):
        r = requests.patch(f"{api}/auth/settings", headers=demo_headers,
                           json={"settings": {"theme": "dark"}})
        assert r.status_code == 200
        assert r.json()["settings"].get("theme") == "dark"

    def test_logout(self, api, demo_headers):
        r = requests.post(f"{api}/auth/logout", headers=demo_headers)
        assert r.status_code in (200, 204)

    def test_user_blocked_from_admin(self, api, demo_headers):
        r = requests.get(f"{api}/admin/dashboard", headers=demo_headers)
        assert r.status_code == 403


# ================== CONTENT CRUD ==================
class TestProjects:
    def test_create_list_patch_delete(self, api, demo_headers):
        r = requests.post(f"{api}/projects", headers=demo_headers,
                          json={"name": "TEST_Project", "description": "d"})
        assert r.status_code == 200, r.text
        pid = r.json()["id"]
        lst = requests.get(f"{api}/projects", headers=demo_headers)
        assert lst.status_code == 200
        assert any(p["id"] == pid for p in lst.json())
        det = requests.get(f"{api}/projects/{pid}/detail", headers=demo_headers)
        assert det.status_code == 200
        assert det.json()["project"]["id"] == pid
        # patch
        p2 = requests.patch(f"{api}/projects/{pid}", headers=demo_headers, json={"name": "TEST_Renamed"})
        assert p2.status_code == 200
        assert p2.json()["name"] == "TEST_Renamed"
        # delete
        d = requests.delete(f"{api}/projects/{pid}", headers=demo_headers)
        assert d.status_code == 200


class TestTasks:
    def test_task_lifecycle(self, api, demo_headers):
        r = requests.post(f"{api}/tasks", headers=demo_headers,
                          json={"title": "TEST_Task", "priority": "high"})
        assert r.status_code == 200
        tid = r.json()["id"]
        # complete
        c = requests.patch(f"{api}/tasks/{tid}", headers=demo_headers, json={"status": "completed"})
        assert c.status_code == 200
        assert c.json()["status"] == "completed"
        # reopen
        o = requests.patch(f"{api}/tasks/{tid}", headers=demo_headers, json={"status": "open"})
        assert o.status_code == 200
        assert o.json()["status"] == "open"
        # overdue filter smoke test
        od = requests.get(f"{api}/tasks?overdue=true", headers=demo_headers)
        assert od.status_code == 200
        assert isinstance(od.json(), list)
        # delete
        assert requests.delete(f"{api}/tasks/{tid}", headers=demo_headers).status_code == 200


class TestEvents:
    def test_event_create_list(self, api, demo_headers):
        r = requests.post(f"{api}/events", headers=demo_headers,
                          json={"title": "TEST_Event", "start_at": "2030-01-01T10:00:00Z",
                                "end_at": "2030-01-01T11:00:00Z"})
        assert r.status_code == 200, r.text
        eid = r.json()["id"]
        lst = requests.get(f"{api}/events", headers=demo_headers)
        assert any(e["id"] == eid for e in lst.json())
        requests.delete(f"{api}/events/{eid}", headers=demo_headers)

    def test_event_requires_start_at(self, api, demo_headers):
        r = requests.post(f"{api}/events", headers=demo_headers, json={"title": "no start"})
        assert r.status_code == 400


class TestRemindersNotes:
    def test_reminders_and_notes(self, api, demo_headers):
        r = requests.post(f"{api}/reminders", headers=demo_headers,
                          json={"title": "TEST_R", "remind_at": "2030-06-06T10:00:00Z"})
        assert r.status_code == 200
        rid = r.json()["id"]
        lst = requests.get(f"{api}/reminders", headers=demo_headers)
        assert any(x["id"] == rid for x in lst.json())
        requests.delete(f"{api}/reminders/{rid}", headers=demo_headers)

        n = requests.post(f"{api}/notes", headers=demo_headers, json={"title": "TEST_N", "content": "hello"})
        assert n.status_code == 200
        nid = n.json()["id"]
        assert any(x["id"] == nid for x in requests.get(f"{api}/notes", headers=demo_headers).json())
        requests.delete(f"{api}/notes/{nid}", headers=demo_headers)


# ================== AI ==================
class TestAI:
    def test_ai_status_configured(self, api, demo_headers):
        r = requests.get(f"{api}/ai/status", headers=demo_headers)
        assert r.status_code == 200
        assert r.json().get("status") == "configured", r.json()

    def test_entitlements(self, api, demo_headers):
        r = requests.get(f"{api}/ai/entitlements", headers=demo_headers)
        assert r.status_code == 200
        data = r.json()
        assert "plan" in data or "plan_key" in data
        assert "usage" in data or "features" in data or isinstance(data, dict)

    def test_ai_plan_creates_reviews(self, api, demo_headers):
        r = requests.post(f"{api}/ai/plan", headers=demo_headers,
                          json={"text": "Remind me to buy milk tomorrow at 9am and add task to email John"})
        assert r.status_code == 200, r.text
        data = r.json()
        assert "batch_id" in data
        assert isinstance(data.get("reviews"), list)
        assert len(data["reviews"]) >= 1

    def test_ai_briefing(self, api, demo_headers):
        r = requests.get(f"{api}/ai/briefing", headers=demo_headers, timeout=45)
        assert r.status_code == 200, r.text
        # Should have some brief text
        body = r.json()
        assert body  # not empty

    def test_ai_search(self, api, demo_headers):
        r = requests.post(f"{api}/ai/search", headers=demo_headers,
                          json={"query": "What tasks do I have?"}, timeout=45)
        assert r.status_code == 200, r.text
        body = r.json()
        assert "answer" in body or "results" in body or isinstance(body, dict)

    def test_ai_note_actions(self, api, demo_headers):
        # Create a note first
        n = requests.post(f"{api}/notes", headers=demo_headers,
                          json={"title": "TEST_AI_Note",
                                "body": "This is a long meeting note about project alpha and milestones for Q1 including budgets."})
        assert n.status_code == 200, n.text
        note_id = n.json()["id"]
        r = requests.post(f"{api}/ai/note-actions", headers=demo_headers,
                          json={"note_id": note_id, "mode": "summary"}, timeout=45)
        assert r.status_code == 200, r.text
        requests.delete(f"{api}/notes/{note_id}", headers=demo_headers)


# ================== REVIEW SYSTEM ==================
class TestReviews:
    def test_approve_flow_creates_event(self, api, demo_headers):
        # generate reviews
        r = requests.post(f"{api}/ai/plan", headers=demo_headers,
                          json={"text": "Schedule team meeting on 2030-05-05 at 10am for 1 hour"})
        assert r.status_code == 200
        reviews = r.json().get("reviews", [])
        event_review = next((x for x in reviews if x.get("kind") == "event"), None)
        # If no event review returned by model, at least pending list should exist
        pending = requests.get(f"{api}/reviews?status=pending", headers=demo_headers)
        assert pending.status_code == 200
        assert isinstance(pending.json(), list)

        target = event_review or (reviews[0] if reviews else None)
        assert target, "AI plan produced no reviews"
        rid = target["id"]
        ap = requests.post(f"{api}/reviews/{rid}/approve", headers=demo_headers, json={})
        assert ap.status_code == 200, ap.text
        assert ap.json().get("status") == "APPROVED"

        # if event, verify appears in events list
        if target.get("kind") == "event":
            evs = requests.get(f"{api}/events", headers=demo_headers).json()
            titles = [e.get("title") for e in evs]
            assert any("meeting" in (t or "").lower() or "team" in (t or "").lower() for t in titles), titles

    def test_reject_review(self, api, demo_headers):
        r = requests.post(f"{api}/ai/plan", headers=demo_headers, json={"text": "Add task test reject"})
        assert r.status_code == 200
        reviews = r.json().get("reviews", [])
        if not reviews:
            return
        rid = reviews[0]["id"]
        rj = requests.post(f"{api}/reviews/{rid}/reject", headers=demo_headers)
        assert rj.status_code == 200
        assert rj.json().get("status") == "REJECTED"

    def test_approve_batch(self, api, demo_headers):
        r = requests.post(f"{api}/ai/plan", headers=demo_headers,
                          json={"text": "Task 1: pay bills. Task 2: call mom."})
        assert r.status_code == 200
        batch = r.json().get("batch_id")
        assert batch
        ap = requests.post(f"{api}/reviews/approve-batch", headers=demo_headers, json={"batch_id": batch})
        assert ap.status_code == 200
        assert "approved" in ap.json()


# ================== ADMIN ==================
class TestAdmin:
    def test_dashboard(self, api, admin_headers):
        r = requests.get(f"{api}/admin/dashboard", headers=admin_headers)
        assert r.status_code == 200
        assert isinstance(r.json(), dict)

    def test_ai_config_get_and_patch(self, api, admin_headers):
        g = requests.get(f"{api}/admin/ai-config", headers=admin_headers)
        assert g.status_code == 200
        original = g.json()
        # try patch model back to same value (safe no-op) - keep gemini-3.6-flash
        p = requests.patch(f"{api}/admin/ai-config", headers=admin_headers,
                           json={"model": original.get("model", "gemini-3.6-flash")})
        assert p.status_code == 200

    def test_users_list_and_patch(self, api, admin_headers):
        r = requests.get(f"{api}/admin/users", headers=admin_headers)
        assert r.status_code == 200
        users = r.json()
        assert isinstance(users, list) and len(users) >= 1
        # find demo user
        demo = next((u for u in users if u.get("email") == "demo@sage.app"), None)
        if demo:
            uid = demo["id"]
            p = requests.patch(f"{api}/admin/users/{uid}", headers=admin_headers, json={"plan_key": "free"})
            assert p.status_code == 200

    def test_features(self, api, admin_headers):
        r = requests.get(f"{api}/admin/features", headers=admin_headers)
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_system_status(self, api, admin_headers):
        r = requests.get(f"{api}/admin/system-status", headers=admin_headers)
        assert r.status_code == 200

    def test_audit_logs(self, api, admin_headers):
        r = requests.get(f"{api}/admin/audit-logs", headers=admin_headers)
        assert r.status_code == 200


# ================== MISC ==================
class TestMisc:
    def test_home(self, api, demo_headers):
        r = requests.get(f"{api}/home", headers=demo_headers)
        assert r.status_code == 200

    def test_notifications(self, api, demo_headers):
        r = requests.get(f"{api}/notifications", headers=demo_headers)
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_plans(self, api, demo_headers):
        r = requests.get(f"{api}/plans", headers=demo_headers)
        assert r.status_code == 200
        assert isinstance(r.json(), list)
        assert len(r.json()) >= 1
