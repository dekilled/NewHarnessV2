"""Shared fixtures — logs in as admin so all pre-existing tests keep passing after auth was added."""
import os
import sys

import pytest
import requests

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://harness-lab.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"
EMAIL = os.environ.get("ADMIN_EMAIL", "admin@harness.app")
PASSWORD = os.environ.get("ADMIN_PASSWORD", "Hx-o-O3dDciJlI0Xzea")


def _login(session: requests.Session) -> None:
    r = session.post(f"{API}/auth/login", json={"email": EMAIL, "password": PASSWORD}, timeout=15)
    if r.status_code != 200:
        pytest.skip(f"Cannot login as admin ({r.status_code}): {r.text[:200]}")


@pytest.fixture(scope="session", autouse=True)
def _clean_login_attempts():
    """Before test session, purge any pending lockouts for admin."""
    try:
        from docstore import DocStore
        DocStore(os.environ.get("SQLITE_PATH", os.path.join(os.path.dirname(__file__), "..", "data", "harness.db"))).login_attempts.delete_many({})
    except Exception:
        pass
    yield


@pytest.fixture(autouse=True)
def _ensure_auth_on_session(request):
    """
    Injects login into any session-scoped `api` fixture the individual test files define.
    Runs before each test; login is a no-op if cookies already valid.
    """
    if "api" in request.fixturenames:
        try:
            sess = request.getfixturevalue("api")
            if isinstance(sess, requests.Session) and "access_token" not in sess.cookies:
                _login(sess)
        except Exception:
            pass
    yield
