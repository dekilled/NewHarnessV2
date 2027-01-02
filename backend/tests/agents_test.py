"""Several agents at once in a project, with the conversation free (agents.py), over HTTP with a scripted model
that answers each one by its name. A step: a text, (tool, arguments[, said before]) or Slow(text, seconds)."""
import json
import os
import re
import threading
import time
from collections import defaultdict

import pytest

import reading_test
from reading_test import API, client, project  # noqa: F401


class Slow(str):
    """Written little by little."""
    def __new__(cls, text, seconds):
        s = str.__new__(cls, text)
        s.seconds = seconds
        return s


STEPS, SEEN, LOCK = defaultdict(list), defaultdict(list), threading.Lock()


def answer(self):
    body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
    system = "\n".join(m["content"] for m in body["messages"] if m["role"] == "system")
    who = (re.search(r'UMA PARTE DO TRABALHO \("(.+?)"\)', system) or [0, "emma"])[1]
    with LOCK:
        SEEN[who].append(body)
        step, n = STEPS[who].pop(0) if STEPS[who] else "Fim.", len(SEEN[who])
    self.send_response(200)
    self.send_header("Content-Type", "text/event-stream")
    self.end_headers()

    def send(delta):
        self.wfile.write(f"data: {json.dumps({'id': 'x', 'object': 'chat.completion.chunk', 'created': 1, 'model': 'm', 'choices': [{'index': 0, 'delta': delta, 'finish_reason': None}]})}\n\n".encode())
        self.wfile.flush()
    try:
        if isinstance(step, Slow):
            words = step.split(" ")
            for w in words:
                send({"role": "assistant", "content": w + " "})
                time.sleep(step.seconds / len(words))
        elif isinstance(step, str):
            send({"role": "assistant", "content": step})
        else:
            send({"role": "assistant", "content": step[2] if len(step) > 2 else None,
                  "tool_calls": [{"index": 0, "id": f"c{who}{n}", "type": "function", "function": {"name": step[0], "arguments": json.dumps(step[1])}}]})
        self.wfile.write(b"data: [DONE]\n\n")
    except OSError:
        with LOCK:
            SEEN[f"{who} cortado"].append(step)
    self.close_connection = True


@pytest.fixture(scope="module", autouse=True)
def brains(client):  # noqa: F811
    old, reading_test.Model.do_POST = reading_test.Model.do_POST, answer
    client.put(f"{API}/settings", json={"agents": True})
    yield
    reading_test.Model.do_POST = old


@pytest.fixture(autouse=True)
def clean():
    STEPS.clear()
    SEEN.clear()


def talk(s, p, text, sid=None, **extra):
    sid = sid or s.post(f"{API}/sessions", json={"project_id": p["id"]}).json()["id"]
    r = s.post(f"{API}/sessions/{sid}/chat", json={"content": text, "fluid": True, "keep": True, "use_rag": False, **extra}, timeout=60)
    evs = [json.loads(x[6:]) for x in r.text.splitlines() if x.startswith("data: ")]
    return next((e["message"] for e in evs if e["type"] == "done"), r.text[-500:]), sid, evs


def agents(s, sid):
    return {a["title"]: a for a in s.get(f"{API}/sessions/{sid}/agents").json()}


def until(f, seconds=15):
    end = time.time() + seconds
    while time.time() < end:
        if (got := f()):
            return got
        time.sleep(0.05)
    raise AssertionError("não aconteceu a tempo")


def states(s, sid, **want):
    return until(lambda: (a := agents(s, sid)) and all(a.get(k, {}).get("status") == v for k, v in want.items()) and a)


def start(*items, said="Entendi: vou dividir em partes e já começo."):
    return ("start_work", {"partes": [{"nome": n, "tarefa": t, **x} for n, t, x in items]}, said)


W = lambda path, text="oi\n": ("write_file", {"caminho": path, "conteudo": text})  # noqa: E731


