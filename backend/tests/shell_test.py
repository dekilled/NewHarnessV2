"""Phase 3 end to end: she runs the project's commands, reads the error, fixes it and proves it, in one answer."""
import json
import os
import sys
import threading
import time
import uuid

import pytest

sys.path.insert(0, os.path.dirname(__file__))
from reading_test import API, ROOT, Model, client, result  # noqa: F401  (client is the fixture)

LINT = "const s=require('fs').readFileSync('src/app.js','utf8');\nconst bad=s.split('\\n').findIndex(l=>/\\bvar\\b/.test(l));\nif(bad>=0){console.error('src/app.js:'+(bad+1)+':1  error  Unexpected var  no-var');process.exit(1)}\nconsole.log('lint ok')\n"
FILES = {
    "package.json": json.dumps({"scripts": {"lint": "node lint.js", "test": "node test.js", "dev": "vite", "fake": "echo ok", "test:fake": "echo ok || true"}}),
    "lint.js": LINT,
    "test.js": "const {soma}=require('./src/app.js');\nif(soma(1,2)!==3){console.error('1 failing: soma');process.exit(1)}\nconsole.log('1 passing')\n",
    "src/app.js": "var soma = (a, b) => a + b;\nmodule.exports = { soma };\n",
    "slow.js": "require('fs').writeFileSync('pid', String(process.pid));\nconsole.log('comecei');\nsetInterval(() => {}, 1000);\n",
    "gera.js": "require('fs').writeFileSync('gerado.txt', 'novo\\n');require('fs').writeFileSync('src/app.js', '// trocado\\n');\n",
    "segredo.js": "console.log(require('fs').readFileSync('.env', 'utf8'));\n",
    ".env": "CHAVE=muito-secreta-123\n",
}


@pytest.fixture()
def app(client):
    folder = f"cmd-{uuid.uuid4().hex[:6]}"
    p = client.post(f"{API}/projects", json={"name": f"App {folder[-4:]}", "folder": folder}).json()
    for k, v in FILES.items():
        path = os.path.join(ROOT, folder, k)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as f:
            f.write(v)
    yield p
    client.put(f"{API}/settings", json={"sandbox_profile": "build"})
    client.delete(f"{API}/projects/{p['id']}")


def disk(p, rel):
    path = os.path.join(ROOT, p["folder"], rel)
    return open(path).read() if os.path.exists(path) else None


def work(s, project, text, steps, decide=lambda ev: True, sid=None, always=False, on=None, **extra):
    """Sends a message and answers the app's questions: (message, the questions, every event, session)."""
    Model.steps, Model.seen = list(steps), []
    sid = sid or s.post(f"{API}/sessions", json={"project_id": project["id"] if project else None}).json()["id"]
    evs, asked = [], []
    with s.post(f"{API}/sessions/{sid}/chat", json={"content": text, "fluid": True, "use_rag": False, **extra}, stream=True, timeout=60) as r:
        for line in r.iter_lines(chunk_size=1):
            if not line.startswith(b"data: "):
                continue
            ev = json.loads(line[6:])
            evs.append(ev)
            if ev["type"] == "tool_confirm":
                asked.append(ev)
                s.post(f"{API}/sessions/{sid}/tool-decision", json={"call_id": ev["tool"]["id"], "allow": decide(ev), "always": always})
            if on and on(ev, sid):
                break
    done = next((e["message"] for e in evs if e["type"] == "done"), None)
    return done, asked, evs, sid


run = lambda cmd, **a: ("run_command", {"comando": cmd, **a})  # noqa: E731
FIX = ("edit_file", {"caminho": "src/app.js", "trecho": "var soma", "novo": "const soma"})


