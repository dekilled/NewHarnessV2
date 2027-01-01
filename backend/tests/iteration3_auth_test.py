"""AI Harness iteration 3 backend tests: auth gating, JWT + Google-session login,
CSRF/origin enforcement, SSRF guard (netguard), preview/proxy tokens, sandbox hardening
(uid nobody + inline eval denial), encryption of secrets at rest."""
import json
import os
import time
from datetime import datetime, timedelta, timezone

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://harness-lab.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"
ORIGIN = BASE_URL  # e.g. https://harness-lab.preview.emergentagent.com
EMAIL = os.environ.get("ADMIN_EMAIL", "admin@harness.app")
PASSWORD = os.environ.get("ADMIN_PASSWORD", "Hx-o-O3dDciJlI0Xzea")

SQLITE_PATH = os.environ.get("SQLITE_PATH", os.path.join(os.path.dirname(__file__), "..", "data", "harness.db"))


# ---------- helpers / fixtures ----------
@pytest.fixture(scope="module")
def mongo():
    from docstore import DocStore
    return DocStore(SQLITE_PATH)


@pytest.fixture(scope="module", autouse=True)
def _cleanup_login_attempts(mongo):
    mongo.login_attempts.delete_many({})
    yield
    mongo.login_attempts.delete_many({})


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json", "Origin": ORIGIN})
    r = s.post(f"{API}/auth/login", json={"email": EMAIL, "password": PASSWORD}, timeout=15)
    assert r.status_code == 200, r.text
    return s


@pytest.fixture(scope="module")
def demo_project(api):
    projs = api.get(f"{API}/projects").json()
    d = next((p for p in projs if p["folder"] == "demo-landing"), None)
    assert d, "Demo Landing not seeded"
    return d


@pytest.fixture(scope="module", autouse=True)
def _ensure_build_profile(api):
    """Testing per request needs sandbox profile 'build'; also restore at end."""
    cur = api.get(f"{API}/settings").json()
    prev = cur.get("sandbox_profile", "safe")
    api.put(f"{API}/settings", json={"sandbox_profile": "build"})
    yield
    api.put(f"{API}/settings", json={"sandbox_profile": "build"})  # keep build per instructions


# ---------- 1. Auth gating on /api/* ----------
class TestAuthGate:
    UNAUTH_PATHS = [
        ("GET", "/projects"),
        ("GET", "/settings"),
        ("GET", "/skills"),
        ("GET", "/sandbox/profiles"),
        ("PUT", "/settings", {"sandbox_profile": "safe"}),
        ("GET", "/sessions"),
    ]

    def test_unauth_returns_401(self):
        anon = requests.Session()
        for item in self.UNAUTH_PATHS:
            method, path = item[0], item[1]
            body = item[2] if len(item) > 2 else None
            r = anon.request(method, f"{API}{path}", json=body, headers={"Origin": ORIGIN}, timeout=10)
            assert r.status_code == 401, f"{method} {path} expected 401 got {r.status_code}"

    def test_public_paths_open(self):
        anon = requests.Session()
        assert anon.get(f"{API}/", timeout=10).status_code == 200

    def test_project_scoped_unauth(self, demo_project):
        anon = requests.Session()
        pid = demo_project["id"]
        r = anon.get(f"{API}/projects/{pid}/file", params={"path": "index.html"}, timeout=10)
        assert r.status_code == 401
        r = anon.post(f"{API}/projects/{pid}/terminal", json={"command": "ls"},
                      headers={"Origin": ORIGIN, "Content-Type": "application/json"}, timeout=10)
        assert r.status_code == 401
        r = anon.get(f"{API}/projects/{pid}/preview/index.html", timeout=10)
        assert r.status_code == 401
        r = anon.get(f"{API}/projects/{pid}/proxy/", timeout=10)
        assert r.status_code == 401


