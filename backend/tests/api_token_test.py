"""API tokens (auth.py): made in Configurações → Conta, shown once, stored hashed, accepted as Bearer by every route,
revocable, and never able to mint or revoke tokens themselves. Live backend."""
import os
import uuid

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
API = f"{BASE_URL}/api"
PASSWORD = os.environ.get("ADMIN_PASSWORD", "")


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json", "Origin": BASE_URL})
    r = s.post(f"{API}/auth/login", json={"email": os.environ.get("ADMIN_EMAIL", "admin@harness.app"), "password": PASSWORD}, timeout=15)
    if r.status_code != 200:
        pytest.skip(f"login: {r.status_code}")
    yield s


def test_token_lifecycle(api):
    name = "teste " + uuid.uuid4().hex[:6]
    made = api.post(f"{API}/auth/tokens", json={"name": name})
    assert made.status_code == 200, made.text
    tok = made.json()
    assert tok["token"].startswith("lumna_") and len(tok["token"]) > 30 and tok["name"] == name
    assert tok["token"] not in str(api.get(f"{API}/auth/tokens").json())  # the list never has the secret again
    assert any(t["id"] == tok["id"] and t["last_used_at"] is None for t in api.get(f"{API}/auth/tokens").json())

    # the token alone (no cookies, no Origin) opens the API
    bare = {"Authorization": f"Bearer {tok['token']}"}
    me = requests.get(f"{API}/auth/me", headers=bare, timeout=10)
    assert me.status_code == 200 and me.json()["email"]
    assert requests.get(f"{API}/providers", headers=bare, timeout=10).status_code == 200
    assert requests.post(f"{API}/sessions", headers=bare, json={"mode": "chat", "title": "via token"}, timeout=10).status_code == 200
    used = [t for t in api.get(f"{API}/auth/tokens").json() if t["id"] == tok["id"]][0]
    assert used["last_used_at"]

    # a token can't make or revoke tokens
    assert requests.post(f"{API}/auth/tokens", headers=bare, json={"name": "filho"}, timeout=10).status_code == 403
    assert requests.delete(f"{API}/auth/tokens/{tok['id']}", headers=bare, timeout=10).status_code == 403

    # wrong tokens are refused; revoking stops it at once
    assert requests.get(f"{API}/auth/me", headers={"Authorization": "Bearer lumna_naoexiste"}, timeout=10).status_code == 401
    assert api.delete(f"{API}/auth/tokens/{tok['id']}").status_code == 200
    assert requests.get(f"{API}/auth/me", headers=bare, timeout=10).status_code == 401
    assert api.delete(f"{API}/auth/tokens/{tok['id']}").status_code == 404


def test_token_needs_a_name_and_a_login(api):
    assert api.post(f"{API}/auth/tokens", json={"name": "   "}).status_code == 400
    assert requests.post(f"{API}/auth/tokens", json={"name": "sem login"}, timeout=10).status_code == 401


def test_local_key_file_lets_the_lumna_in_without_a_login():
    """The server leaves a key for the LUMNA OS on this computer (LUMNA_KEY_FILE); it works as a Bearer with no login."""
    path = os.environ.get("LUMNA_KEY_FILE")
    if not path or not os.path.exists(path):
        pytest.skip("LUMNA_KEY_FILE not set for this server")
    assert oct(os.stat(path).st_mode & 0o777) == "0o600"
    key = open(path).read().strip()
    assert key.startswith("lumna_")
    assert requests.get(f"{API}/providers", headers={"Authorization": f"Bearer {key}"}, timeout=10).status_code == 200
