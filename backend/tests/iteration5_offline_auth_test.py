"""Iteration 5: Offline-first token auth regression tests.

Verifies:
- POST /api/auth/login returns access_token+refresh_token in JSON body
- GET /api/auth/me works with Authorization: Bearer header
- GET /api/auth/me returns 401 without a token
- POST /api/auth/refresh accepts {refresh_token} body and returns new access_token
- POST /api/auth/google/session is gone (404)
"""
import os
import requests
import pytest

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") if os.environ.get("REACT_APP_BACKEND_URL") else "https://harness-lab.preview.emergentagent.com"
EMAIL = "admin@harness.app"
PASSWORD = "Hx-o-O3dDciJlI0Xzea"


@pytest.fixture(scope="module")
def tokens():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": EMAIL, "password": PASSWORD})
    assert r.status_code == 200, r.text
    d = r.json()
    assert "access_token" in d and isinstance(d["access_token"], str) and len(d["access_token"]) > 20
    assert "refresh_token" in d and isinstance(d["refresh_token"], str) and len(d["refresh_token"]) > 20
    assert d["email"] == EMAIL
    return d


def test_login_returns_tokens_in_body(tokens):
    assert tokens["role"] == "admin"


def test_login_bad_credentials():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": EMAIL, "password": "wrongpass_xyz"})
    assert r.status_code == 401


def test_me_with_bearer(tokens):
    r = requests.get(f"{BASE_URL}/api/auth/me", headers={"Authorization": f"Bearer {tokens['access_token']}"})
    assert r.status_code == 200
    d = r.json()
    assert d["email"] == EMAIL
    assert d["role"] == "admin"


def test_me_without_token_401():
    # Use a fresh session so no cookies leak in
    s = requests.Session()
    r = s.get(f"{BASE_URL}/api/auth/me")
    assert r.status_code == 401


def test_me_with_invalid_bearer_401():
    r = requests.get(f"{BASE_URL}/api/auth/me", headers={"Authorization": "Bearer not.a.jwt"})
    assert r.status_code == 401


def test_refresh_body_returns_new_access(tokens):
    r = requests.post(f"{BASE_URL}/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d.get("ok") is True
    assert isinstance(d.get("access_token"), str) and len(d["access_token"]) > 20
    # New access token should authenticate /me
    r2 = requests.get(f"{BASE_URL}/api/auth/me", headers={"Authorization": f"Bearer {d['access_token']}"})
    assert r2.status_code == 200


def test_refresh_without_token_401():
    r = requests.post(f"{BASE_URL}/api/auth/refresh", json={})
    assert r.status_code == 401


def test_google_session_route_gone(tokens):
    # Send with a valid Bearer to bypass the auth middleware; the route itself must be removed (404).
    r = requests.post(
        f"{BASE_URL}/api/auth/google/session",
        json={},
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
    )
    assert r.status_code in (404, 405), f"Expected 404/405 but got {r.status_code}: {r.text[:200]}"


def test_logout_ok():
    r = requests.post(f"{BASE_URL}/api/auth/logout")
    assert r.status_code == 200
    assert r.json().get("ok") is True