# ---------- 2. JWT login flow ----------
class TestJwtLogin:
    def test_login_sets_httponly_cookies(self):
        s = requests.Session()
        r = s.post(f"{API}/auth/login", json={"email": EMAIL, "password": PASSWORD},
                   headers={"Origin": ORIGIN}, timeout=15)
        assert r.status_code == 200
        cookies = {c.name: c for c in s.cookies}
        assert "access_token" in cookies and "refresh_token" in cookies
        # httpOnly is not exposed via requests cookiejar; check via Set-Cookie header
        raw = r.headers.get("set-cookie", "").lower()
        assert "httponly" in raw and "secure" in raw
        assert r.json()["email"] == EMAIL

    def test_bearer_token_works(self):
        s = requests.Session()
        s.post(f"{API}/auth/login", json={"email": EMAIL, "password": PASSWORD},
               headers={"Origin": ORIGIN}, timeout=15)
        token = s.cookies.get("access_token")
        assert token
        r = requests.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"}, timeout=10)
        assert r.status_code == 200
        assert r.json()["email"] == EMAIL

    def test_refresh_issues_new_access(self):
        s = requests.Session()
        s.post(f"{API}/auth/login", json={"email": EMAIL, "password": PASSWORD},
               headers={"Origin": ORIGIN}, timeout=15)
        old_access = s.cookies.get("access_token")
        r = s.post(f"{API}/auth/refresh", headers={"Origin": ORIGIN}, timeout=10)
        assert r.status_code == 200
        assert s.cookies.get("access_token")  # new cookie present
        # Continue to work
        assert s.get(f"{API}/auth/me").status_code == 200
        _ = old_access

    def test_logout_clears_cookies(self):
        s = requests.Session()
        s.post(f"{API}/auth/login", json={"email": EMAIL, "password": PASSWORD},
               headers={"Origin": ORIGIN}, timeout=15)
        r = s.post(f"{API}/auth/logout", headers={"Origin": ORIGIN}, timeout=10)
        assert r.status_code == 200
        raw = r.headers.get("set-cookie", "")
        assert "access_token=" in raw  # deletion header present

    def test_wrong_password_401(self, mongo):
        mongo.login_attempts.delete_many({})
        r = requests.post(f"{API}/auth/login",
                          json={"email": EMAIL, "password": "wrong-password-xyz"},
                          headers={"Origin": ORIGIN}, timeout=10)
        assert r.status_code == 401

    def test_five_wrong_locks_out(self, mongo):
        mongo.login_attempts.delete_many({})
        for i in range(5):
            r = requests.post(f"{API}/auth/login",
                              json={"email": EMAIL, "password": f"bad{i}"},
                              headers={"Origin": ORIGIN}, timeout=10)
            assert r.status_code == 401
        # 6th call should be 429
        r = requests.post(f"{API}/auth/login",
                          json={"email": EMAIL, "password": PASSWORD},
                          headers={"Origin": ORIGIN}, timeout=10)
        assert r.status_code == 429, r.text
        mongo.login_attempts.delete_many({})


# ---------- 3. Google session (DB-injected) ----------
class TestGoogleSession:
    def test_injected_session_works(self, mongo):
        user = mongo.users.find_one({"email": EMAIL})
        assert user
        tok = f"test_session_{int(time.time()*1000)}"
        mongo.user_sessions.insert_one({
            "user_id": user["user_id"],
            "session_token": tok,
            "expires_at": datetime.now(timezone.utc) + timedelta(days=7),
            "created_at": datetime.now(timezone.utc),
        })
        try:
            r = requests.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {tok}"}, timeout=10)
            assert r.status_code == 200, r.text
            assert r.json()["email"] == EMAIL
            r2 = requests.get(f"{API}/projects", headers={"Authorization": f"Bearer {tok}"}, timeout=10)
            assert r2.status_code == 200
        finally:
            mongo.user_sessions.delete_many({"session_token": tok})

    def test_bogus_google_session_id_401(self):
        r = requests.post(f"{API}/auth/google/session",
                          json={"session_id": "totally-bogus"},
                          headers={"Origin": ORIGIN}, timeout=20)
        assert r.status_code == 401


# ---------- 4. CSRF / Origin enforcement ----------
class TestCsrfOrigin:
    def test_evil_origin_rejected(self, api):
        # Use the same authenticated session cookies but with bad Origin header
        r = api.put(f"{API}/settings", json={"sandbox_profile": "build"},
                    headers={"Origin": "https://evil.com"}, timeout=10)
        assert r.status_code == 403
        assert "Origem" in r.json().get("detail", "") or r.status_code == 403

    def test_null_origin_rejected(self, api):
        r = api.put(f"{API}/settings", json={"sandbox_profile": "build"},
                    headers={"Origin": "null"}, timeout=10)
        assert r.status_code == 403

    def test_same_origin_accepted(self, api):
        r = api.put(f"{API}/settings", json={"sandbox_profile": "build"},
                    headers={"Origin": ORIGIN}, timeout=10)
        assert r.status_code == 200

    def test_get_no_origin_ok(self, api):
        # GET requests bypass origin check
        r = api.get(f"{API}/projects", headers={"Origin": "https://evil.com"}, timeout=10)
        assert r.status_code == 200


