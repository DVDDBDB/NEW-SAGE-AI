"""Shared fixtures for Sage backend tests."""
import os
import time
import requests
import pytest

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://sage-ai-platform.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = "admin@sage.app"
ADMIN_PASSWORD = "SageAdmin2026!"
DEMO_EMAIL = "demo@sage.app"
DEMO_PASSWORD = "Password123"


def _login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=30)
    return r


def _signup(email, password, name):
    return requests.post(f"{API}/auth/signup", json={"email": email, "password": password, "name": name}, timeout=30)


@pytest.fixture(scope="session")
def api():
    return API


@pytest.fixture(scope="session")
def admin_token():
    r = _login(ADMIN_EMAIL, ADMIN_PASSWORD)
    assert r.status_code == 200, f"Admin login failed: {r.status_code} {r.text}"
    return r.json()["access_token"]


@pytest.fixture(scope="session")
def demo_token():
    r = _login(DEMO_EMAIL, DEMO_PASSWORD)
    if r.status_code != 200:
        # signup demo
        s = _signup(DEMO_EMAIL, DEMO_PASSWORD, "Demo User")
        if s.status_code in (200, 201):
            return s.json()["access_token"]
        # Try login again in case race
        r = _login(DEMO_EMAIL, DEMO_PASSWORD)
    assert r.status_code == 200, f"Demo login failed: {r.status_code} {r.text}"
    return r.json()["access_token"]


@pytest.fixture(scope="session")
def demo_headers(demo_token):
    return {"Authorization": f"Bearer {demo_token}", "Content-Type": "application/json"}


@pytest.fixture(scope="session")
def admin_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"}
