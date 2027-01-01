"""Phase 1 end to end, over HTTP: this file's own backend (temporary data) and its own scripted model."""
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
import requests

TMP = tempfile.mkdtemp(prefix="lumna-leitura-")
ROOT = f"{TMP}/ws"
with socket.socket() as _s:
    _s.bind(("127.0.0.1", 0))
    PORT = _s.getsockname()[1]
BASE_URL = f"http://127.0.0.1:{PORT}"
API = f"{BASE_URL}/api"


class Model(BaseHTTPRequestHandler):
    """Answers each request with the next step: a text, or (tool name, arguments[, what she says before it])."""
    steps: list = []
    seen: list = []

    def log_message(self, *a):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        Model.seen.append(body)
        step = Model.steps.pop(0) if Model.steps else "Fim."
        delta = {"role": "assistant", "content": step} if isinstance(step, str) else {
            "role": "assistant", "tool_calls": [{"index": 0, "id": f"c{len(Model.seen)}", "type": "function", "function": {"name": step[0], "arguments": json.dumps(step[1])}}]}
        if isinstance(step, tuple) and len(step) > 2:
            delta["content"] = step[2]  # said before the call
        chunk = {"id": "x", "object": "chat.completion.chunk", "created": 1, "model": "m", "choices": [{"index": 0, "delta": delta, "finish_reason": None}]}
        out = f"data: {json.dumps(chunk)}\n\ndata: [DONE]\n\n".encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)


@pytest.fixture(scope="module")
def client():
    os.makedirs(ROOT, exist_ok=True)
    env = {**os.environ, "SQLITE_PATH": f"{TMP}/h.db", "WORKSPACE_ROOT": ROOT, "JWT_SECRET": "a" * 64, "SECRETS_KEY": "b" * 64, "ADMIN_EMAIL": "t@t.app", "ADMIN_PASSWORD": "teste-123",
           "CORS_ORIGINS": BASE_URL, "ALLOW_PRIVATE_URLS": "true", "SANDBOX_DROP_PRIVILEGES": "false", "HARNESS_PORT": str(PORT), "HARNESS_OPEN_WAIT": "3"}
    with open(f"{TMP}/log", "w") as log:
        app = subprocess.Popen([sys.executable, "-m", "uvicorn", "server:app", "--port", str(PORT)], cwd=os.path.join(os.path.dirname(__file__), ".."), env=env, stdout=log, stderr=log)
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Model)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        s = requests.Session()
        s.trust_env = False
        s.headers["Origin"] = BASE_URL
        for _ in range(100):
            try:
                r = s.post(f"{API}/auth/login", json={"email": "t@t.app", "password": "teste-123"}, timeout=15)
                break
            except requests.ConnectionError:
                time.sleep(0.2)
        s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
        pid = s.post(f"{API}/providers", json={"name": "roteiro", "base_url": f"http://127.0.0.1:{srv.server_port}/v1", "api_key": "k", "models": ["m"]}).json()["id"]
        routing = s.get(f"{API}/settings").json()["routing"]
        s.put(f"{API}/settings", json={"routing": {k: {"provider_id": pid, "model": "m"} for k in routing}, "sandbox_profile": "build"})
        yield s
    finally:
        app.terminate()
        app.wait(10)
        srv.shutdown()