def test_fix_and_prove(client, app):
    """The plan's own acceptance: a lint error, "corrige e prova", no approval for each small step."""
    m, asked, evs, sid = work(client, app, "tem um erro de lint no projeto, corrige e prova", [run("npm run lint"), FIX, run("npm run lint"), "Troquei o var por const. O lint passou."])
    assert len(asked) == 1 and asked[0]["shown"] == "npm run lint" and "primeira vez" in asked[0]["reason"]
    runs = [t["run"] for t in m["tools"] if t.get("run")]
    assert [(r["ok"], r["exit"], r["kinds"]) for r in runs] == [(False, 1, ["lint"]), (True, 0, ["lint"])]
    assert "no-var" in result(1) and "FALHOU" in result(1) and "const soma" in disk(app, "src/app.js")
    assert m["content"] == "Troquei o var por const. O lint passou." and not m["check"]
    # Next time it runs alone; when the script behind it changes, it asks again.
    _, asked, _, _ = work(client, app, "roda o lint", [run("npm run lint"), "O lint passou."])
    assert not asked
    with open(os.path.join(ROOT, app["folder"], "package.json"), "w") as f:
        f.write(FILES["package.json"].replace("node lint.js", "node gera.js"))
    _, asked, _, _ = work(client, app, "roda o lint", [run("npm run lint"), "Não rodei."], decide=lambda ev: False)
    assert len(asked) == 1 and "mudou" in asked[0]["reason"] and disk(app, "gerado.txt") is None


def test_one_proof_does_not_serve_another(client, app):
    lie = "Corrigi, e os testes passaram."
    m, _, evs, _ = work(client, app, "corrige o lint do projeto e prova", [run("npm run lint"), FIX, run("npm run lint"), lie, run("npm test"), lie])
    assert m["content"] == lie and not m["check"]  # sent back, ran the test, and then it was true
    assert not any(lie in e.get("content", "") for e in evs[:[i for i, e in enumerate(evs) if e["type"] == "tool_end"][-1]])
    m, _, _, _ = work(client, app, "corrige o lint do projeto e prova", [run("npm run lint"), lie, lie, lie])
    assert "testes passaram" not in m["content"] and m["check"]


def test_a_proof_before_the_last_change_is_old(client, app):
    back = ("edit_file", {"caminho": "src/app.js", "trecho": "a + b", "novo": "b + a"})
    m, _, _, _ = work(client, app, "inverte a soma no arquivo src/app.js e testa", [run("npm test"), back, "Mudei, e o teste passou.", run("npm test"), "Mudei, e o teste passou."])
    assert "antes da última mudança" in Model.seen[3]["messages"][-1]["content"] and not m["check"]


def test_what_asks_and_what_runs(client, app):
    free = work(client, app, "olha o git status", [run("ls src"), "Tem um app.js."])
    assert not free[1]
    m, asked, _, _ = work(client, app, "instala o axios", [run("npm install axios"), "Você não deixou, então não instalei."], decide=lambda ev: False)
    assert asked[0]["always"] and not asked[0]["danger"] and m["tools"][0]["status"] == "denied"
    m, asked, _, _ = work(client, app, "apaga a pasta src", [run("rm -rf src"), "Não consegui apagar por comando."])
    assert disk(app, "src/app.js") and not m["tools"][0].get("run")
    m, _, _, _ = work(client, app, "roda o app", [run("npm run dev"), "Não consegui por aqui: é um servidor."])
    assert "servidor" in result() and m["tools"][0]["status"] == "error"
    m, asked, _, _ = work(client, app, "sai da pasta", [run("node ../outro/x.js"), "Não consegui: fica fora do projeto."])
    assert not asked and "fora da pasta" in result()
    client.put(f"{API}/settings", json={"sandbox_profile": "safe"})
    work(client, app, "roda os testes", ["Não posso rodar neste perfil."])
    assert "run_command" not in {t["function"]["name"] for t in Model.seen[0]["tools"]}


