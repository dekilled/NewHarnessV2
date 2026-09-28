"""AI Harness backend regression tests."""
import json
import os
import time
import uuid

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://harness-lab.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"


@pytest.fixture(scope="session")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json",
                      "Origin": BASE_URL})
    email = os.environ.get("ADMIN_EMAIL", "admin@harness.app")
    pw = os.environ.get("ADMIN_PASSWORD", "Hx-o-O3dDciJlI0Xzea")
    r = s.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=15)
    assert r.status_code == 200, r.text
    return s


@pytest.fixture(scope="session", autouse=True)
def _force_safe_profile(api):
    """Ensure the regression suite runs against 'safe' sandbox profile."""
    try:
        cur = api.get(f"{API}/settings", timeout=10).json()
        prev = cur.get("sandbox_profile", "safe")
        if prev != "safe":
            api.put(f"{API}/settings", json={"sandbox_profile": "safe"}, timeout=10)
        yield
        # Restore whatever was there before
        api.put(f"{API}/settings", json={"sandbox_profile": prev}, timeout=10)
    except Exception:
        yield


@pytest.fixture(scope="session")
def demo_project(api):
    r = api.get(f"{API}/projects", timeout=30)
    assert r.status_code == 200
    projects = r.json()
    demo = next((p for p in projects if p["folder"] == "demo-landing"), None)
    assert demo is not None, "Demo Landing project not seeded"
    return demo


# ---------------- projects / seed ----------------
class TestProjectsSeed:
    def test_root(self, api):
        r = api.get(f"{API}/", timeout=10)
        assert r.status_code == 200
        assert "AI Harness" in r.json()["message"]

    def test_demo_project_ready(self, demo_project):
        assert demo_project["name"] == "Demo Landing"
        assert demo_project["folder"] == "demo-landing"
        assert demo_project["index_status"] == "ready"
        assert demo_project["chunk_count"] > 0


# ---------------- providers ----------------
class TestProviders:
    def test_presets(self, api):
        r = api.get(f"{API}/providers/presets", timeout=10)
        assert r.status_code == 200
        assert isinstance(r.json(), (list, dict))

    def test_list_providers_masked(self, api):
        r = api.get(f"{API}/providers", timeout=10)
        assert r.status_code == 200
        provs = r.json()
        assert len(provs) >= 1
        for p in provs:
            # api_key must be masked/omitted
            assert "api_key" not in p or not p["api_key"] or p["api_key"].startswith("••••")

    def test_patch_keeps_key_when_empty(self, api):
        provs = api.get(f"{API}/providers").json()
        p = provs[0]
        payload = {"name": p["name"], "preset": p.get("preset", "custom"),
                   "base_url": p["base_url"], "api_key": "", "models": p.get("models", [])}
        r = api.patch(f"{API}/providers/{p['id']}", json=payload, timeout=15)
        assert r.status_code == 200
        # confirm still usable (test endpoint hits key)
        # Use a listed model
        model = (p.get("models") or ["gemma3:27b-cloud"])[0]
        tr = api.post(f"{API}/providers/{p['id']}/test", json={"model": model}, timeout=60)
        assert tr.status_code == 200
        report = tr.json()
        assert "chat" in report

    def test_provider_test_capability_report(self, api):
        provs = api.get(f"{API}/providers").json()
        p = provs[0]
        model = (p.get("models") or ["gemma3:27b-cloud"])[0]
        r = api.post(f"{API}/providers/{p['id']}/test", json={"model": model}, timeout=90)
        assert r.status_code == 200
        rep = r.json()
        assert set(["chat"]).issubset(rep.keys())


# ---------------- settings ----------------
class TestSettings:
    def test_get_settings(self, api):
        r = api.get(f"{API}/settings", timeout=10)
        assert r.status_code == 200
        d = r.json()
        assert "routing" in d
        assert "sandbox_profile" in d
        assert "embedding" in d
        assert "api_key" not in d["embedding"]  # masked

    def test_put_routing(self, api):
        cur = api.get(f"{API}/settings").json()
        r = api.put(f"{API}/settings", json={"routing": cur["routing"]}, timeout=15)
        assert r.status_code == 200

    def test_sandbox_build_now_allowed_full_rejected(self, api):
        # Iteration 2: build is enabled, full still rejected
        r = api.put(f"{API}/settings", json={"sandbox_profile": "build"}, timeout=15)
        assert r.status_code == 200
        r = api.put(f"{API}/settings", json={"sandbox_profile": "full"}, timeout=15)
        assert r.status_code == 400
        # revert to safe for the rest of regression
        api.put(f"{API}/settings", json={"sandbox_profile": "safe"}, timeout=15)