# ---------- 5. Sandbox hardening ----------
class TestSandboxHardening:
    def _run(self, api, pid, cmd):
        r = api.post(f"{API}/projects/{pid}/terminal", json={"command": cmd}, timeout=30)
        assert r.status_code == 200, r.text
        return r.json()

    @pytest.mark.parametrize("cmd", [
        "python3 -c 1", "node -e 1", "node --eval=1", "python3 -c \"print(1)\"",
        "npx cowsay", "npm exec x", "yarn dlx x",
    ])
    def test_inline_eval_denied(self, api, demo_project, cmd):
        d = self._run(api, demo_project["id"], cmd)
        assert d["denied"] is True, f"Expected denial for {cmd}: {d}"

    @pytest.mark.parametrize("cmd", ["python3 --version", "ls -la", "node --version"])
    def test_safe_ops_allowed(self, api, demo_project, cmd):
        d = self._run(api, demo_project["id"], cmd)
        assert d["denied"] is False, f"Should allow: {cmd}: {d}"

    def test_sandbox_runs_as_nobody(self, api, demo_project):
        d = self._run(api, demo_project["id"], "ls -la")
        assert d["exit_code"] == 0
        # 'nobody' owner (uid 65534) should appear in ls -la output
        assert "nobody" in d["stdout"], d["stdout"][:400]

    def test_env_file_mode_600(self):
        st = os.stat("/app/backend/.env")
        assert (st.st_mode & 0o777) == 0o600, oct(st.st_mode & 0o777)

    def test_sandbox_cannot_read_backend_env(self, api, demo_project):
        # From within the sandbox, cwd is workspace/demo-landing and uid=nobody.
        # cat with an absolute path is denied by policy anyway, but doubly check
        # via an argument path that exits the workspace root.
        d = self._run(api, demo_project["id"], "cat ../../backend/.env")
        # Argument-outside-workspace rule fires before exec; if it didn't,
        # uid nobody + mode 600 would still prevent read.
        assert d["denied"] is True or (d["exit_code"] != 0 and "OLLAMA_API_KEY" not in d.get("stdout", ""))


# ---------- 6. SSRF guard ----------
class TestSSRF:
    @pytest.mark.parametrize("url", [
        "http://169.254.169.254/latest/meta-data",
        "http://localhost:8001/api/",
        "http://127.0.0.1:27017",
    ])
    def test_ingest_url_blocks_private(self, api, demo_project, url):
        r = api.post(f"{API}/projects/{demo_project['id']}/ingest-url",
                     json={"url": url}, headers={"Origin": ORIGIN}, timeout=15)
        assert r.status_code == 400, r.text
        assert "bloquead" in r.json().get("detail", "").lower() or "endereço" in r.json().get("detail", "").lower()

    def test_ingest_public_url_works(self, api, demo_project):
        r = api.post(f"{API}/projects/{demo_project['id']}/ingest-url",
                     json={"url": "https://example.com"},
                     headers={"Origin": ORIGIN}, timeout=45)
        assert r.status_code == 200, r.text
        assert r.json().get("ok") is True

    @pytest.mark.parametrize("bad", ["http://169.254.169.254/v1", "http://0.0.0.0:11434/v1"])  # his own network is allowed: a model on his PC
    def test_provider_base_url_blocked(self, api, bad):
        r = api.post(f"{API}/providers",
                     json={"name": "TEST_prov", "preset": "custom", "base_url": bad,
                           "api_key": "x", "models": []},
                     headers={"Origin": ORIGIN}, timeout=15)
        assert r.status_code == 400

    def test_settings_embedding_private_blocked(self, api):
        r = api.put(f"{API}/settings",
                    json={"embedding": {"base_url": "http://localhost:11434/v1",
                                        "enabled": True, "model": "x"}},
                    headers={"Origin": ORIGIN}, timeout=15)
        assert r.status_code == 400