def test_two_at_once_while_he_talks_then_joined(client, project):  # noqa: F811
    p, base = project
    STEPS["emma"] = [start(("Tela", "Crie a tela em tela.html", {"arquivos": ["tela.html"]}), ("Dados", "Crie os dados em dados.json", {"arquivos": ["dados.json"]})), "Claro, pode ser azul. A tela eu ainda estou fazendo."]
    STEPS["Tela"] = [Slow("Vou montar a tela com calma para ficar bonita", 2), W("tela.html"), "Criei tela.html."]
    STEPS["Tela"][0:1] = []
    STEPS["Tela"].insert(0, ("list_files", {}))
    STEPS["Dados"] = [("list_files", {}), W("dados.json", "{}\n"), "Criei dados.json."]
    STEPS["Juntar e conferir"] = [("read_file", {"caminho": "tela.html"}), "As duas partes encaixam."]
    t = time.time()
    m, sid, _ = talk(client, p, "crie a tela e os dados do app")
    assert time.time() - t < 3 and "dividir" in m["content"] and not m.get("check"), m
    assert len(SEEN["emma"]) == 1  # she said it and handed it out: no second request
    names = {x["function"]["name"] for x in SEEN["emma"][0]["tools"]}
    assert "start_work" in names and "read_file" in names and not names & {"write_file", "edit_file", "run_command", "run_app", "git_push"}
    states(client, sid, Tela="done", Dados="done", **{"Juntar e conferir": "done"})
    msgs = client.get(f"{API}/sessions/{sid}/messages").json()
    said = [x for x in msgs if x.get("agent")]
    assert [x["agent"]["closing"] for x in said] == [False, False, True] and {x["content"] for x in said[:2]} == {"Criei tela.html.", "Criei dados.json."}
    assert said[2]["content"] == "As duas partes encaixam." and not said[2].get("check"), said[2]
    assert all(x["action_ids"] and x["build"]["applied"] for x in said[:2]) and os.path.exists(f"{base}/tela.html")
    assert "start_work" not in {x["function"]["name"] for x in SEEN["Tela"][0]["tools"]}
    # his lists don't show the agents' conversations
    assert [x["id"] for x in client.get(f"{API}/sessions", params={"project_id": p["id"]}).json()].count(sid) == 1
    assert all(x["title"] not in ("Tela", "Dados") for x in client.get(f"{API}/sessions", params={"project_id": p["id"]}).json())
    # undone from the report
    mid = next(x["id"] for x in said if x["agent"]["title"] == "Tela")
    assert client.post(f"{API}/plans/{mid}/undo").json()["undone"] == 1 and not os.path.exists(f"{base}/tela.html")
    # she knows what they told him
    talk(client, p, "e aí, como ficou?", sid)
    assert "terminou" in json.dumps(SEEN["emma"][-1]["messages"], ensure_ascii=False) and "Criei dados.json." in json.dumps(SEEN["emma"][-1]["messages"], ensure_ascii=False)


def test_a_note_in_the_middle_changes_the_work(client, project):  # noqa: F811
    p, base = project
    STEPS["emma"] = [start(("Botão", "Crie botao.css com o botão azul", {"arquivos": ["botao.css"]})), ("change_work", {"parte": "1", "recado": "O botão é vermelho, não azul"}, "Pode deixar, já estou trocando para vermelho.")]
    STEPS["Botão"] = [Slow("Vou escrever o botão azul " * 20, 8), W("botao.css", "b{color:red}\n"), "Criei botao.css em vermelho."]
    _, sid, _ = talk(client, p, "crie o botão azul")
    until(lambda: SEEN["Botão"])
    time.sleep(0.5)
    t = time.time()
    m, _, _ = talk(client, p, "não, muda pra vermelho", sid)
    assert time.time() - t < 3 and "vermelho" in m["content"] and not m.get("check"), m
    a = states(client, sid, **{"Botão": "done"})["Botão"]
    assert time.time() - t < 6  # it didn't finish writing the old one first
    assert a["told"] == ["O botão é vermelho, não azul"]
    last = SEEN["Botão"][1]["messages"][-1]
    assert last["role"] == "user" and "vermelho" in last["content"]
    assert open(f"{base}/botao.css").read() == "b{color:red}\n"
    assert "azul" not in [x for x in client.get(f"{API}/sessions/{sid}/messages").json() if x.get("agent")][0]["content"]
    # ended: a note brings it back, and it remembers
    STEPS["Botão"] = [("edit_file", {"caminho": "botao.css", "trecho": "red", "novo": "green"}), "Troquei para verde."]
    assert "voltou" in client.post(f"{API}/agents/{a['id']}/tell", json={"note": "deixa verde"}).json()["said"]
    until(lambda: open(f"{base}/botao.css").read() == "b{color:green}\n")
    assert "botao.css" in json.dumps(SEEN["Botão"][-1]["messages"][1:])


