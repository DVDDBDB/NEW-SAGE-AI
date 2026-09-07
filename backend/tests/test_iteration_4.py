"""Iteration-4 tests: Smart Reminders + Document upload/download + diarized transcript.

Gemini free-tier: HTTP 429 rate-limit responses are treated as PASS for AI endpoints.
"""
import io
import os
import base64
import time
import struct
import zlib
from datetime import datetime, timedelta, timezone

import pytest
import requests

from conftest import API, DEMO_EMAIL, DEMO_PASSWORD, _login, _signup

RATE_LIMIT_MSG = "rate-limited"


def _png_bytes() -> bytes:
    # 1x1 red PNG (valid minimal PNG for tests)
    def chunk(kind, data):
        return (struct.pack(">I", len(data)) + kind + data +
                struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF))
    sig = b"\x89PNG\r\n\x1a\n"
    ihdr = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    raw = b"\x00\xff\x00\x00"  # filter byte + RGB
    idat = zlib.compress(raw)
    return sig + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


# ============================================================
# Smart Reminders — POST /api/ai/suggest-reminder
# ============================================================
class TestSuggestReminder:
    def test_missing_deadline_returns_400(self, demo_headers):
        r = requests.post(f"{API}/ai/suggest-reminder",
                          headers=demo_headers,
                          json={"title": "Submit report", "kind": "task"},
                          timeout=30)
        assert r.status_code == 400, f"Expected 400, got {r.status_code}: {r.text}"

    def test_suggest_reminder_valid_future_before_deadline(self, demo_headers):
        deadline = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
        r = requests.post(f"{API}/ai/suggest-reminder",
                          headers=demo_headers,
                          json={"title": "Submit tax filing", "deadline": deadline, "kind": "task"},
                          timeout=90)
        if r.status_code == 429:
            pytest.skip(f"Gemini rate-limited (PASS): {r.text}")
        assert r.status_code == 200, f"{r.status_code}: {r.text}"
        data = r.json()
        assert "suggestions" in data
        suggestions = data["suggestions"]
        assert isinstance(suggestions, list)
        assert len(suggestions) <= 3
        # Every suggestion must be future AND before deadline
        now = datetime.now(timezone.utc)
        dl = datetime.fromisoformat(deadline.replace("Z", "+00:00"))
        for s in suggestions:
            assert "remind_at" in s and "label" in s and "reason" in s
            when = datetime.fromisoformat(s["remind_at"].replace("Z", "+00:00"))
            assert when > now, f"remind_at {when} must be in future"
            assert when <= dl, f"remind_at {when} must be <= deadline {dl}"


# ============================================================
# Documents — upload / list / get / files download / delete
# ============================================================
@pytest.fixture(scope="module")
def uploaded_doc(demo_token):
    png = _png_bytes()
    files = {"file": ("TEST_receipt.png", png, "image/png")}
    headers = {"Authorization": f"Bearer {demo_token}"}
    r = requests.post(f"{API}/documents/upload", headers=headers, files=files, timeout=120)
    assert r.status_code == 200, f"upload failed: {r.status_code} {r.text}"
    data = r.json()
    assert "document" in data
    doc = data["document"]
    assert doc.get("storage_path")
    assert doc.get("mime_type") == "image/png"
    assert doc.get("file_name") == "TEST_receipt.png"
    assert doc.get("size") == len(png)
    return {"doc": doc, "ai_error": data.get("ai_error"), "bytes": png}


class TestDocumentsUpload:
    def test_upload_returns_document_shape(self, uploaded_doc):
        doc = uploaded_doc["doc"]
        assert doc.get("id")
        assert doc.get("doc_type")
        assert "extracted" in doc

    def test_empty_file_returns_400(self, demo_token):
        headers = {"Authorization": f"Bearer {demo_token}"}
        files = {"file": ("empty.png", b"", "image/png")}
        r = requests.post(f"{API}/documents/upload", headers=headers, files=files, timeout=30)
        assert r.status_code == 400, f"Expected 400, got {r.status_code}: {r.text}"

    def test_document_appears_in_list(self, uploaded_doc, demo_headers):
        r = requests.get(f"{API}/documents", headers=demo_headers, timeout=30)
        assert r.status_code == 200
        ids = [d["id"] for d in r.json()]
        assert uploaded_doc["doc"]["id"] in ids

    def test_get_document_by_id(self, uploaded_doc, demo_headers):
        did = uploaded_doc["doc"]["id"]
        r = requests.get(f"{API}/documents/{did}", headers=demo_headers, timeout=30)
        assert r.status_code == 200
        assert r.json()["id"] == did