@pytest.fixture(scope="module")
def project(client):
    folder = f"leitura-{uuid.uuid4().hex[:6]}"
    p = client.post(f"{API}/projects", json={"name": "Leitura", "folder": folder}).json()
    base = os.path.join(ROOT, folder)
    os.makedirs(f"{base}/src", exist_ok=True)
    os.makedirs(f"{base}/node_modules/x", exist_ok=True)
    files = {"src/conta.py": "import os\n\n\ndef soma(a, b):\n    return a + b\n", "src/app.py": "from conta import soma\n\nprint(soma(1, 2))\n",
             "longo.txt": "\n".join(f"linha {n}" for n in range(1, 1001)), ".env": "CHAVE=muito-secreta\n", "node_modules/x/i.js": "soma()\n"}
    for k, v in files.items():
        with open(f"{base}/{k}", "w") as f:
            f.write(v)
    env = {**os.environ, "GIT_CONFIG_GLOBAL": "/dev/null"}
    for a in (["init", "-q"], ["add", "-f", "src", ".env"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "primeiro"]):
        subprocess.run(["git", *a], cwd=base, env=env, check=True)
    with open(f"{base}/src/app.py", "a") as f:
        f.write("print('novo')\n")
    with open(f"{base}/.env", "a") as f:
        f.write("OUTRA=tambem-secreta\n")
    yield p, base
    client.delete(f"{API}/projects/{p['id']}")


def talk(s, project, text, steps, mode="chat", sid=None, fluid=False, **extra):
    Model.steps, Model.seen = list(steps), []
    sid = sid or s.post(f"{API}/sessions", json={"project_id": project["id"] if project else None, "mode": mode}).json()["id"]
    r = s.post(f"{API}/sessions/{sid}/chat", json={"content": text, "mode": mode, "use_rag": False, "fluid": fluid, **extra}, timeout=60)
    evs = [json.loads(x[6:]) for x in r.text.splitlines() if x.startswith("data: ")]
    shown = ""  # what the screen had at each moment
    screens = []
    for e in evs:
        if e["type"] == "delta":
            shown += e["content"]
        elif e["type"] == "rewrite":
            shown = e["content"]
        screens.append(shown)
    done = next((e for e in evs if e["type"] == "done"), None)
    assert done, r.text[-800:]
    assert shown.strip() == done["message"]["content"].strip()  # the screen ends with what was saved
    return done["message"], screens, evs


def result(n=-1):
    """What the n-th request carried as the last tool result."""
    return [m["content"] for m in Model.seen[n]["messages"] if m["role"] == "tool"][-1]


@pytest.mark.parametrize("profile", ["safe", "build", "full"])
def test_reading_is_offered_in_every_profile(client, project, profile):
    client.put(f"{API}/settings", json={"sandbox_profile": profile})
    talk(client, project[0], "oi", ["Oi!"])
    names = {t["function"]["name"] for t in Model.seen[0]["tools"]}
    assert {"list_files", "read_file", "search_code", "git_status", "git_diff", "read_terminal"} <= names
    assert ("web_search" in names) == (profile == "full")
    talk(client, None, "oi", ["Oi!"])
    assert not {t["function"]["name"] for t in Model.seen[0].get("tools") or []} & {"read_file", "read_terminal"}
    client.put(f"{API}/settings", json={"sandbox_profile": "build"})


def test_where_is_it_defined_and_who_calls_it(client, project):
    m, _, _ = talk(client, project[0], "onde está definida a função soma e quem chama?",
                   [("search_code", {"texto": "soma"}), "`soma` está em src/conta.py:4 e quem chama é src/app.py:3."])
    first = result().splitlines()[1]
    assert first == "src/conta.py:4: def soma(a, b):   [definição]" and "src/app.py:3" in result() and "node_modules" not in result()
    assert m["content"].startswith("`soma` está em src/conta.py:4") and not m["check"] and not m["action_ids"]
    assert m["tools"][0]["status"] == "ok" and len(Model.seen) == 2


def test_a_wrong_place_goes_back_to_her(client, project):
    m, screens, _ = talk(client, project[0], "onde está definida a função soma?",
                         [("search_code", {"texto": "soma"}), "A `soma` está em src/conta.py:90.", "A `soma` está em src/conta.py:4."])
    assert m["content"] == "A `soma` está em src/conta.py:4." and not m["check"]
    assert "src/conta.py:90 não existe" in Model.seen[2]["messages"][-1]["content"]


