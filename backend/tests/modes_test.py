"""Modes and actions (modes.py): a mode is a set of actions with a focus; each project uses one.
Runs against a live backend, like backend_test.py. The chat tests need a provider that writes back
what it is told after "ECOA:" (the local fake does); with a real model they are skipped."""
import json
import os
import uuid

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
API = f"{BASE_URL}/api"
FAKE = os.environ.get("FAKE_PROVIDER_URL", "http://127.0.0.1:8765")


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
    p = api.post(f"{API}/projects", json={"name": "Modos teste", "folder": f"modes-test-{uuid.uuid4().hex[:6]}"}).json()
    yield p
    api.delete(f"{API}/projects/{p['id']}")


@pytest.fixture
def build_profile(api):
    """Commands that wait for approval (destructive.py "ask") only run in the Build profile: the Safe
    one allows only read-only commands, which are all free."""
    before = api.get(f"{API}/settings").json()
    r = api.put(f"{API}/settings", json={**before, "sandbox_profile": "build"})
    if r.status_code != 200 or r.json().get("sandbox_profile") != "build":
        pytest.skip("perfil build indisponível")
    yield
    api.put(f"{API}/settings", json={**api.get(f"{API}/settings").json(), "sandbox_profile": before.get("sandbox_profile", "safe")})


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


def last_system_prompt(marker: str = "") -> str:
    """The last chat system prompt (with `marker`: the last one holding it, past a background title or summary)."""
    try:
        for rec in reversed(requests.get(f"{FAKE}/__last", timeout=5).json()):
            if rec.get("path") == "chat" and marker in rec["body"]["messages"][0]["content"]:
                return rec["body"]["messages"][0]["content"]
    except Exception:
        pass
    return ""


def test_factory_actions_and_modes(api, project):
    acts = {a["key"]: a for a in api.get(f"{API}/action-defs").json()["actions"]}
    assert [acts[k]["engine"] for k in ("chat", "plan", "build")] == ["chat", "plan", "build"]
    assert acts["build"]["color"] == "#22d3ee" and acts["build"]["name"] == "Build"
    modes = {m["key"]: m for m in api.get(f"{API}/modes").json()["modes"]}
    assert modes["chat"]["actions"] == ["chat"] and modes["padrao"]["actions"] == ["chat", "plan", "build"]
    assert project["mode"] == "padrao"  # a new project without a mode: Projeto
    cur = api.get(f"{API}/modes/current", params={"project_id": project["id"]}).json()
    assert [a["key"] for a in cur["actions"]] == ["chat", "plan", "build"]
    assert [a["key"] for a in api.get(f"{API}/modes/current").json()["actions"]] == ["chat"]  # chat livre
    assert api.delete(f"{API}/modes/chat").status_code == 400 and api.delete(f"{API}/action-defs/build").status_code == 400


def test_build_needs_planner(api):
    r = api.post(f"{API}/modes", json={"name": "Só build", "actions": ["chat", "build"]})
    assert r.status_code == 400
    ok = api.post(f"{API}/modes", json={"name": "Conversa", "actions": ["chat"], "focus": "Só papo."}).json()
    api.delete(f"{API}/modes/{ok['key']}")


def test_custom_action_in_a_mode_and_delete(api):
    a = api.post(f"{API}/action-defs/templates/revisao").json()
    m = api.post(f"{API}/modes", json={"name": "Revisor", "actions": ["chat", a["key"]]}).json()
    try:
        assert m["actions"] == ["chat", a["key"]]
        assert api.delete(f"{API}/action-defs/{a['key']}").status_code == 200
        left = next(x for x in api.get(f"{API}/modes").json()["modes"] if x["key"] == m["key"])
        assert left["actions"] == ["chat"]  # the mode loses it
    finally:
        api.delete(f"{API}/modes/{m['key']}")