# ---------- 7. Preview & Proxy tokens ----------
class TestPreviewTokens:
    def test_preview_token_endpoint(self, api, demo_project):
        r = api.get(f"{API}/projects/{demo_project['id']}/preview-token", timeout=10)
        assert r.status_code == 200
        assert r.json()["token"]

    def test_tokenized_preview_serves_csp(self, api, demo_project):
        tok = api.get(f"{API}/projects/{demo_project['id']}/preview-token").json()["token"]
        # unauth request to /api/pv/{tok}/ should work (TOKEN_PATHS bypasses auth_gate)
        r = requests.get(f"{API}/pv/{tok}/index.html", timeout=15)
        assert r.status_code == 200, r.text
        assert r.headers.get("content-security-policy", "") == "sandbox allow-scripts allow-forms allow-popups allow-modals"
        # css
        r2 = requests.get(f"{API}/pv/{tok}/style.css", timeout=15)
        assert r2.status_code == 200
        assert r2.headers.get("content-security-policy", "").startswith("sandbox")

    def test_invalid_preview_token_401(self):
        r = requests.get(f"{API}/pv/not-a-real-token/index.html", timeout=10)
        assert r.status_code == 401

    def test_live_proxy_via_token(self, api, demo_project):
        pid = demo_project["id"]
        # Start http.server
        r = api.post(f"{API}/projects/{pid}/processes",
                     json={"command": "python3 -m http.server {PORT} --bind 127.0.0.1"},
                     headers={"Origin": ORIGIN}, timeout=20)
        assert r.status_code == 200, r.text
        xid = r.json()["id"]
        try:
            # wait for it to be ready
            ok = False
            for _ in range(20):
                time.sleep(0.5)
                if api.get(f"{API}/processes/{xid}/health").json().get("ok"):
                    ok = True
                    break
            assert ok
            tok = api.get(f"{API}/projects/{pid}/preview-token").json()["token"]
            r2 = requests.get(f"{API}/px/{tok}/", timeout=15)
            assert r2.status_code == 200
            assert r2.headers.get("content-security-policy", "").startswith("sandbox")
        finally:
            api.post(f"{API}/processes/{xid}/stop", headers={"Origin": ORIGIN}, timeout=10)


# ---------- 8. Secrets encrypted at rest ----------
class TestSecretsAtRest:
    def test_provider_key_encrypted(self, mongo):
        provs = list(mongo.providers.find())
        assert provs
        for p in provs:
            if p.get("api_key"):
                assert p["api_key"].startswith("enc:"), f"provider {p.get('name')} unencrypted"

    def test_embedding_key_encrypted(self, mongo):
        s = mongo.settings.find_one({"key": "global"})
        assert s
        ek = (s.get("embedding") or {}).get("api_key", "")
        assert (not ek) or ek.startswith("enc:")

    def test_api_response_masks_key(self, api):
        provs = api.get(f"{API}/providers").json()
        for p in provs:
            assert "api_key" not in p
            if p.get("has_key"):
                assert p["api_key_masked"].startswith("••••")
        st = api.get(f"{API}/settings").json()
        assert "api_key" not in st["embedding"]
        assert "has_key" in st["embedding"]

    def test_chat_still_works_with_encrypted_keys(self, api, demo_project):
        # Ensure decryption path is exercised end-to-end
        s = api.post(f"{API}/sessions",
                     json={"project_id": demo_project["id"], "title": "TEST_enc_chat", "mode": "chat"},
                     headers={"Origin": ORIGIN}, timeout=15).json()
        sid = s["id"]
        r = api.post(f"{API}/sessions/{sid}/chat",
                     json={"content": "Responda apenas 'ok'.", "mode": "chat", "use_rag": False},
                     headers={"Origin": ORIGIN}, stream=True, timeout=120)
        assert r.status_code == 200
        saw_delta_or_done = False
        for line in r.iter_lines(decode_unicode=True):
            if line and line.startswith("data:"):
                try:
                    ev = json.loads(line[5:].strip())
                except Exception:
                    continue
                if ev.get("type") in ("delta", "done"):
                    saw_delta_or_done = True
                if ev.get("type") in ("done", "error"):
                    break
        assert saw_delta_or_done
        api.delete(f"{API}/sessions/{sid}", headers={"Origin": ORIGIN})