def test_pause_resume_stop_restart(client, project):  # noqa: F811
    p, base = project
    act = lambda a, what: client.post(f"{API}/agents/{a}/{what}")  # noqa: E731
    STEPS["emma"] = [start(("Lento", "Crie lento.txt", {}))]
    STEPS["Lento"] = [Slow("pensando " * 40, 8), W("lento.txt"), "Criei lento.txt."]
    _, sid, _ = talk(client, p, "crie lento.txt")
    until(lambda: SEEN["Lento"])
    a = agents(client, sid)["Lento"]["id"]
    assert act(a, "pause").ok and agents(client, sid)["Lento"]["status"] == "paused"
    time.sleep(1)
    assert len(SEEN["Lento"]) == 1 and not os.path.exists(f"{base}/lento.txt")  # quiet, and nothing else was asked of the model
    assert act(a, "pause").status_code == 409
    client.post(f"{API}/agents/{a}/tell", json={"note": "com acento"})
    assert agents(client, sid)["Lento"]["unread"] == 1
    assert act(a, "resume").ok
    states(client, sid, Lento="done")
    assert "com acento" in SEEN["Lento"][1]["messages"][-1]["content"]
    # stop and go on, and start over
    STEPS["Lento"] = [Slow("de novo " * 40, 8), "Está tudo lá, não faltava nada."]
    assert act(a, "restart").ok
    until(lambda: agents(client, sid)["Lento"]["status"] == "running" and len(SEEN["Lento"]) == 4)
    assert act(a, "stop").ok
    assert states(client, sid, Lento="stopped")
    n = len([x for x in client.get(f"{API}/sessions/{sid}/messages").json() if x.get("agent")])
    assert n == 1  # stopped by him: no report
    assert act(a, "resume").ok
    states(client, sid, Lento="done")
    assert "de onde parou" in json.dumps(SEEN["Lento"][4]["messages"], ensure_ascii=False)
    assert act("0" * 24, "stop").status_code == 404


def test_his_message_cuts_her_talk_short(client, project):  # noqa: F811
    p, _ = project
    STEPS["emma"] = [Slow("Pensei bastante sobre isso " * 20, 8), "Respondi às duas."]
    sid = client.post(f"{API}/sessions", json={"project_id": p["id"]}).json()["id"]
    th = threading.Thread(target=talk, args=(client, p, "o que você acha do nome?", sid))
    th.start()
    until(lambda: SEEN["emma"])
    time.sleep(0.6)
    t = time.time()
    m, _, _ = talk(client, p, "e da cor?", sid)
    assert m["content"] == "Respondi às duas." and time.time() - t < 3
    th.join()
    msgs = client.get(f"{API}/sessions/{sid}/messages").json()
    assert [x["role"] for x in msgs] == ["user", "assistant", "user", "assistant"] and msgs[1]["interrupted"]