def test_story_mode_focus_and_plan_approval(api, project):
    h = api.post(f"{API}/modes/templates/historia").json()
    pid = project["id"]
    try:
        assert api.patch(f"{API}/projects/{pid}", json={"mode": h["key"]}).json()["mode"] == h["key"]
        listed = next(x for x in api.get(f"{API}/modes").json()["modes"] if x["key"] == h["key"])
        assert "Modos teste" in listed["projects"]
        sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "build"}).json()["id"]
        blocks = ('Plano: dois arquivos.\n<<<HARNESS:EDIT path="historia/bible.md">>>\n# Bíblia\n<<<END>>>\n'
                  '<<<HARNESS:EDIT path="historia/capitulos/01.md">>>\n# Capítulo 1\n<<<END>>>\n'
                  '<<<HARNESS:COMMAND>>>\nls\n<<<END>>>')
        meta, done = chat(api, sid, "ECOA:" + blocks, mode="build", mode_id="build")
        assert meta["mode"] == "build" and meta["mode_id"] == "build"
        system = last_system_prompt("MODO DO PROJETO")
        if system:
            assert "MODO DO PROJETO: História" in system and "Amor, foco!" in system
        acts = done["actions"]
        if not acts:
            pytest.skip("o provider não devolveu os blocos (precisa do fake com ECOA)")
        assert [a["type"] for a in acts] == ["edit", "edit"]  # no terminal in the story mode: the command is dropped
        assert done["message"]["plan"] is True
        mid = done["message"]["id"]
        assert api.post(f"{API}/plans/{mid}/approve").json()["done"] == 2
        assert api.post(f"{API}/plans/{mid}/undo").json()["undone"] == 2
    finally:
        api.patch(f"{API}/projects/{pid}", json={"mode": "padrao"})
        api.delete(f"{API}/modes/{h['key']}")


def test_action_outside_the_mode_falls_back(api, project):
    pid = project["id"]
    api.patch(f"{API}/projects/{pid}", json={"mode": "chat"})
    try:
        sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "build"}).json()["id"]
        meta, done = chat(api, sid, 'ECOA:<<<HARNESS:EDIT path="x.md">>>\noi\n<<<END>>>', mode="build", mode_id="build")
        assert meta["mode_id"] == "chat" and meta["mode"] == "chat" and done["actions"] == []
    finally:
        api.patch(f"{API}/projects/{pid}", json={"mode": "padrao"})


def test_without_mode_id_build_is_as_before(api, project):
    sid = api.post(f"{API}/sessions", json={"project_id": project["id"], "mode": "build"}).json()["id"]
    meta, done = chat(api, sid, 'ECOA:<<<HARNESS:EDIT path="a.txt">>>\noi\n<<<END>>>\n<<<HARNESS:COMMAND>>>\nls\n<<<END>>>', mode="build")
    if not done["actions"]:
        pytest.skip("o provider não devolveu os blocos")
    assert meta["mode_id"] is None
    assert [a["type"] for a in done["actions"]] == ["edit", "command"]
    assert done["message"]["plan"] is False
    a = done["actions"][0]
    assert api.post(f"{API}/actions/{a['id']}/approve", json={}).json()["status"] == "executed"


def test_questions_card(api, project):
    sid = api.post(f"{API}/sessions", json={"project_id": project["id"], "mode": "plan"}).json()["id"]
    card = {"questions": [{"question": "Como ela descobre?", "options": [{"label": "Sozinha"}, {"label": "Pelo avô"}, {"label": "A"}, {"label": "B"}, {"label": "C"}]},
                          {"question": "Só uma opção não vale", "options": [{"label": "x"}]}]}
    _, done = chat(api, sid, "ECOA:Antes do plano:\n<<<HARNESS:ASK>>>\n" + json.dumps(card) + "\n<<<END>>>", mode="plan", mode_id="plan")
    msg = done["message"]
    if "Antes" not in msg["content"]:
        pytest.skip("o provider não devolveu o texto")
    assert msg["content"] == "Antes do plano:" and len(msg["questions"]) == 1 and len(msg["questions"][0]["options"]) == 4
    assert api.post(f"{API}/messages/{msg['id']}/answers", json={"answers": [{"question": "Como ela descobre?", "choices": ["Pelo avô"]}]}).status_code == 200


