"""Modes (modes.py): the recipes, per-project switches, and approving a whole plan at once.
Runs against a live backend, like backend_test.py. The chat tests need a provider that writes back
what it is told after "ECOA:" (the local fake does); with a real model they are skipped."""
import json
import os
import uuid

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
API = f"{BASE_URL}/api"


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json", "Origin": BASE_URL})
    r = s.post(f"{API}/auth/login", json={"email": os.environ.get("ADMIN_EMAIL", "admin@harness.app"),
                                          "password": os.environ.get("ADMIN_PASSWORD", "")}, timeout=15)
    if r.status_code != 200:
        pytest.skip(f"login: {r.status_code}")
    return s


@pytest.fixture(scope="module")
def project(api):
    folder = f"modes-test-{uuid.uuid4().hex[:6]}"
    p = api.post(f"{API}/projects", json={"name": "Modos teste", "folder": folder}).json()
    yield p
    api.delete(f"{API}/projects/{p['id']}")


def chat(api, sid, content, **kw):
    r = api.post(f"{API}/sessions/{sid}/chat", json={"content": content, "use_rag": False, **kw}, stream=True, timeout=120)
    assert r.status_code == 200, r.text
    meta, done = None, None
    for line in r.iter_lines(decode_unicode=True):
        if line and line.startswith("data:"):
            ev = json.loads(line[5:].strip())
            if ev["type"] == "meta":
                meta = ev
            elif ev["type"] == "done":
                done = ev
    return meta, done


def test_builtins_and_default_scope(api, project):
    d = api.get(f"{API}/modes", params={"project_id": project["id"]}).json()
    keys = [m["key"] for m in d["modes"]]
    assert keys[:3] == ["chat", "plan", "build"]
    assert all(m["enabled"] for m in d["modes"][:3])
    assert {t["key"] for t in d["templates"]} >= {"historia", "aprendizado"}
    # factory modes can't be deleted
    assert api.delete(f"{API}/modes/chat").status_code == 400


def test_template_scope_and_dependency(api, project):
    h = api.post(f"{API}/modes/templates/historia").json()
    c = api.post(f"{API}/modes/templates/codigo").json()
    try:
        assert h["files"] and not h["terminal"] and h["approval"] == "plan"
        d = api.put(f"{API}/modes/scope", json={"project_id": project["id"], "enabled": ["chat", h["key"], c["key"]]}).json()
        by = {m["key"]: m for m in d["modes"]}
        assert by[h["key"]]["enabled"] and not by["build"]["enabled"]
        assert by[c["key"]]["blocked"] == ["Construir"]  # Código needs Construir on
        assert api.get(f"{API}/projects/{project['id']}").json()["modes"] == ["chat", h["key"], c["key"]]
    finally:
        api.delete(f"{API}/modes/{h['key']}")
        api.delete(f"{API}/modes/{c['key']}")
    assert h["key"] not in api.get(f"{API}/projects/{project['id']}").json()["modes"]


def test_edit_builtin_keeps_engine_and_resets(api):
    cur = next(m for m in api.get(f"{API}/modes").json()["modes"] if m["key"] == "plan")
    r = api.patch(f"{API}/modes/plan", json={**{k: cur[k] for k in ("name", "tagline", "icon", "color", "instructions", "files", "terminal", "context", "tools", "approval", "requires")},
                                             "engine": "build", "instructions": "Seja breve."}).json()
    assert r["engine"] == "plan" and r["instructions"] == "Seja breve."
    assert api.post(f"{API}/modes/plan/reset").json()["instructions"] == ""


def test_story_mode_plan_approve_and_undo(api, project):
    h = api.post(f"{API}/modes/templates/historia").json()
    pid = project["id"]
    try:
        api.put(f"{API}/modes/scope", json={"project_id": pid, "enabled": ["chat", "plan", "build", h["key"]]})
        sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "chat"}).json()["id"]
        blocks = ('Plano: dois arquivos.\n<<<HARNESS:EDIT path="historia/bible.md">>>\n# Bíblia\n<<<END>>>\n'
                  '<<<HARNESS:EDIT path="historia/capitulos/01.md">>>\n# Capítulo 1\n<<<END>>>\n'
                  '<<<HARNESS:COMMAND>>>\nls\n<<<END>>>')
        meta, done = chat(api, sid, "ECOA:" + blocks, mode="chat", mode_id=h["key"])
        assert meta["mode"] == "chat" and meta["mode_id"] == h["key"]
        acts = done["actions"]
        if not acts:
            pytest.skip("o provider não devolveu os blocos (precisa do fake com ECOA)")
        assert [a["type"] for a in acts] == ["edit", "edit"]  # no terminal in História: the command is dropped
        assert done["message"]["plan"] is True
        mid = done["message"]["id"]
        r = api.post(f"{API}/plans/{mid}/approve").json()
        assert r["done"] == 2
        assert api.get(f"{API}/projects/{pid}/file", params={"path": "historia/capitulos/01.md"}).json()["content"].startswith("# Capítulo 1")
        assert api.post(f"{API}/plans/{mid}/approve").status_code == 409
        u = api.post(f"{API}/plans/{mid}/undo").json()
        assert u["undone"] == 2 and not u["kept"]
        assert api.get(f"{API}/projects/{pid}/file", params={"path": "historia/bible.md"}).status_code == 404
    finally:
        api.delete(f"{API}/modes/{h['key']}")