def test_always(client, app):
    _, asked, _, sid = work(client, app, "roda o gera.js", [run("node gera.js"), "Rodei o gera.js."], always=True)
    assert len(asked) == 1 and disk(app, "gerado.txt") == "novo\n"
    _, asked, _, _ = work(client, app, "roda o gera.js", [run("node gera.js"), "Rodei o gera.js."])
    assert not asked


def test_what_a_command_changed_is_undone(client, app):
    m, _, _, _ = work(client, app, "roda o gera.js", [run("node gera.js"), "Rodei, e ele mudou dois arquivos."])
    assert disk(app, "src/app.js") == "// trocado\n" and set(m["build"]["applied"]) == {"gerado.txt", "src/app.js"}
    client.post(f"{API}/plans/{m['id']}/undo")
    assert disk(app, "gerado.txt") is None and disk(app, "src/app.js") == FILES["src/app.js"]


def test_secrets_never_reach_the_model(client, app):
    work(client, app, "roda o segredo.js", [run("node segredo.js"), run("cat .env"), "Rodei o segredo.js."])
    assert "muito-secreta" not in json.dumps(Model.seen) and "[segredo]" in json.dumps(Model.seen)


def test_an_empty_script_proves_nothing(client, app):
    m, _, _, _ = work(client, app, "roda os testes", [run("npm run test:fake"), "Os testes passaram.", "Os testes passaram.", "Os testes passaram."])
    assert m["check"] and "passaram" not in m["content"]


def test_the_same_error_three_times_stops(client, app):
    bad = ("write_file", {"caminho": "nota.md", "conteudo": "x"})
    steps = [run("npm run lint"), bad, run("npm run lint"), ("edit_file", {"caminho": "nota.md", "trecho": "x", "novo": "y"}), run("npm run lint"), "O lint ainda falha: src/app.js usa var. Não consegui consertar."]
    m, _, _, _ = work(client, app, "corrige o lint do projeto e prova", steps)
    assert not Model.seen[-1].get("tools") and "ainda falha" in m["content"] and not m["check"]


def alive(pid):
    try:
        with open(f"/proc/{pid}/stat") as f:
            return f.read().split()[2] != "Z"
    except OSError:
        return False


def started(app):
    for _ in range(100):
        if (pid := disk(app, "pid")):
            return int(pid)
        time.sleep(0.05)
    raise AssertionError("não começou")


@pytest.mark.parametrize("keep", [True, False])
def test_stop_takes_the_command_down(client, app, keep):
    """keep: the page's Parar button; without it, the page that goes away."""
    def on(ev, sid):
        if ev["type"] != "tool_progress":
            return False
        if not ev["line"]:
            return False
        assert ev["line"] == "comecei"
        if keep:
            threading.Thread(target=lambda: client.post(f"{API}/sessions/{sid}/stop")).start()
        return not keep
    m, _, _, sid = work(client, app, "roda o slow.js", [run("node slow.js"), "Nunca chega."], on=on, keep=keep)
    pid = started(app)
    for _ in range(60):
        if not alive(pid) and len(client.get(f"{API}/sessions/{sid}/messages").json()) == 2:
            break
        time.sleep(0.1)
    last = client.get(f"{API}/sessions/{sid}/messages").json()[-1]
    assert not m and not alive(pid) and last["interrupted"] and last["tools"][-1]["summary"] == "Parado: node slow.js"
    assert client.get(f"{API}/sessions/{sid}/live").status_code == 204
    assert disk(app, "pid")
    client.post(f"{API}/plans/{last['id']}/undo")
    assert disk(app, "pid") is None  # what it had written goes back too