# ---------------- sessions & chat ----------------
class TestSessionsChat:
    def test_session_crud(self, api):
        r = api.post(f"{API}/sessions", json={"title": "TEST_sess", "mode": "chat"}, timeout=10)
        assert r.status_code == 200
        sid = r.json()["id"]
        r = api.get(f"{API}/sessions", timeout=10)
        assert any(s["id"] == sid for s in r.json())
        r = api.patch(f"{API}/sessions/{sid}", json={"title": "TEST_sess2"}, timeout=10)
        assert r.status_code == 200
        assert r.json()["title"] == "TEST_sess2"
        r = api.delete(f"{API}/sessions/{sid}", timeout=10)
        assert r.status_code == 200

    def _stream(self, api, sid, body, timeout=120):
        r = api.post(f"{API}/sessions/{sid}/chat", json=body,
                     stream=True, timeout=timeout)
        assert r.status_code == 200
        events = []
        text = ""
        for line in r.iter_lines(decode_unicode=True):
            if not line or not line.startswith("data:"):
                continue
            try:
                ev = json.loads(line[5:].strip())
            except Exception:
                continue
            events.append(ev)
            if ev.get("type") == "delta":
                text += ev.get("content", "")
            if ev.get("type") == "done" or ev.get("type") == "error":
                break
        return events, text

    def test_free_chat_stream(self, api):
        s = api.post(f"{API}/sessions", json={"title": "TEST_free", "mode": "chat"}).json()
        events, text = self._stream(api, s["id"], {"content": "Diga apenas 'ok'", "mode": "chat", "use_rag": False})
        types = [e["type"] for e in events]
        assert "meta" in types
        assert "done" in types or "error" in types
        assert events[0]["type"] == "meta"
        api.delete(f"{API}/sessions/{s['id']}")

    def test_plan_mode_task(self, api, demo_project):
        s = api.post(f"{API}/sessions", json={"project_id": demo_project["id"], "title": "TEST_plan", "mode": "plan"}).json()
        events, _ = self._stream(api, s["id"], {"content": "Faça um mini plano curto para landing.", "mode": "plan", "use_rag": False})
        meta = next(e for e in events if e["type"] == "meta")
        assert meta["task"] == "planner"
        api.delete(f"{API}/sessions/{s['id']}")

    def test_chat_rag_citations(self, api, demo_project):
        s = api.post(f"{API}/sessions", json={"project_id": demo_project["id"], "title": "TEST_rag", "mode": "chat"}).json()
        events, _ = self._stream(api, s["id"], {"content": "Sobre o que é o README?", "mode": "chat", "use_rag": True})
        meta = next(e for e in events if e["type"] == "meta")
        assert meta["task"] == "rag"
        assert isinstance(meta.get("citations"), list)
        api.delete(f"{API}/sessions/{s['id']}")


# ---------------- build actions ----------------
class TestBuildActions:
    def test_build_creates_action_and_approve(self, api, demo_project):
        pid = demo_project["id"]
        s = api.post(f"{API}/sessions", json={"project_id": pid, "title": "TEST_build", "mode": "build"}).json()
        sid = s["id"]

        uniq = uuid.uuid4().hex[:6]
        fname = f"CHANGELOG_TEST_{uniq}.md"
        prompt = (f"Crie um arquivo `{fname}` com uma entrada inicial simples. "
                  f"Responda usando obrigatoriamente o bloco: "
                  f'<<<HARNESS:EDIT path="{fname}">>>\n# Changelog\n- v0.1 inicial\n<<<END>>>')

        actions = []
        for attempt in range(2):
            r = api.post(f"{API}/sessions/{sid}/chat",
                         json={"content": prompt, "mode": "build", "use_rag": False},
                         stream=True, timeout=180)
            assert r.status_code == 200
            for line in r.iter_lines(decode_unicode=True):
                if not line or not line.startswith("data:"):
                    continue
                try:
                    ev = json.loads(line[5:].strip())
                except Exception:
                    continue
                if ev.get("type") == "done":
                    actions = ev.get("actions", [])
                    break
                if ev.get("type") == "error":
                    break
            if actions:
                break
            time.sleep(1)

        if not actions:
            pytest.skip("LLM did not emit HARNESS:EDIT blocks after retry (non-deterministic)")

        aid = actions[0]["id"]
        # Approve once
        r = api.post(f"{API}/actions/{aid}/approve", json={"remember": False}, timeout=30)
        assert r.status_code == 200
        assert r.json()["status"] == "executed"
        # Double approve -> 409
        r2 = api.post(f"{API}/actions/{aid}/approve", json={}, timeout=15)
        assert r2.status_code == 409

        # File should exist now
        rf = api.get(f"{API}/projects/{pid}/file", params={"path": actions[0]["path"]}, timeout=10)
        assert rf.status_code == 200

        api.delete(f"{API}/sessions/{sid}")

    def test_reject_action(self, api, demo_project):
        # create an action via manual insert isn't feasible, so simulate similarly to above but reject
        pid = demo_project["id"]
        s = api.post(f"{API}/sessions", json={"project_id": pid, "title": "TEST_build_reject", "mode": "build"}).json()
        sid = s["id"]
        uniq = uuid.uuid4().hex[:6]
        fname = f"REJECT_TEST_{uniq}.md"
        prompt = (f"Proponha criar arquivo `{fname}`. "
                  f'Use obrigatoriamente <<<HARNESS:EDIT path="{fname}">>>\nteste\n<<<END>>>')
        actions = []
        r = api.post(f"{API}/sessions/{sid}/chat",
                     json={"content": prompt, "mode": "build", "use_rag": False},
                     stream=True, timeout=180)
        for line in r.iter_lines(decode_unicode=True):
            if line and line.startswith("data:"):
                try:
                    ev = json.loads(line[5:].strip())
                except Exception:
                    continue
                if ev.get("type") == "done":
                    actions = ev.get("actions", [])
                    break
        if not actions:
            pytest.skip("LLM didn't emit action")
        aid = actions[0]["id"]
        r = api.post(f"{API}/actions/{aid}/reject", timeout=15)
        assert r.status_code == 200
        assert r.json()["status"] == "rejected"
        api.delete(f"{API}/sessions/{sid}")


