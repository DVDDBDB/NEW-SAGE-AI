"""Emergent managed Object Storage helpers.

The Expo app never talks to storage directly — it uploads through our own API.
The EMERGENT_LLM_KEY lives only here (backend). We init once and reuse the
storage key globally. Sync `requests` calls are wrapped in run_in_threadpool
by the callers so they never block the event loop.
"""
import logging

import requests

from config import settings

logger = logging.getLogger("sage.storage")

APP_NAME = "sage-assistant"

_STORAGE_BASE = settings.integration_proxy_url or "https://integrations.emergentagent.com"
STORAGE_URL = _STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"

_storage_key: str | None = None


class StorageError(Exception):
    """Raised when object storage is unavailable or out of credits."""

    def __init__(self, message: str, code: int = 502):
        super().__init__(message)
        self.code = code


def is_configured() -> bool:
    return bool(settings.emergent_llm_key)


def init_storage(force: bool = False) -> str:
    """Call once; idempotent. Returns a reusable storage_key."""
    global _storage_key
    if _storage_key and not force:
        return _storage_key
    if not settings.emergent_llm_key:
        raise StorageError("Object storage is not configured.", 503)
    resp = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": settings.emergent_llm_key}, timeout=30)
    resp.raise_for_status()
    _storage_key = resp.json()["storage_key"]
    return _storage_key


def put_object(path: str, data: bytes, content_type: str) -> dict:
    """Upload bytes. Overwrites silently — always use UUID paths."""
    key = init_storage()
    try:
        resp = requests.put(
            f"{STORAGE_URL}/objects/{path}",
            headers={"X-Storage-Key": key, "Content-Type": content_type},
            data=data,
            timeout=120,
        )
        if resp.status_code == 503:  # stale key: reset + retry once
            key = init_storage(force=True)
            resp = requests.put(
                f"{STORAGE_URL}/objects/{path}",
                headers={"X-Storage-Key": key, "Content-Type": content_type},
                data=data,
                timeout=120,
            )
        if resp.status_code == 402:
            raise StorageError("Storage credits exhausted. Please add balance to continue uploading.", 402)
        resp.raise_for_status()
    except StorageError:
        raise
    except requests.RequestException as e:
        logger.exception("put_object failed")
        raise StorageError(f"Upload failed: {e}", 502)
    return resp.json()


def get_object(path: str) -> tuple[bytes, str]:
    """Download bytes. Returns (content, content_type)."""
    key = init_storage()
    try:
        resp = requests.get(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key}, timeout=60)
        if resp.status_code == 503:
            key = init_storage(force=True)
            resp = requests.get(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key}, timeout=60)
        resp.raise_for_status()
    except requests.RequestException as e:
        logger.exception("get_object failed")
        raise StorageError(f"File not found or unavailable: {e}", 404)
    return resp.content, resp.headers.get("Content-Type", "application/octet-stream")
