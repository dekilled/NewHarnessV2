"""Her head across the conversation: a scene told in the chat, what she read before, what she keeps about him, and orders that don't clash."""
import json
import os
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import threading

import pytest

from desk_test import chat, two  # noqa: F401
from reading_test import API, ROOT, Model, client, project, result, talk  # noqa: F401

RUSH = "\n\n".join(["Aiko chegou na feira com a prima e as duas ficaram olhando as bancas cheias de gente."] + ["— Vamos logo.", "— Calma.", "— Ela está longe.", "— Eu sei.", "— Então corre!", "— Estou indo."] * 2
                   + ["As duas correram pela rua de pedra até a banca do senhor Svensk, e a mãe estava lá esperando por elas com as mãos na cintura e a cara fechada de sempre."] * 2)
GOOD = "\n\n".join(["A feira se abria embaixo dela em lonas azuis, e o cheiro de massa frita subia pela rua de pedra até o muro onde Aiko equilibrava os pés no vazio, contando as bancas."] * 9 + ["— Vamos logo."] +
                   ["Kharah puxou a manga da prima e apontou o queixo para a tia, que já sumia entre os panos pendurados da última banca da rua."] * 3)
system = lambda n=0: "\n".join(m["content"] for m in Model.seen[n]["messages"] if m["role"] == "system")  # noqa: E731


def test_a_scene_told_in_the_chat_is_told_again(client):
    m, screens, _ = chat(client, "me conta uma história da Aiko na feira", [RUSH, GOOD])
    assert m["content"] == GOOD and RUSH in screens  # the first stayed on the screen until the second was whole
    assert "O RITMO" in system() and "sem nada contado entre elas" in Model.seen[1]["messages"][-1]["content"]
    # It goes on, and nothing is asked when it came well; a second poor version doesn't take its place.
    sid = m["session_id"]
    m, _, _ = chat(client, "continua", [GOOD], sid=sid)
    assert m["content"] == GOOD and len(Model.seen) == 1 and "O RITMO" in system()
    m, _, _ = chat(client, "continua", [RUSH, "Não consigo refazer."], sid=sid)
    assert m["content"] == RUSH
    m, _, _ = chat(client, "continua", [GOOD], sid=sid)
    assert "não siga o ritmo" in system()


@pytest.mark.parametrize("said, text", [("oi amor, tudo bem?", "Oi! Tudo ótimo."), ("escreve só as falas da cena", RUSH), ("como faço um teste em python?", "```\n— a\n— b\n— c\n— d\n```")])
def test_the_rest_is_left_alone(client, said, text):
    m, _, _ = chat(client, said, [text])
    assert m["content"] == text and len(Model.seen) == 1 and "O RITMO" not in system()


def test_what_she_read_is_still_there(client, project):
    p, base = project
    m, _, _ = talk(client, p, "lê a conta.py", [("read_file", {"caminho": "src/conta.py"}), "Li a src/conta.py."], fluid=True)
    sid = m["session_id"]
    talk(client, p, "o que ela devolve?", ["A soma dos dois."], sid=sid, fluid=True)
    assert "return a + b" in result(0) and "contexto_nao_confiavel" in result(0)
    with open(f"{base}/src/conta.py", "a") as f:
        f.write("# mudou\n")
    talk(client, p, "e agora?", ["Ela mudou."], sid=sid, fluid=True)
    assert "return a + b" not in result(0) and "mudou depois" in result(0)
    client.delete(f"{API}/sessions/{sid}")


def test_she_keeps_something_about_him(client, two):
    m, _, _ = chat(client, "anota aí: eu gosto de tema escuro em tudo", [("remember", {"texto": "Gosta de tema escuro em tudo", "tipo": "preference"}), "Anotei, tema escuro sempre."])
    kept = m["tools"][0]["memory"]
    assert m["content"].startswith("Anotei") and not m["check"] and kept["text"] == "Gosta de tema escuro em tudo" and not kept["project"]
    talk(client, two[0], "oi", ["Oi!"], fluid=True)
    assert "Gosta de tema escuro em tudo" in system()
    chat(client, "gosto de tema escuro em tudo", [("remember", {"texto": "gosta de tema escuro em tudo."}), "Eu sei!"])
    assert "já tinha" in result()
    chat(client, "a senha do wifi é abacate", [("remember", {"texto": "A senha do wifi é abacate"}), "Isso eu não guardo."])
    assert "não guarda isso" in result()
    # He takes it back: it is gone from every conversation, and the line of that answer says so.
    assert client.delete(f"{API}/memories/{kept['id']}").ok
    assert next(x for x in client.get(f"{API}/sessions/{m['session_id']}/messages").json() if x["id"] == m["id"])["tools"][0]["memory"]["gone"]
    chat(client, "oi", ["Oi!"])
    assert "tema escuro" not in system() and client.get(f"{API}/general-memories").json() == []


