"""One conversation (file_tools.py): in a project with the fluid conversation on, Emma talks and,
when asked, writes the files herself with tools in the same answer. Runs against a live backend and
the fake provider (scratchpad fake_llm.py), like modes_test.py."""
import json
import os
import sys
import threading
import uuid

import pytest
import requests

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import truth  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
API = f"{BASE_URL}/api"
FAKE = os.environ.get("FAKE_PROVIDER_URL", "http://127.0.0.1:8765")
FICHA = "historia/personagens/aiko.md"


@pytest.mark.parametrize("text,claim", [
    ("Pronto, criei a ficha da Aiko!", True), ("Salvei as batidas do capítulo 1.", True), ("Ficou registrado na bíblia.", True),
    ("Quer que eu crie a ficha?", False), ("Posso registrar isso nas fichas. Faço?", False), ("A Aiko teria medo do escuro?", False)])
def test_claims(text, claim):
    assert bool(truth.check(truth.Facts(text and "fala da Aiko", text, project=True, can_write=True))) is claim


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json", "Origin": BASE_URL})
    try:
        r = s.post(f"{API}/auth/login", json={"email": os.environ.get("ADMIN_EMAIL", "admin@harness.app"),
                                              "password": os.environ.get("ADMIN_PASSWORD", "")}, timeout=15)
    except requests.RequestException as e:
        pytest.skip(f"sem backend: {e}")
    if r.status_code != 200:
        pytest.skip(f"login: {r.status_code}")
    try:
        requests.get(f"{FAKE}/__last", timeout=3)
    except requests.RequestException:
        pytest.skip("sem o fake provider")
    return s


@pytest.fixture(scope="module")
def project(api):
    h = api.post(f"{API}/modes/templates/historia").json()
    p = api.post(f"{API}/projects", json={"name": "Agente teste", "folder": f"agent-{uuid.uuid4().hex[:6]}", "mode": h["key"]}).json()
    yield p
    api.delete(f"{API}/projects/{p['id']}")
    api.delete(f"{API}/modes/{h['key']}")


def turn(api, sid, content, on_confirm=None):
    """One message in the one conversation (mode chat, fluid on); returns (events, done)."""
    r = api.post(f"{API}/sessions/{sid}/chat", json={"content": content, "use_rag": False, "fluid": True, "mode": "chat"}, stream=True, timeout=120)
    assert r.status_code == 200, r.text
    events, done = [], None
    for line in r.iter_lines(decode_unicode=True):
        if line and line.startswith("data:"):
            ev = json.loads(line[5:].strip())
            events.append(ev)
            if ev["type"] == "tool_confirm" and on_confirm:
                threading.Thread(target=on_confirm, args=(ev,)).start()
            if ev["type"] == "done":
                done = ev
    return events, done


def file(api, pid):
    r = api.get(f"{API}/projects/{pid}/file", params={"path": FICHA})
    return r.json().get("content") if r.status_code == 200 else None


def test_one_conversation(api, project):
    sid = api.post(f"{API}/sessions", json={"project_id": project["id"], "mode": "chat"}).json()["id"]
    # 1) Talk with no ask: no tool runs, nothing is written.
    events, done = turn(api, sid, "O que acha da Aiko ter medo do escuro?")
    assert done and not [e for e in events if e["type"] == "tool_start" and e["tool"]["name"] == "write_file"]
    assert file(api, project["id"]) is None
    prompt = next(rec["body"]["messages"][0]["content"] for rec in reversed(requests.get(f"{FAKE}/__last").json())
                  if "ARQUIVOS DO PROJETO" in rec["body"]["messages"][0]["content"])
    assert "write_file" in prompt and prompt.rstrip().endswith(prompt.rstrip().split("\n")[-1])
    assert prompt.rstrip().split("\n")[-1].startswith("REGRA FINAL: pedido ou acordo para fazer algo = use as ferramentas")
    assert "você PROPÕE e o usuário APLICA" not in prompt and "HARNESS:OFFER" not in prompt

    # 2) "manda ver": she writes the file in the same answer (the tool said OK), and it can be undone.
    events, done = turn(api, sid, "Gostei, manda ver")
    ends = [e["tool"] for e in events if e["type"] == "tool_end"]
    assert any(t["name"] == "write_file" and t["status"] == "ok" for t in ends)
    assert "Órfã do templo" in (file(api, project["id"]) or "")
    msg = done["message"]
    assert msg["build"] and FICHA in msg["build"]["applied"] and "criei a ficha" in msg["content"]
    assert any(a["type"] == "edit" and a["status"] == "executed" and a["path"] == FICHA for a in done["actions"])
    assert api.post(f"{API}/plans/{msg['id']}/undo").json()["undone"] == 1
    assert file(api, project["id"]) is None

    # 3) A direct ask works the same.
    _, done = turn(api, sid, "Cria a ficha da Aiko")
    assert "Órfã do templo" in (file(api, project["id"]) or "")

    # 4) She says she did it without a tool: the claim is taken back and she is sent to the tools.
    api.post(f"{API}/plans/{done['message']['id']}/undo")
    events, done = turn(api, sid, "mentira teste")
    assert any(e["type"] == "rewrite" for e in events)
    assert "Órfã do templo" in (file(api, project["id"]) or "")
    assert done["message"]["content"].count("criei a ficha") == 1  # the false claim is gone, the real one stays

    # 5) Deleting waits for the user: denied, the file stays; allowed, it goes.
    def answer(allow):
        # Its own HTTP session: a requests.Session is not safe to share with the thread reading the stream.
        def go(ev):
            s = requests.Session()
            s.headers.update(api.headers)
            s.cookies.update(api.cookies)
            s.post(f"{API}/sessions/{sid}/tool-decision", json={"call_id": ev["tool"]["id"], "allow": allow}, timeout=15)
        return go
    events, _ = turn(api, sid, "apaga a ficha", on_confirm=answer(False))
    assert any(e["type"] == "tool_confirm" and e["tool"]["name"] == "delete_file" for e in events)
    assert file(api, project["id"]) is not None
    turn(api, sid, "apaga a ficha", on_confirm=answer(True))
    assert file(api, project["id"]) is None
    api.delete(f"{API}/sessions/{sid}")