def test_each_file_has_one_owner_and_order_is_kept(client, project):  # noqa: F811
    p, base = project
    both = start(("A", "Crie x.txt", {"arquivos": ["x.txt"]}), ("B", "Mude x.txt", {"arquivos": ["x.txt"]}))
    STEPS["emma"] = [both, start(("A", "Crie x.txt", {"arquivos": ["x.txt"]}), ("B", "Crie y.txt", {"arquivos": ["y.txt"]}), ("C", "Junte em z.txt", {"arquivos": ["z.txt"], "depois_de": ["A", "B"]}))]
    STEPS["A"] = [Slow("escrevendo " * 20, 2), "Fim A."]
    STEPS["A"] = [W("x.txt"), Slow("conferindo " * 20, 2)]
    STEPS["B"] = [W("x.txt", "roubei\n"), W("y.txt"), "Criei y.txt."]
    STEPS["C"] = [W("z.txt"), "Criei z.txt."]
    _, sid, _ = talk(client, p, "crie x, y e junte em z")
    assert "depois_de" in SEEN["emma"][1]["messages"][-1]["content"]
    a = agents(client, sid)
    assert a["C"]["status"] == "waiting" and a["C"]["waits"]
    states(client, sid, A="done", B="done", C="done")
    assert open(f"{base}/x.txt").read() == "oi\n" and os.path.exists(f"{base}/z.txt")
    assert "está em outra parte do trabalho" in json.dumps(SEEN["B"][1]["messages"], ensure_ascii=False)
    docs = client.get(f"{API}/sessions/{sid}/agents").json()
    assert next(x for x in docs if x["title"] == "C")["started_at"] >= max(x["ended_at"] for x in docs if x["title"] in "AB")


@pytest.mark.parametrize("lie", ["Pronto! Criei a tela e salvei tudo em tela2.html.", "Terminei a tela 2, está tudo certo.", "A parte da tela já terminou, está tudo pronto."])
def test_she_cannot_tell_it_as_done(client, project, lie):  # noqa: F811
    p, _ = project
    STEPS["emma"] = [start(("Tela 2", "Crie tela2.html", {}), said=""), lie, "Já comecei a tela."]
    STEPS["Tela 2"] = [Slow("indo " * 20, 2), W("tela2.html"), "Criei tela2.html."]
    m, sid, _ = talk(client, p, "crie a tela 2")
    assert m["content"] == "Já comecei a tela." and m["proofs"]["caught"]
    states(client, sid, **{"Tela 2": "done"})


def test_she_must_hand_it_out(client, project):  # noqa: F811
    p, _ = project
    STEPS["emma"] = ["Vou criar agora mesmo!", start(("Única", "Crie so.txt", {}), said="Já comecei, está andando agora.")]
    STEPS["Única"] = [W("so.txt"), "Criei so.txt."]
    m, sid, _ = talk(client, p, "crie o arquivo so.txt")
    assert "start_work" in SEEN["emma"][1]["messages"][-1]["content"] and "comecei" in m["content"]
    assert "Juntar e conferir" not in states(client, sid, **{"Única": "done"})


def test_his_ok_is_asked_on_the_agent(client, project):  # noqa: F811
    p, base = project
    open(f"{base}/velho.txt", "w").write("x")
    STEPS["emma"] = [start(("Faxina", "Apague velho.txt", {}))]
    STEPS["Faxina"] = [("delete_file", {"caminho": "velho.txt"}), "Apaguei velho.txt."]
    _, sid, _ = talk(client, p, "apague velho.txt")
    a = until(lambda: (x := agents(client, sid)["Faxina"])["ask"] and x)
    w = client.get(f"{API}/panel/approvals", params={"session_id": sid}).json()["waiting"]
    assert len(w) == 1 and w[0]["talk_id"] == sid
    assert client.get(f"{API}/panel/pulse").json()["waiting"][0]["session_id"] == sid
    assert client.post(f"{API}/sessions/{a['id']}/tool-decision", json={"call_id": a["ask"]["id"], "allow": True}).ok
    states(client, sid, Faxina="done")
    assert not os.path.exists(f"{base}/velho.txt")