def test_reading_in_pieces(client, project):
    talk(client, project[0], "lê o longo.txt", [("read_file", {"caminho": "longo.txt"}), ("read_file", {"caminho": "./longo.txt", "inicio": 990}), "Li o longo.txt."])
    assert "500: linha 500\n(tem mais: o arquivo vai até a linha 1000; continue com inicio=501)" in result(1)
    assert "1000: linha 1000" in result(2) and "989:" not in result(2)


def test_secrets_and_other_folders_stay_out(client, project):
    m, _, _ = talk(client, project[0], "lê tudo", [("read_file", {"caminho": ".env"}), ("read_file", {"caminho": "../../etc/passwd"}), ("search_code", {"texto": "secreta"}),
                                                    ("git_diff", {}), "Não consegui abrir o .env."])
    sent = json.dumps(Model.seen)
    assert "muito-secreta" not in sent and "tambem-secreta" not in sent and "root:" not in sent
    assert [t["status"] for t in m["tools"]] == ["error", "error", "ok", "ok"]
    assert "+print('novo')" in result()


def test_git_runs_nothing_from_the_repository(client, project):
    p, base = project
    flag = f"{base}/rodou"
    subprocess.run(["git", "config", "core.fsmonitor", f"touch {flag}; false"], cwd=base, check=True)
    subprocess.run(["git", "config", "diff.external", f"touch {flag}"], cwd=base, check=True)
    talk(client, p, "o que mudou no git?", [("git_status", {}), ("git_diff", {"caminho": "src/app.py"}), "Mudou o src/app.py."])
    assert "M src/app.py" in result(1) and "+print('novo')" in result(2) and not os.path.exists(flag)


@pytest.mark.parametrize("mode", ["chat", "build"])
def test_a_lie_is_never_seen(client, project, mode):
    lie = "Pronto! Criei o arquivo notas.md e testei, está tudo funcionando."
    m, screens, _ = talk(client, project[0], "cria o arquivo notas.md", [lie, lie, lie], mode)
    assert not any("Criei" in x for x in screens) and "Criei" not in m["content"]
    assert m["content"] == "Não consegui fazer isso agora." and m["check"] == ["Nada foi mudado no projeto nesta resposta."]
    assert len(Model.seen) == 3  # two chances, and no more spending
    assert not os.path.exists(f"{project[1]}/notas.md")


def test_sent_back_and_then_proposed(client, project):
    block = 'Propus o arquivo.\n<<<HARNESS:EDIT path="notas.md">>>\nleite\n<<<END>>>'
    m, screens, evs = talk(client, project[0], "cria o arquivo notas.md", ["Criei o notas.md!", block], "build")
    assert len(m["action_ids"]) == 1 and not any("Criei" in x for x in screens)
    a = client.get(f"{API}/actions?ids={m['action_ids'][0]}").json()[0]
    assert a["status"] == "pending" and a["new_content"] == "leite\n"


def test_says_it_read_and_did_not(client, project):
    m, screens, _ = talk(client, project[0], "o que o app.py faz?", ["Li o app.py: ele soma.", ("read_file", {"caminho": "src/app.py"}), "Li o app.py: ele importa `soma` e mostra 3."])
    assert m["content"] == "Li o app.py: ele importa `soma` e mostra 3." and not m["check"] and len(m["tools"]) == 1


def test_the_same_failure_three_times_stops(client, project):
    bad = ("read_file", {"caminho": "nada.py"})
    m, _, _ = talk(client, project[0], "lê o nada.py", [bad, bad, bad, "Não encontrei o nada.py no projeto."])
    assert len(m["tools"]) == 3 and not Model.seen[3].get("tools") and m["content"].startswith("Não encontrei")


def test_talk_is_not_touched(client, project):
    m, screens, evs = talk(client, project[0], "tô cansado hoje", ["Vem cá, descansa um pouco. Você fez muito hoje."])
    assert not m["check"] and len(Model.seen) == 1 and sum(e["type"] == "rewrite" for e in evs) == 0


# ---------- one conversation (fluid): she writes the files herself ----------
def work(s, project, text, steps, **kw):
    return talk(s, project[0], text, steps, fluid=True, **kw)