def test_fluid_conversation_asks_in_the_text(api, project):
    """Fluid conversation (intent.py): the rules ask for questions in the text, and a card the model writes
    anyway becomes a numbered list in the answer (no card, nothing to answer twice)."""
    sid = api.post(f"{API}/sessions", json={"project_id": project["id"], "mode": "chat"}).json()["id"]
    card = {"questions": [{"question": "Por onde começamos?", "options": [{"label": "Pelo clímax"}, {"label": "Pela quebra da rotina"}]}]}
    _, done = chat(api, sid, "ECOA:Preciso saber uma coisa:\n<<<HARNESS:ASK>>>\n" + json.dumps(card) + "\n<<<END>>>", mode="chat", mode_id="chat", fluid=True)
    msg = done["message"]
    if "Preciso" not in msg["content"]:
        pytest.skip("o provider não devolveu o texto")
    assert not msg.get("questions")
    assert msg["content"] == "Preciso saber uma coisa:\n\n1. Por onde começamos? (Pelo clímax ou Pela quebra da rotina)"
    prompt = last_system_prompt("CONVERSA FLUIDA")  # the tests run in parallel: other prompts come in between
    if prompt:
        assert "PERGUNTAS:" in prompt and "no máximo DUAS perguntas" in prompt and "HARNESS:ASK" not in prompt
        assert "HARNESS:OFFER" in prompt and "ANALISE" in prompt


def test_one_conversation_writes_a_habit_block(api, project):
    """One conversation (file_tools.py): a file block she writes out of habit, instead of the tool,
    is written too (like a build asked for), recorded on the answer and undone with it."""
    sid = api.post(f"{API}/sessions", json={"project_id": project["id"], "mode": "chat"}).json()["id"]
    _, done = chat(api, sid, 'ECOA:Criando a ficha:\n<<<HARNESS:EDIT path="historia/aiko.md">>>\n# Aiko\n<<<END>>>\nPronto.', mode="chat", mode_id="chat", fluid=True)
    if "Criando" not in done["message"]["content"]:
        pytest.skip("o provider não devolveu o texto")
    a = done["actions"][0]
    assert a["type"] == "edit" and a["status"] == "executed" and done["message"]["build"]["applied"] == ["historia/aiko.md"]
    assert api.post(f"{API}/plans/{done['message']['id']}/undo").json()["undone"] == 1


def test_fluid_build_writes_and_undoes(api, project):
    """Fluid conversation: a build asked for in words (no plan card) writes its files right away,
    records them on the answer, and "desfaz isso" (POST /plans/{id}/undo) puts them back."""
    sid = api.post(f"{API}/sessions", json={"project_id": project["id"], "mode": "build"}).json()["id"]
    _, done = chat(api, sid, 'ECOA:Criei a ficha.\n<<<HARNESS:EDIT path="fichas/aiko.md">>>\n# Aiko\n<<<END>>>', mode="build", mode_id="build", fluid=True)
    if not done["actions"]:
        pytest.skip("o provider não devolveu o bloco")
    a = done["actions"][0]
    assert a["status"] == "executed" and done["message"]["build"]["applied"] == ["fichas/aiko.md"]
    r = api.post(f"{API}/plans/{done['message']['id']}/undo")
    assert r.status_code == 200 and r.json()["actions"][0]["status"] == "reverted"


def test_command_levels(api, project):
    """destructive.py: a harmless command runs by itself, a destructive one waits (flagged, with the
    reason) and "Permitir sempre" never keeps it."""
    sid = api.post(f"{API}/sessions", json={"project_id": project["id"], "mode": "build"}).json()["id"]
    _, done = chat(api, sid, "ECOA:Olhando.\n<<<HARNESS:COMMAND>>>\nls\n<<<END>>>\n<<<HARNESS:COMMAND>>>\nrm -rf src\n<<<END>>>", mode="build", mode_id="build")
    if len(done["actions"]) < 2:
        pytest.skip("o provider não devolveu os blocos")
    ls, rm = done["actions"]
    assert ls["level"] == "free" and ls["auto"] == "free" and ls["status"] in ("executed", "failed")
    assert rm["level"] == "danger" and rm["danger"] and rm["status"] in ("pending", "blocked")  # the Safe profile even blocks it
    api.post(f"{API}/actions/{rm['id']}/approve", json={"always": True})
    assert "rm -rf src" not in api.get(f"{API}/projects/{project['id']}/allowed-commands").json()["commands"]