# ---------------- terminal ----------------
class TestTerminal:
    def test_ls_allowed(self, api, demo_project):
        r = api.post(f"{API}/projects/{demo_project['id']}/terminal",
                     json={"command": "ls -la"}, timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert d["denied"] is False
        assert d["exit_code"] == 0

    @pytest.mark.parametrize("cmd", ["rm -rf /", "ls | cat", "cat ../../etc/passwd", "git push", "find . -delete"])
    def test_denied_commands(self, api, demo_project, cmd):
        r = api.post(f"{API}/projects/{demo_project['id']}/terminal",
                     json={"command": cmd}, timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert d["denied"] is True, f"Command should be denied: {cmd} -> {d}"
        assert d["reason"]


# ---------------- files / preview ----------------
class TestFilesPreview:
    def test_path_traversal_forbidden(self, api, demo_project):
        r = api.get(f"{API}/projects/{demo_project['id']}/file",
                    params={"path": "../../etc/passwd"}, timeout=10)
        assert r.status_code == 403

    def test_preview_index_html(self, api, demo_project):
        r = api.get(f"{API}/projects/{demo_project['id']}/preview/index.html", timeout=15)
        assert r.status_code == 200
        assert "text/html" in r.headers.get("content-type", "")


# ---------------- memories ----------------
class TestMemories:
    def test_memory_crud(self, api, demo_project):
        pid = demo_project["id"]
        r = api.post(f"{API}/projects/{pid}/memories",
                     json={"kind": "fact", "content": "TEST_mem_content"}, timeout=10)
        assert r.status_code == 200
        mid = r.json()["id"]
        r = api.get(f"{API}/projects/{pid}/memories").json()
        assert any(m["id"] == mid for m in r)
        r = api.patch(f"{API}/memories/{mid}",
                      json={"kind": "decision", "content": "TEST_mem_updated"}, timeout=10)
        assert r.status_code == 200
        assert r.json()["kind"] == "decision"
        r = api.delete(f"{API}/memories/{mid}", timeout=10)
        assert r.status_code == 200

    def test_extract_memory(self, api, demo_project):
        pid = demo_project["id"]
        s = api.post(f"{API}/sessions", json={"project_id": pid, "title": "TEST_mem_ext", "mode": "chat"}).json()
        sid = s["id"]
        # Send one small chat message so there's content
        r = api.post(f"{API}/sessions/{sid}/chat",
                     json={"content": "Decida usar HTML5 semântico como padrão do projeto.", "mode": "chat", "use_rag": False},
                     stream=True, timeout=120)
        for line in r.iter_lines(decode_unicode=True):
            if line and line.startswith("data:"):
                try:
                    ev = json.loads(line[5:].strip())
                except Exception:
                    continue
                if ev.get("type") in ("done", "error"):
                    break
        r = api.post(f"{API}/sessions/{sid}/extract-memory", timeout=90)
        assert r.status_code == 200
        assert isinstance(r.json(), list)
        api.delete(f"{API}/sessions/{sid}")


# ---------------- skills & rag ----------------
class TestSkillsRag:
    def test_skills_list_builtin(self, api):
        r = api.get(f"{API}/skills", timeout=10)
        assert r.status_code == 200
        skills = r.json()
        builtin = [s for s in skills if s.get("builtin")]
        assert len(builtin) >= 6, f"Expected >=6 builtin skills, got {len(builtin)}"

    def test_skill_crud(self, api):
        r = api.post(f"{API}/skills", json={"name": "TEST_skill", "mode": "chat",
                                            "template": "olá {{name}}"}, timeout=10)
        assert r.status_code == 200
        kid = r.json()["id"]
        r = api.delete(f"{API}/skills/{kid}", timeout=10)
        assert r.status_code == 200

    def test_rag_search(self, api, demo_project):
        r = api.post(f"{API}/projects/{demo_project['id']}/rag/search",
                     json={"query": "landing", "k": 6}, timeout=30)
        assert r.status_code == 200
        results = r.json()
        assert isinstance(results, list)
        assert len(results) >= 1

    def test_notes_flagged_suspicious(self, api, demo_project):
        r = api.get(f"{API}/projects/{demo_project['id']}/sources", timeout=15)
        assert r.status_code == 200
        srcs = r.json()
        notes = [s for s in srcs if "NOTES" in s["source"].upper()]
        assert notes, "NOTES.md source should be present"
        assert any(s["suspicious"] for s in notes), "NOTES.md should be flagged suspicious"