class TestFileDownload:
    def test_download_with_bearer_header(self, uploaded_doc, demo_token):
        path = uploaded_doc["doc"]["storage_path"]
        headers = {"Authorization": f"Bearer {demo_token}"}
        r = requests.get(f"{API}/files/{path}", headers=headers, timeout=60)
        assert r.status_code == 200, f"{r.status_code} {r.text[:200]}"
        assert len(r.content) == len(uploaded_doc["bytes"])
        # PNG signature
        assert r.content[:8] == b"\x89PNG\r\n\x1a\n"

    def test_download_with_query_token(self, uploaded_doc, demo_token):
        path = uploaded_doc["doc"]["storage_path"]
        r = requests.get(f"{API}/files/{path}?token={demo_token}", timeout=60)
        assert r.status_code == 200, f"{r.status_code} {r.text[:200]}"
        assert r.content[:8] == b"\x89PNG\r\n\x1a\n"

    def test_download_no_token_401(self, uploaded_doc):
        path = uploaded_doc["doc"]["storage_path"]
        r = requests.get(f"{API}/files/{path}", timeout=30)
        # HTTPBearer without token typically returns 403; accept 401/403
        assert r.status_code in (401, 403), f"Expected 401/403, got {r.status_code}"

    def test_download_other_user_forbidden_404(self, uploaded_doc):
        # Create a second user
        other_email = f"TEST_other_{int(time.time())}@sage.app"
        s = _signup(other_email, "Password123", "TEST Other")
        assert s.status_code in (200, 201), f"signup failed: {s.text}"
        other_token = s.json()["access_token"]
        path = uploaded_doc["doc"]["storage_path"]
        r = requests.get(f"{API}/files/{path}",
                         headers={"Authorization": f"Bearer {other_token}"},
                         timeout=30)
        # Owner-scoping: should return 404 (not found for this user)
        assert r.status_code == 404, f"Expected 404, got {r.status_code}: {r.text[:200]}"


class TestDocumentDelete:
    def test_delete_soft_removes_from_list(self, demo_token, demo_headers):
        # Create a fresh doc just for delete
        png = _png_bytes()
        headers = {"Authorization": f"Bearer {demo_token}"}
        files = {"file": ("TEST_todelete.png", png, "image/png")}
        r = requests.post(f"{API}/documents/upload", headers=headers, files=files, timeout=60)
        assert r.status_code == 200
        did = r.json()["document"]["id"]

        d = requests.delete(f"{API}/documents/{did}", headers=demo_headers, timeout=30)
        assert d.status_code == 200

        lst = requests.get(f"{API}/documents", headers=demo_headers, timeout=30)
        assert lst.status_code == 200
        ids = [x["id"] for x in lst.json()]
        assert did not in ids, "deleted document must not appear in list"


# ============================================================
# Meetings regression — transcribe with pre-supplied transcript + segments
# ============================================================
class TestMeetingTranscribe:
    def test_transcribe_with_supplied_transcript_and_segments(self, demo_headers):
        # Create meeting
        c = requests.post(f"{API}/meetings", headers=demo_headers,
                          json={"title": "TEST_Meeting_Diarized"}, timeout=30)
        assert c.status_code == 200, c.text
        mid = c.json()["id"]

        payload = {
            "transcript": "Speaker 1: Hi. Speaker 2: Hello, we decided to launch Friday. Risk: budget. Question: who owns QA?",
            "segments": [
                {"speaker": "Speaker 1", "text": "Hi", "ts": 0},
                {"speaker": "Speaker 2", "text": "Hello, we decided to launch Friday", "ts": 3},
            ],
        }
        r = requests.post(f"{API}/meetings/{mid}/transcribe",
                          headers=demo_headers, json=payload, timeout=180)
        if r.status_code == 429:
            pytest.skip(f"Gemini rate-limited (PASS): {r.text}")
        assert r.status_code == 200, f"{r.status_code} {r.text}"
        m = r.json()
        assert m.get("status") == "ready", f"status must be ready, got {m.get('status')}"
        # segments preserved
        assert isinstance(m.get("segments"), list) and len(m["segments"]) == 2
        assert m["segments"][0]["speaker"] == "Speaker 1"
        # summary sections present (may be empty lists if Gemini returned lite output; assert keys exist)
        for key in ("summary_short", "decisions", "key_points", "questions", "risks", "action_items"):
            assert key in m, f"missing {key} in meeting response"