def test_new_project_with_a_mode(api):
    h = api.post(f"{API}/modes/templates/ideias").json()
    p = api.post(f"{API}/projects", json={"name": "Com modo", "folder": f"modes-new-{uuid.uuid4().hex[:6]}", "mode": h["key"]}).json()
    try:
        assert p["mode"] == h["key"]
        assert [a["key"] for a in api.get(f"{API}/modes/current", params={"project_id": p["id"]}).json()["actions"]] == ["chat", "plan", "build"]  # Ideias saves to ideias/ on request
        assert api.delete(f"{API}/modes/{h['key']}").status_code == 200
        assert api.get(f"{API}/projects/{p['id']}").json()["mode"] == "padrao"  # its mode was deleted: Projeto
    finally:
        api.delete(f"{API}/projects/{p['id']}")


PLAN = {"title": "Dois capítulos", "summary": "Começar a saga", "steps": ["Escrever o 1", "Escrever o 2"],
        "files": [{"path": "cap/01.md", "op": "create", "why": "abertura"}, {"path": "cap/02.md", "op": "create"}, {"path": "../fora.md"}]}


def test_planner_card_accept_and_build(api, project, build_profile):
    pid = project["id"]
    sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "plan"}).json()["id"]
    _, first = chat(api, sid, "ECOA:Plano velho.\n<<<HARNESS:PLAN>>>\n" + json.dumps(PLAN) + "\n<<<END>>>", mode="plan", mode_id="plan")
    if not first["message"].get("plan_doc"):
        pytest.skip("o provider não devolveu o plano")
    assert "PLANO" not in first["message"]["content"] and "CARTÃO DO PLANO" in last_system_prompt("CARTÃO DO PLANO")
    _, done = chat(api, sid, "ECOA:Plano ajustado.\n<<<HARNESS:PLAN>>>\n" + json.dumps(PLAN) + "\n<<<END>>>", mode="plan", mode_id="plan")
    msg = done["message"]
    assert msg["content"] == "Plano ajustado." and msg["plan_doc_status"] == "proposed"
    assert [f["path"] for f in msg["plan_doc"]["files"]] == ["cap/01.md", "cap/02.md"]  # "../fora.md" is dropped
    assert api.post(f"{API}/plans/{first['message']['id']}/accept").status_code == 409  # replaced by the adjusted one
    acc = api.post(f"{API}/plans/{msg['id']}/accept").json()
    assert acc["build_action"] == "build"

    blocks = ('<<<HARNESS:EDIT path="cap/01.md">>>\n# Um\n<<<END>>>\n<<<HARNESS:EDIT path="notas.md">>>\nfora do plano\n<<<END>>>\n'
              '<<<HARNESS:COMMAND>>>\nnode --help\n<<<END>>>')
    _, b = chat(api, sid, "ECOA:" + blocks, mode="build", mode_id="build", approved_plan=msg["id"])
    assert "PLANO APROVADO" in last_system_prompt("PLANO APROVADO")
    by = {a["path"] or a["command"]: a for a in b["actions"]}
    assert by["cap/01.md"]["status"] == "executed" and by["cap/01.md"]["auto"] == "plan"
    assert by["notas.md"]["status"] == "pending" and by["node --help"]["status"] == "pending"
    assert b["message"]["build"] == {"plan_id": msg["id"], "title": "Dois capítulos", "applied": ["cap/01.md"], "outside": ["notas.md"], "missing": ["cap/02.md"]}
    assert b["message"]["plan"] is True  # the file outside the plan: one approval

    # "Continuar construção": only what is missing
    _, c = chat(api, sid, 'ECOA:<<<HARNESS:EDIT path="cap/02.md">>>\n# Dois\n<<<END>>>', mode="build", mode_id="build", approved_plan=msg["id"])
    assert "Já gravados numa construção anterior: cap/01.md" in last_system_prompt("Já gravados numa construção anterior: cap/01.md")
    assert c["message"]["build"]["missing"] == [] and c["message"]["plan"] is False
    assert api.get(f"{API}/projects/{pid}/file", params={"path": "cap/02.md"}).json()["content"] == "# Dois\n"
    assert api.post(f"{API}/plans/{c['message']['id']}/undo").json()["undone"] == 1  # Desfazer

    # without approval (a page from before, or another session) it is the old way
    _, n = chat(api, sid, 'ECOA:<<<HARNESS:EDIT path="cap/03.md">>>\n# Três\n<<<END>>>', mode="build", mode_id="build", approved_plan=first["message"]["id"])
    assert n["actions"][0]["status"] == "pending" and n["message"]["build"] is None