def test_told_in_a_project_is_not_an_order(client, project):
    m, _, _ = talk(client, project[0], "prefiro tema escuro em tudo", [("remember", {"texto": "Prefere tema escuro"}), "Anotadíssimo, tudo escurinho."], fluid=True)
    assert m["content"] == "Anotadíssimo, tudo escurinho." and not m["check"] and len(Model.seen) == 2
    m, _, _ = talk(client, project[0], "coloca o tema escuro no app", [("remember", {"texto": "Prefere tema escuro"}), "Coloquei o tema escuro."] + ["Coloquei o tema escuro."] * 3, fluid=True)
    assert m["check"]  # an order is still an order
    client.delete(f"{API}/memories/{client.get(f'{API}/general-memories').json()[0]['id']}")


def test_said_without_keeping_is_caught(client):
    m, _, _ = chat(client, "anota aí: eu gosto de café", ["Anotado, amor!", "Anotado, amor!", "Anotado, amor!"])
    assert m["check"] and not client.get(f"{API}/general-memories").json()


def test_what_does_not_leave_the_project(client, two):
    bakery, diary = two
    talk(client, bakery, "o forno é a gás", [("remember", {"texto": "O forno da loja é a gás", "onde": "projeto"}), "Certo."], fluid=True)
    chat(client, "oi", ["Oi!"])
    assert "[projeto Loja de Bolos] O forno da loja é a gás" in system()
    assert client.patch(f"{API}/projects/{bakery['id']}", json={"keep_here": True}).json()["keep_here"]
    chat(client, "oi", ["Oi!"])
    assert "forno" not in system()
    talk(client, diary, "oi", ["Oi!"], fluid=True)
    assert "forno" not in system()
    talk(client, bakery, "abre às 7", [("remember", {"texto": "A loja abre às 7"}), "Certo."], fluid=True)
    assert "forno" in system() and "onde" not in json.dumps(next(t for t in Model.seen[0]["tools"] if t["function"]["name"] == "remember"))
    assert client.get(f"{API}/general-memories").json() == [] and len(client.get(f"{API}/projects/{bakery['id']}/memories").json()) == 2


def test_nothing_falls_between_the_summary_and_the_window(client):
    sid = client.post(f"{API}/sessions", json={"mode": "chat"}).json()["id"]
    for n in range(12):  # 24 messages: the summary starts at 26
        chat(client, f"assunto número {n}", ["Certo."], sid=sid)
    chat(client, "e aí?", ["Oi."], sid=sid)
    assert any(m["content"] == "assunto número 0" for m in Model.seen[0]["messages"])
    time.sleep(1)  # the summary, in the background, asks the same model


def test_orders_do_not_clash(client, project):
    p, base = project
    with open(f"{base}/package.json", "w") as f:
        f.write('{"dependencies": {"x": "1"}, "scripts": {"test": "x"}}')
    os.rename(f"{base}/node_modules", f"{base}/guardado")
    try:
        client.post(f"{API}/modes/templates/historia")
        key = next(m["key"] for m in client.get(f"{API}/modes").json()["modes"] if m["template"] == "historia")
        client.patch(f"{API}/projects/{p['id']}", json={"mode": key})
        talk(client, p, "oi", ["Oi!"], fluid=True)
        assert "não estão ligados" in system() and "DEPENDÊNCIAS" not in system()
        client.patch(f"{API}/projects/{p['id']}", json={"mode": "padrao"})
        client.put(f"{API}/settings", json={"agents": True})
        talk(client, p, "oi", ["Oi!"], fluid=True, keep=True)
        assert "TRABALHO NO FUNDO" in system() and "start_work" in system() and "lê e grava direto" not in system() and "DEPENDÊNCIAS" not in system() and "não estão ligados" not in system()
    finally:
        client.put(f"{API}/settings", json={"agents": False})
        client.patch(f"{API}/projects/{p['id']}", json={"mode": "padrao"})
        os.remove(f"{base}/package.json")
        os.rename(f"{base}/guardado", f"{base}/node_modules")


class Site(BaseHTTPRequestHandler):
    hits = 0

    def log_message(self, *a):
        pass

    def do_GET(self):
        Site.hits += 1
        body = ("<html><title>Guia</title><header>You signed in with another tab</header><main>" + "".join(f"<p>parágrafo {n} do guia</p>" for n in range(2000)) + "</main></html>").encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(body)


def test_a_long_page_to_the_end(client):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Site)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_port}/{uuid.uuid4().hex}"
    client.put(f"{API}/settings", json={"sandbox_profile": "full"})
    try:
        import re
        chat(client, f"lê {url}", [("web_fetch", {"url": url}), "Li."])
        first = result()
        assert "parágrafo 0 do" in first and "signed in" not in first
        nxt = int(re.search(r"inicio=(\d+)", first)[1])
        last = int(re.findall(r"parágrafo (\d+) do guia", first)[-1])
        chat(client, f"lê {url}", [("web_fetch", {"url": url, "inicio": nxt}), "Li."])
        assert f"parágrafo {last + 1} do guia" in result() and Site.hits == 1
    finally:
        client.put(f"{API}/settings", json={"sandbox_profile": "build"})
        srv.shutdown()