def test_without_mode_id_build_is_as_before(api, project):
    pid = project["id"]
    api.put(f"{API}/modes/scope", json={"project_id": pid, "enabled": ["chat", "plan", "build"]})
    sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "build"}).json()["id"]
    meta, done = chat(api, sid, 'ECOA:<<<HARNESS:EDIT path="a.txt">>>\noi\n<<<END>>>\n<<<HARNESS:COMMAND>>>\nls\n<<<END>>>', mode="build")
    if not done["actions"]:
        pytest.skip("o provider não devolveu os blocos")
    assert meta["mode_id"] is None
    assert [a["type"] for a in done["actions"]] == ["edit", "command"]
    assert done["message"]["plan"] is False  # card by card, as always
    a = done["actions"][0]
    assert api.post(f"{API}/actions/{a['id']}/approve", json={}).json()["status"] == "executed"


def test_off_mode_falls_back(api, project):
    pid = project["id"]
    h = api.post(f"{API}/modes/templates/historia").json()
    try:
        api.put(f"{API}/modes/scope", json={"project_id": pid, "enabled": ["chat"]})
        sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "chat"}).json()["id"]
        meta, done = chat(api, sid, 'ECOA:<<<HARNESS:EDIT path="x.md">>>\noi\n<<<END>>>', mode="chat", mode_id=h["key"])
        assert meta["mode_id"] is None and done["actions"] == []  # off here: plain chat, no files
    finally:
        api.delete(f"{API}/modes/{h['key']}")


def test_story_mode_questions_card(api, project):
    h = api.post(f"{API}/modes/templates/historia").json()
    pid = project["id"]
    try:
        assert h["ask"] is True
        api.put(f"{API}/modes/scope", json={"project_id": pid, "enabled": ["chat", h["key"]]})
        sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "chat"}).json()["id"]
        card = {"questions": [
            {"question": "Como ela descobre?", "options": [{"label": "Sozinha", "description": "mistério"}, {"label": "Pelo avô"}, {"label": "A"}, {"label": "B"}, {"label": "excesso"}]},
            {"question": "Sentimentos?", "multiple": True, "options": ["Medo", "Esperança"]},
            {"question": "Só uma opção não vale", "options": [{"label": "x"}]},
            {"question": "Tamanho?", "options": [{"label": "Curto"}, {"label": "Longo"}]},
            {"question": "Quarta pergunta sobra", "options": [{"label": "a"}, {"label": "b"}]},
        ]}
        meta, done = chat(api, sid, "ECOA:Preciso de duas decisões.\n<<<HARNESS:ASK>>>\n" + json.dumps(card, ensure_ascii=False) + "\n<<<END>>>",
                          mode="chat", mode_id=h["key"])
        msg = done["message"]
        if "Preciso" not in msg["content"]:
            pytest.skip("o provider não devolveu o texto (precisa do fake com ECOA)")
        assert "HARNESS" not in msg["content"] and msg["content"] == "Preciso de duas decisões."
        qs = msg["questions"]
        assert [q["question"] for q in qs] == ["Como ela descobre?", "Sentimentos?", "Tamanho?"]
        assert len(qs[0]["options"]) == 4 and qs[1]["multiple"] and qs[1]["options"][0]["label"] == "Medo"
        r = api.post(f"{API}/messages/{msg['id']}/answers", json={"answers": [{"question": "Como ela descobre?", "choices": ["Pelo avô"], "other": ""}]})
        assert r.status_code == 200
        saved = next(m for m in api.get(f"{API}/sessions/{sid}/messages").json() if m["id"] == msg["id"])
        assert saved["answers"][0]["choices"] == ["Pelo avô"]
    finally:
        api.delete(f"{API}/modes/{h['key']}")


def test_questions_only_in_modes_that_ask(api, project):
    pid = project["id"]
    api.put(f"{API}/modes/scope", json={"project_id": pid, "enabled": ["chat", "plan", "build"]})
    sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "chat"}).json()["id"]
    block = '<<<HARNESS:ASK>>>\n{"questions": [{"question": "Q?", "options": [{"label": "a"}, {"label": "b"}]}]}\n<<<END>>>'
    _, done = chat(api, sid, "ECOA:" + block, mode="chat", mode_id="chat")  # Chat doesn't ask: left as is
    assert done["message"]["questions"] == []
    _, done = chat(api, sid, "ECOA:Antes do plano:\n" + block, mode="plan", mode_id="plan")
    if "Antes" in done["message"]["content"]:
        assert len(done["message"]["questions"]) == 1


def test_off_in_the_app_leaves_every_project(api, project):
    pid = project["id"]
    i = api.post(f"{API}/modes/templates/ideias").json()
    try:
        # adding a mode links it to no project
        assert i["key"] not in api.get(f"{API}/modes", params={"project_id": pid}).json()["chosen"]
        api.put(f"{API}/modes/scope", json={"project_id": pid, "enabled": ["chat", i["key"]]})
        d = {m["key"]: m for m in api.get(f"{API}/modes", params={"project_id": pid}).json()["modes"]}
        assert d[i["key"]]["enabled"] and d[i["key"]]["active"]
        api.put(f"{API}/modes/{i['key']}/active", json={"active": False})
        d2 = api.get(f"{API}/modes", params={"project_id": pid}).json()
        m = next(x for x in d2["modes"] if x["key"] == i["key"])
        assert not m["active"] and not m["enabled"] and i["key"] in d2["chosen"]  # kept for when it comes back
        sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "plan"}).json()["id"]
        meta, _ = chat(api, sid, "oi", mode="plan", mode_id=i["key"])
        assert meta["mode_id"] is None  # off in the app: not used
        api.put(f"{API}/modes/chat/active", json={"active": False})
        assert not next(x for x in api.get(f"{API}/modes").json()["modes"] if x["key"] == "chat")["active"]
    finally:
        api.put(f"{API}/modes/chat/active", json={"active": True})
        api.delete(f"{API}/modes/{i['key']}")