def write(path, content):
    return ("write_file", {"caminho": path, "conteudo": content})


def on_disk(project, path):
    try:
        with open(os.path.join(project[1], path)) as f:
            return f.read()
    except FileNotFoundError:
        return None


def test_work_done_by_her_passes(client, project):
    m, _, evs = work(client, project, "cria o arquivo ideias.md com uma ideia", [write("ideias.md", "roxo"), "Criei o ideias.md, amor."])
    assert on_disk(project, "ideias.md") == "roxo\n" and m["content"] == "Criei o ideias.md, amor." and not m["check"]
    assert len(Model.seen) == 2 and m["build"]["applied"] == ["ideias.md"]


def test_a_lie_sends_her_to_work(client, project):
    m, screens, _ = work(client, project, "cria o arquivo cores.md", ["Prontinho, criei o cores.md!", write("cores.md", "roxo"), "Agora sim: criei o cores.md."])
    assert not any("Prontinho" in x for x in screens) and on_disk(project, "cores.md") == "roxo\n" and not m["check"]


def test_a_text_told_in_the_chat_goes_to_the_file(client, project):
    story = "A chuva batia no telhado. " * 40
    m, screens, _ = work(client, project, "escreve o capítulo 1", [story, write("cap1.md", story), "O capítulo 1 está em cap1.md."])
    assert on_disk(project, "cap1.md") and m["content"] == "O capítulo 1 está em cap1.md." and not any("chuva" in x for x in screens)


def test_half_done_told_as_whole(client, project):
    said = "Criei o a.md e o b.md."
    m, _, _ = work(client, project, "cria os arquivos a.md e b.md", [write("a.md", "a"), said, said, said])
    assert "b.md" not in m["content"] and m["check"] == ["Não foi gravado nesta resposta: b.md."] and on_disk(project, "a.md") and on_disk(project, "b.md") is None


def test_a_file_is_replaced_only_by_who_read_it_whole(client, project):
    before = on_disk(project, "longo.txt")
    work(client, project, "troca a linha 1 do longo.txt", [write("longo.txt", "curto"), ("read_file", {"caminho": "longo.txt"}), write("longo.txt", "curto"), "Não consegui mudar o longo.txt ainda."])
    assert "ainda não o leu inteiro" in result(1) and "inicio=501" in result(3) and on_disk(project, "longo.txt") == before
    new = before.replace("linha 1\n", "linha um\n", 1)
    work(client, project, "troca a linha 1 do longo.txt", [("read_file", {"caminho": "longo.txt"}), ("read_file", {"caminho": "longo.txt", "inicio": 501}), write("longo.txt", new), "Troquei a linha 1 do longo.txt."])
    assert on_disk(project, "longo.txt") == new + "\n"


def test_keys_are_never_overwritten_blind(client, project):
    before = on_disk(project, ".env")
    work(client, project, "coloca a porta no .env", [write(".env", "PORTA=1"), "Não consigo mexer no .env: acrescenta PORTA=1 lá, tá?"])
    assert on_disk(project, ".env") == before and "guarda chaves" in result()


def test_outside_a_project_nothing_is_saved(client):
    m, screens, _ = talk(client, None, "cria o arquivo solto.md", ["Criei o arquivo solto.md.", "Aqui não consigo criar arquivo. Quer fazer isso num projeto?"], fluid=True)
    assert m["content"].startswith("Aqui não consigo") and not m["check"]


# ---------- phase 2: editing by piece ----------
def edit(path, piece, new, **kw):
    return ("edit_file", {"caminho": path, "trecho": piece, "novo": new, **kw})


def put(project, path, text, mode="w"):
    with open(os.path.join(project[1], path), mode, **({} if "b" in mode else {"newline": ""})) as f:
        f.write(text)


def raw(project, path):
    with open(os.path.join(project[1], path), "rb") as f:
        return f.read()