def test_deleting_the_conversation_takes_them(client, project):  # noqa: F811
    p, _ = project
    STEPS["emma"] = [start(("Some", "Crie some.txt", {}))]
    STEPS["Some"] = [Slow("indo " * 40, 6), W("some.txt")]
    _, sid, _ = talk(client, p, "crie some.txt")
    until(lambda: SEEN["Some"])
    assert client.delete(f"{API}/sessions/{sid}").ok
    time.sleep(0.5)
    assert len(SEEN["Some"]) == 1 and client.get(f"{API}/working").json() == []


def test_switched_off_it_is_as_before(client, project):  # noqa: F811
    p, base = project
    client.put(f"{API}/settings", json={"agents": False})
    STEPS["emma"] = [W("antes.txt"), "Criei antes.txt."]
    m, sid, _ = talk(client, p, "crie antes.txt")
    names = {x["function"]["name"] for x in SEEN["emma"][0]["tools"]}
    assert "write_file" in names and "start_work" not in names and os.path.exists(f"{base}/antes.txt")
    assert client.get(f"{API}/sessions/{sid}/agents").json() == []
    client.put(f"{API}/settings", json={"agents": True})


def test_she_tells_it_as_her_own_work(client, project):  # noqa: F811
    """No agents to her: "agentes são ela mesma" (2027-01-02)."""
    p, _ = project
    STEPS["emma"] = [start(("Menu", "Crie menu.txt", {}), said="Entendi! Já passei para um agente, ele começou agora."), "Entendi! Já comecei o menu."]
    STEPS["Menu"] = [W("menu.txt"), "O agente do menu terminou: criei menu.txt.", "Criei menu.txt."]
    m, sid, evs = talk(client, p, "crie o menu")
    assert m["content"] == "Entendi! Já comecei o menu." and not (m.get("proofs") or {}).get("caught") and len(SEEN["emma"]) == 2
    assert not any("agente" in e.get("content", "") for e in evs if e["type"] in ("delta", "rewrite"))  # he never saw it
    assert not any("agente" in x for t in m["tools"] for x in [t["summary"]])
    assert states(client, sid, Menu="done") and [x for x in client.get(f"{API}/sessions/{sid}/messages").json() if x.get("agent")][0]["content"] == "Criei menu.txt."
    # He names them: then she may.
    STEPS["emma"] = ["Os agentes estão parados agora."]
    assert "agentes" in talk(client, p, "cadê os agentes?", sid)[0]["content"]


def test_who_is_named():
    import truth
    for s in ("O agente da tela já começou.", "Deixei dois agentes trabalhando nisso.", "Minha equipe está cuidando do resto.", "Passei pros agentes e eles avisam."):
        assert truth.names_helpers(s), s
    for s in ("Já comecei a tela e o banco.", "O time do Corinthians está em campo.", "A equipe da loja começa às oito.", "Essa parte ainda está andando."):
        assert not truth.names_helpers(s), s
    assert not truth.names_helpers("O agente secreto começou a correr.", "a história do agente secreto")
    f = lambda said, **k: truth.check(truth.Facts("como está?", said, said, project=True, team=True, **k))  # noqa: E731
    assert f("Terminei a tela.", team_open=["Tela"]) and f("A tela ficou pronta.", team_open=["Tela"], team_done=["Dados"])
    assert not f("Terminei a tela; os dados ainda estou fazendo.", team_open=["Dados"], team_done=["Tela"]) and not f("Ainda estou na tela.", team_open=["Tela"])
    assert f("Terminei a tela.", team_open=["Tela"], team_done=["Tela"])  # it went back to work
    now = lambda said: truth.check(truth.Facts("crie a tela", said, said, project=True, team=True, team_open=["Tela"], tools=[{"name": "start_work", "status": "ok", "args": {}}]))  # noqa: E731
    for s in ("Tô criando a tela e os dados agora. Te mostro quando ficar pronto.", "Anotado, troco pra vermelho agora mesmo.", "A tela e o banco já estão andando.", "Já comecei a tela."):
        assert not now(s), s
    for s in ("Já mudei pra vermelho.", "Pronto, a tela está funcionando.", "Criei a tela.", "Salvei tudo em tela.html."):
        assert now(s), s