def test_permitir_sempre(api, project, build_profile):
    pid = project["id"]
    sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "build"}).json()["id"]
    _, d = chat(api, sid, "ECOA:<<<HARNESS:COMMAND>>>\npython3 --help\n<<<END>>>", mode="build", mode_id="build")
    if not d["actions"]:
        pytest.skip("o provider não devolveu os blocos")
    a = d["actions"][0]
    assert a["status"] == "pending"
    assert api.post(f"{API}/actions/{a['id']}/approve", json={"always": True}).json()["status"] == "executed"
    assert "python3 --help" in api.get(f"{API}/projects/{pid}/allowed-commands").json()["commands"]
    _, d2 = chat(api, sid, "ECOA:<<<HARNESS:COMMAND>>>\npython3 --help\n<<<END>>>\n<<<HARNESS:COMMAND>>>\nnode --help\n<<<END>>>", mode="build", mode_id="build")
    assert [(x["command"], x["status"], x.get("auto") or None) for x in d2["actions"]] == [("python3 --help", "executed", "always"), ("node --help", "pending", None)]
    assert api.post(f"{API}/projects/{pid}/allowed-commands/remove", json={"command": "python3 --help"}).json()["commands"] == []


def test_plan_files_match_other_spellings(api, project):
    """The plan says "caído"; the block may come decomposed (i + ́) or without the accent: same file."""
    import unicodedata
    pid = project["id"]
    sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "plan"}).json()["id"]
    plan = {"title": "Cap 4", "steps": ["Escrever"], "files": [{"path": "historia/04-o-voo-caído.md", "op": "create"}, {"path": "historia/05-fim.md", "op": "create"}]}
    _, d = chat(api, sid, "ECOA:Plano.\n<<<HARNESS:PLAN>>>\n" + json.dumps(plan, ensure_ascii=False) + "\n<<<END>>>", mode="plan", mode_id="plan")
    if not d["message"].get("plan_doc"):
        pytest.skip("o provider não devolveu o plano")
    mid = d["message"]["id"]
    api.post(f"{API}/plans/{mid}/accept")
    nfd = unicodedata.normalize("NFD", "historia/04-o-voo-caído.md")
    _, b = chat(api, sid, f'ECOA:<<<HARNESS:EDIT path="{nfd}">>>\n# Quatro\n<<<END>>>\n<<<HARNESS:EDIT path="historia/05-FIM.md">>>\n# Fim\n<<<END>>>',
                mode="build", mode_id="build", approved_plan=mid)
    assert [a["status"] for a in b["actions"]] == ["executed", "executed"]
    assert b["message"]["build"]["missing"] == [] and b["message"]["build"]["outside"] == []