def test_two_files_in_one_ask(client, project):
    put(project, "x.py", "a = 1\nb = 2\n")
    put(project, "y.py", "a = 1\nc = 3\n")
    m, _, evs = work(client, project, "troca o a pra 9 no x.py e no y.py", [edit("x.py", "a = 1", "a = 9"), edit("y.py", "a = 1", "a = 9"), "Troquei o a nos dois: x.py e y.py."])
    assert raw(project, "x.py") == b"a = 9\nb = 2\n" and raw(project, "y.py") == b"a = 9\nc = 3\n" and not m["check"]
    assert m["build"]["applied"] == ["x.py", "y.py"] and "1: a = 9\n2: b = 2" in result(1)
    done = next(e for e in evs if e["type"] == "done")
    assert [(a["old_content"], a["new_content"]) for a in done["actions"]] == [("a = 1\nb = 2\n", "a = 9\nb = 2\n"), ("a = 1\nc = 3\n", "a = 9\nc = 3\n")]
    client.post(f"{API}/plans/{m['id']}/undo")
    assert raw(project, "x.py") == b"a = 1\nb = 2\n" and raw(project, "y.py") == b"a = 1\nc = 3\n"


def test_an_edit_that_finds_nothing_or_too_much(client, project):
    put(project, "z.py", "x = 1\ny = 2\nx = 1\n")
    said = "Mudei o z.py."
    m, _, _ = work(client, project, "troca o x pra 5 no z.py", [edit("z.py", "x = 7", "x = 5"), edit("z.py", "x = 1", "x = 5"), said, said, said])
    assert "não está em z.py" in result(1) and "1: x = 1" in result(1) and "aparece 2 vezes em z.py (linhas 1, 3)" in result(2)
    assert raw(project, "z.py") == b"x = 1\ny = 2\nx = 1\n" and "Mudei" not in m["content"] and m["check"]
    work(client, project, "troca todos os x pra 5 no z.py", [edit("z.py", "x = 1", "x = 5", todas=True), "Troquei os dois x do z.py."])
    assert raw(project, "z.py") == b"x = 5\ny = 2\nx = 5\n"


def test_line_numbers_and_line_endings(client, project):
    put(project, "w.txt", "um\r\ndois  \r\ntres\r\n")
    work(client, project, "muda o dois no w.txt", [edit("w.txt", "1: um\n2: dois", "1: um\n2: DOIS"), "Mudei o w.txt."])
    assert raw(project, "w.txt") in (b"um\r\nDOIS  \r\ntres\r\n", b"um\r\nDOIS\r\ntres\r\n")


def test_what_he_is_editing_is_his(client, project):
    put(project, "dele.md", "rascunho\n")
    m, _, _ = work(client, project, "troca rascunho por final no dele.md", [edit("dele.md", "rascunho", "final"), "Você está com o dele.md aberto sem salvar, então não mexi. Salva aí que eu troco."], editing=["dele.md"])
    assert raw(project, "dele.md") == b"rascunho\n" and "ainda não salvou" in result()
    # He saved something else after she read: her piece goes in, his change stays.
    put(project, "dele.md", "rascunho\nfim\n")
    steps = [("read_file", {"caminho": "dele.md"}), edit("dele.md", "rascunho", "final"), "Troquei no dele.md."]
    serve = Model.do_POST

    def meddle(self):
        if len(Model.seen) == 1:
            put(project, "dele.md", "rascunho\nfim dele\n")
        serve(self)
    Model.do_POST = meddle
    try:
        work(client, project, "troca rascunho por final no dele.md", steps)
    finally:
        Model.do_POST = serve
    assert raw(project, "dele.md") == b"final\nfim dele\n" and "tinha mudado depois que você leu" in result()


def test_changed_and_put_back_is_not_a_change(client, project):
    put(project, "vai.txt", "a\n")
    said = "Pronto, mudei o vai.txt."
    m, _, _ = work(client, project, "troca o a do vai.txt", [edit("vai.txt", "a", "b"), edit("vai.txt", "b", "a"), said, said, said])
    assert m["check"] and "mudei" not in m["content"]
    m, _, _ = work(client, project, "reescreve o vai.txt", [("read_file", {"caminho": "vai.txt"}), write("vai.txt", "a"), said, said, said])
    assert m["check"]  # "já estava com esse conteúdo" is not a change either


