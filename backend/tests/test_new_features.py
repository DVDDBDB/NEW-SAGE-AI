"""Tests for iteration-2 features: /api/ai/compose (AI-gated, may 429 on free quota)
and /api/meetings/{id}/create-followups deterministic follow-ups generation."""
import requests


# --- FEATURE 1: /api/ai/compose (may 429 on quota exhaustion) ---
class TestCompose:
    def test_compose_whatsapp_returns_200_or_429(self, api, demo_headers):
        r = requests.post(
            f"{api}/ai/compose",
            headers=demo_headers,
            json={"kind": "whatsapp", "recipient": "John", "intent": "confirm dinner tomorrow", "tone": "friendly"},
            timeout=45,
        )
        # Free-tier quota may be exhausted; both 200 (real result) and 429 (clean quota) are acceptable
        assert r.status_code in (200, 429), r.text
        if r.status_code == 429:
            body = r.json()
            # Should return a friendly message, not raw upstream error
            msg = str(body.get("detail", body)).lower()
            assert any(k in msg for k in ("quota", "limit", "exhaust", "429", "try again")), body

    def test_compose_email_returns_200_or_429(self, api, demo_headers):
        r = requests.post(
            f"{api}/ai/compose",
            headers=demo_headers,
            json={"kind": "email", "recipient": "team@example.com", "intent": "schedule review", "tone": "professional"},
            timeout=45,
        )
        assert r.status_code in (200, 429), r.text


# --- FEATURE 2: Meetings + create-followups (deterministic, must pass) ---
class TestMeetingFollowups:
    def test_seeded_meeting_present_and_creates_tasks(self, api, demo_headers):
        # 1. GET /api/meetings should include the seeded meeting
        r = requests.get(f"{api}/meetings", headers=demo_headers, timeout=30)
        assert r.status_code == 200, r.text
        meetings_list = r.json()
        assert isinstance(meetings_list, list)
        seeded = next((m for m in meetings_list if (m.get("title") or "") == "Seeded Meeting"), None)
        assert seeded is not None, f"Seeded Meeting not found. Titles: {[m.get('title') for m in meetings_list]}"
        assert isinstance(seeded.get("action_items"), list)
        assert len(seeded["action_items"]) >= 2, seeded

        mid = seeded["id"]
        # 2. POST create-followups -> {"created": >=2}
        r2 = requests.post(f"{api}/meetings/{mid}/create-followups", headers=demo_headers, json={}, timeout=30)
        assert r2.status_code == 200, r2.text
        data = r2.json()
        assert isinstance(data, dict)
        assert data.get("created", 0) >= 2, data

        # 3. Tasks list should contain the expected titles
        tr = requests.get(f"{api}/tasks", headers=demo_headers, timeout=30)
        assert tr.status_code == 200
        titles = [t.get("title") for t in tr.json()]
        assert any("Finalize vendor quotation" in (t or "") for t in titles), titles
        assert any("Book the venue" in (t or "") for t in titles), titles

    def test_create_followups_unknown_meeting_returns_404(self, api, demo_headers):
        r = requests.post(f"{api}/meetings/nonexistent-id/create-followups", headers=demo_headers, json={}, timeout=15)
        assert r.status_code == 404


# --- REGRESSION spot-checks (kept small; full suite already in test_sage_backend.py) ---
class TestRegressionSpot:
    def test_home(self, api, demo_headers):
        r = requests.get(f"{api}/home", headers=demo_headers, timeout=15)
        assert r.status_code == 200

    def test_entitlements(self, api, demo_headers):
        r = requests.get(f"{api}/ai/entitlements", headers=demo_headers, timeout=15)
        assert r.status_code == 200

    def test_reviews_pending(self, api, demo_headers):
        r = requests.get(f"{api}/reviews?status=pending", headers=demo_headers, timeout=15)
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_user_blocked_from_admin(self, api, demo_headers):
        r = requests.get(f"{api}/admin/dashboard", headers=demo_headers, timeout=15)
        assert r.status_code == 403

    def test_admin_system_status(self, api, admin_headers):
        r = requests.get(f"{api}/admin/system-status", headers=admin_headers, timeout=15)
        assert r.status_code == 200

    def test_plans(self, api, demo_headers):
        r = requests.get(f"{api}/plans", headers=demo_headers, timeout=15)
        assert r.status_code == 200
        assert len(r.json()) >= 1