def test_chat_hands_off_to_planner_and_reject(api, project):
    pid = project["id"]
    sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "chat"}).json()["id"]
    _, d = chat(api, sid, "ECOA:Fechado, vou montar o plano!\n<<<HARNESS:PLANNER>>>\n<<<END>>>", mode="chat", mode_id="chat")
    msg = d["message"]
    if not msg.get("handoff") and "Fechado" not in msg["content"]:
        pytest.skip("o provider não devolveu o texto")
    assert "PASSAR PARA O PLANNER" in last_system_prompt("PASSAR PARA O PLANNER")
    assert msg["content"] == "" and msg["handoff"] == "plan"  # nothing said twice: the Planner explains
    # the Planner's card, rejected: back to the Chat
    _, p = chat(api, sid, "ECOA:Plano.\n<<<HARNESS:PLAN>>>\n" + json.dumps(PLAN) + "\n<<<END>>>", mode="plan", mode_id="plan")
    pm = p["message"]["id"]
    r = api.post(f"{API}/plans/{pm}/decline").json()
    assert r["plan_doc_status"] == "rejected" and r["chat_action"] == "chat"
    assert api.post(f"{API}/plans/{pm}/accept").status_code == 409
    # a chat-only mode has no Planner: no handoff rules
    api.patch(f"{API}/projects/{pid}", json={"mode": "chat"})
    try:
        _, d2 = chat(api, sid, "ECOA:oi", mode="chat", mode_id="chat")
        assert "PASSAR PARA O PLANNER" not in last_system_prompt() and d2["message"]["handoff"] is None
    finally:
        api.patch(f"{API}/projects/{pid}", json={"mode": "padrao"})


def test_auto_switch_off(api, project):
    """The mode's "Trocar de ação sozinha" off: no handoff rules, and a block she sends anyway is dropped."""
    pid = project["id"]
    m = api.post(f"{API}/modes", json={"name": "Sem troca", "actions": ["chat", "plan", "build"], "auto_switch": False}).json()
    assert m["auto_switch"] is False
    api.patch(f"{API}/projects/{pid}", json={"mode": m["key"]})
    try:
        sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "chat"}).json()["id"]
        _, d = chat(api, sid, "ECOA:Fechado!\n<<<HARNESS:PLANNER>>>\n<<<END>>>", mode="chat", mode_id="chat")
        if "Fechado" not in d["message"]["content"]:
            pytest.skip("o provider não devolveu o texto")
        assert "PASSAR PARA O PLANNER" not in last_system_prompt()
        assert d["message"]["content"] == "Fechado!" and d["message"]["handoff"] is None
    finally:
        api.patch(f"{API}/projects/{pid}", json={"mode": "padrao"})
        api.delete(f"{API}/modes/{m['key']}")


def test_plan_with_the_project_folder_in_front_and_a_folder_entry(api, project):
    """The plan says "<project folder>/estrutura/a.md" and lists "…/estrutura/"; the build writes "estrutura/a.md"."""
    pid, folder = project["id"], project["folder"]
    sid = api.post(f"{API}/sessions", json={"project_id": pid, "mode": "plan"}).json()["id"]
    plan = {"title": "Trilha", "steps": ["Criar"], "files": [{"path": f"{folder}/estrutura/", "op": "create"},
                                                         {"path": f"{folder}/estrutura/01-wifi/README.md", "op": "create"},
                                                         {"path": f"{folder}/lab-setup.md", "op": "create"}]}
    _, d = chat(api, sid, "ECOA:Plano.\n<<<HARNESS:PLAN>>>\n" + json.dumps(plan) + "\n<<<END>>>", mode="plan", mode_id="plan")
    if not d["message"].get("plan_doc"):
        pytest.skip("o provider não devolveu o plano")
    assert [f["path"] for f in d["message"]["plan_doc"]["files"]] == ["estrutura/", "estrutura/01-wifi/README.md", "lab-setup.md"]
    mid = d["message"]["id"]
    api.post(f"{API}/plans/{mid}/accept")
    _, b = chat(api, sid, 'ECOA:<<<HARNESS:EDIT path="estrutura/01-wifi/README.md">>>\n# Wi-Fi\n<<<END>>>\n<<<HARNESS:EDIT path="lab-setup.md">>>\n# Lab\n<<<END>>>',
                mode="build", mode_id="build", approved_plan=mid)
    assert [a["status"] for a in b["actions"]] == ["executed", "executed"]
    assert b["message"]["build"]["missing"] == [] and b["message"]["build"]["outside"] == []  # the folder entry doesn't count