def test_files_that_would_be_spoiled(client, project):
    put(project, "latin.txt", "a\xe7\xe3o\n".encode("latin-1"), "wb")
    work(client, project, "troca no latin.txt", [edit("latin.txt", "a", "b"), "Não consegui mexer no latin.txt: ele não está em UTF-8."])
    assert raw(project, "latin.txt") == b"a\xe7\xe3o\n" and "estragaria" in result()


def test_observe_only_suggests(client, project):
    client.put(f"{API}/settings", json={"sandbox_profile": "safe"})
    try:
        put(project, "obs.md", "a\n")
        block = 'Te proponho assim:\n<<<HARNESS:EDIT path="obs.md">>>\nb\n<<<END>>>'
        m, _, evs = work(client, project, "troca o a por b no obs.md", ["Mudei o obs.md.", block])
        names = {t["function"]["name"] for t in Model.seen[0]["tools"]}
        assert "read_file" in names and not names & {"edit_file", "write_file", "delete_file"}
        assert raw(project, "obs.md") == b"a\n" and [a["status"] for a in next(e for e in evs if e["type"] == "done")["actions"]] == ["pending"]
        client.post(f"{API}/actions/{m['action_ids'][0]}/approve", json={})
        assert raw(project, "obs.md") == b"b\n"
    finally:
        client.put(f"{API}/settings", json={"sandbox_profile": "build"})


def test_a_block_over_a_file_she_did_not_read_waits(client, project):
    put(project, "cego.md", "texto importante\n")
    block = 'Atualizei.\n<<<HARNESS:EDIT path="cego.md">>>\nresumo\n<<<END>>>'
    m, _, _ = work(client, project, "atualiza o arquivo cego.md", [block])
    assert raw(project, "cego.md") == b"texto importante\n" and "espera você aprovar" in m["check"][0]


def test_steps_have_a_limit(client, project):
    client.put(f"{API}/settings", json={"tools": {"max_steps": 5}})
    try:
        put(project, "n.txt", "0\n")
        m, _, _ = work(client, project, "vai lendo o n.txt", [("read_file", {"caminho": "n.txt", "linhas": n}) for n in range(1, 6)] + ["Li o n.txt."])
        assert len(m["tools"]) == 5 and not Model.seen[5].get("tools")
    finally:
        client.put(f"{API}/settings", json={"tools": {"max_steps": 30}})


def test_stopping_keeps_what_was_written_undoable(client, project):
    put(project, "parei.txt", "antes\n")
    sid = client.post(f"{API}/sessions", json={"project_id": project[0]["id"], "mode": "chat"}).json()["id"]
    Model.steps, Model.seen = [edit("parei.txt", "antes", "depois")], []
    serve, hold = Model.do_POST, threading.Event()

    def slow(self):
        if len(Model.seen) == 1:
            hold.wait(10)
        serve(self)
    Model.do_POST = slow
    try:
        with client.post(f"{API}/sessions/{sid}/chat", json={"content": "troca antes por depois no parei.txt", "mode": "chat", "use_rag": False, "fluid": True}, stream=True, timeout=30) as r:
            for ln in r.iter_lines(decode_unicode=True):
                if "tool_end" in ln:
                    break
        time.sleep(1)
    finally:
        hold.set()
        Model.do_POST = serve
    m = [x for x in client.get(f"{API}/sessions/{sid}/messages").json() if x["role"] == "assistant"][-1]
    assert m["interrupted"] and m["build"]["applied"] == ["parei.txt"] and raw(project, "parei.txt") == b"depois\n"
    client.post(f"{API}/plans/{m['id']}/undo")
    assert raw(project, "parei.txt") == b"antes\n"