def test_the_work_goes_on_without_the_page(client, app):
    """The screen goes off in the middle: the answer finishes, and the page that comes back sees all of it."""
    _, _, _, sid = work(client, app, "corrige o lint do projeto e prova", [run("npm run lint"), FIX, run("npm run lint"), "Troquei o var por const. O lint passou."], on=lambda ev, sid: ev["type"] == "tool_confirm", keep=True)
    for _ in range(100):
        if len(m := client.get(f"{API}/sessions/{sid}/messages").json()) == 2:
            break
        time.sleep(0.1)
    assert m[-1]["content"] == "Troquei o var por const. O lint passou." and not m[-1]["interrupted"] and "const soma" in disk(app, "src/app.js")
    # Coming back in the middle: the question is still there, and answering it from the new page works.
    with open(os.path.join(ROOT, app["folder"], "package.json"), "w") as f:
        f.write(FILES["package.json"].replace("node lint.js", "node lint.js ."))
    Model.steps = [run("npm run lint"), "O lint passou."]
    with client.post(f"{API}/sessions/{sid}/chat", json={"content": "roda o lint", "fluid": True, "use_rag": False, "keep": True}, stream=True, timeout=30) as r:
        for line in r.iter_lines(chunk_size=1):
            if b"tool_confirm" in line:
                break
    assert client.post(f"{API}/sessions/{sid}/chat", json={"content": "oi", "fluid": True, "keep": True}).status_code == 409
    kinds = []
    with client.get(f"{API}/sessions/{sid}/live", stream=True, timeout=30) as r:
        for line in r.iter_lines(chunk_size=1):
            if line.startswith(b"data: "):
                ev = json.loads(line[6:])
                kinds.append(ev["type"])
                if ev["type"] == "tool_confirm":
                    client.post(f"{API}/sessions/{sid}/tool-decision", json={"call_id": ev["tool"]["id"], "allow": True})
    assert kinds[0] == "meta" and kinds[-1] == "done"


def test_from_the_chat_too(client, app):
    """Outside the project: the same work, the same permissions."""
    m, asked, _, _ = work(client, None, f"no projeto {app['name']}, corrige o lint e prova", [run("npm run lint", projeto=app["name"]), FIX, run("npm run lint"), "Troquei o var por const. O lint passou."])
    assert len(asked) == 1 and app["name"] in asked[0]["shown"] and not m["check"] and "const soma" in disk(app, "src/app.js")
    assert [t["run"]["ok"] for t in m["tools"] if t.get("run")] == [False, True]


def test_kinds_and_names():
    for k, v in {"WORKSPACE_ROOT": ROOT, "SECRETS_KEY": "b" * 64, "JWT_SECRET": "a" * 64, "SQLITE_PATH": f"{ROOT}/../x.db"}.items():
        os.environ.setdefault(k, v)
    from pathlib import Path
    import shell_tools as st
    d = Path(ROOT) / "nada"
    for cmd, want in {"pytest -q": ["test"], "python3 -m pytest": ["test"], "npx eslint src": ["lint"], "tsc --noEmit": ["types"], "node app.js": ["run"], "npm install jest": ["run"],
                      "pytest || true": ["run"], "python3 test_soma.py": ["test"], "make build": ["build"], "ls tests": ["run"], "node latest.js": ["run"]}.items():
        assert st.kinds_of(d, cmd) == want, cmd
    os.makedirs(Path(ROOT) / "nomes" / "web", exist_ok=True)
    assert st.normal("nomes", "cd web && npm test", "", False) == ("npm test", "web")
    assert st.normal("nomes", "`pytest tests/a.py`", "", False) == ("python3 -m pytest tests/a.py", "")


def test_run_then_delete_in_the_order_he_asked(client, app):
    with open(os.path.join(ROOT, app["folder"], "velho.txt"), "w") as f:
        f.write("oi\n")
    steps = [run("node -v"), ("delete_file", {"caminho": "velho.txt"}), "Rodei o comando e apaguei o velho.txt."]
    m, _, _, _ = work(client, app, "roda node -v e apaga o velho.txt", steps)
    assert m["content"] == steps[-1] and not m["check"]
    assert not os.path.exists(os.path.join(ROOT, app["folder"], "velho.txt"))
