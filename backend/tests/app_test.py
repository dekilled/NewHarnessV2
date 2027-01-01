"""Phase 4 end to end: she opens the app, reads what broke on the screen, fixes it and only then delivers.
The page is played by the test itself: it does what AppEye.tsx and the script of preview_tap.py do in a browser."""
import asyncio
import json
import os
import sys
import threading
import time
import uuid

import pytest
import requests

sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from reading_test import API, ROOT, Model, client, result  # noqa: F401  (client is the fixture)
from shell_test import disk, work

WEB = requests.Session()
WEB.trust_env = False
SERVER = """const http=require('http');
http.createServer((q,r)=>{ if(q.url==='/api'){r.writeHead(500);return r.end('x')} r.setHeader('Content-Type','text/html'); r.write('<html><head></head><body>'); r.end('oi '+process.env.PORT+'</body></html>') }).listen(process.env.PORT,'127.0.0.1',()=>console.log('no ar'));
"""
FILES = {"index.html": "<!doctype html><html><head><title>Loja</title><link rel=\"stylesheet\" href=\"s.css\"></head><body><header>Loja</header></body></html>\n", "s.css": "body{color:red}\n"}


@pytest.fixture()
def site(client):
    made = []

    def make(files):
        folder = f"app-{uuid.uuid4().hex[:6]}"
        p = client.post(f"{API}/projects", json={"name": f"Site {folder[-4:]}", "folder": folder}).json()
        for k, v in files.items():
            path = os.path.join(ROOT, folder, k)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w") as f:
                f.write(v)
        made.append(p)
        return p
    yield make
    for p in made:
        client.delete(f"{API}/projects/{p['id']}")


def eye(*openings):
    """The screen: for each opening, the notes its page sends (none: nobody opens it)."""
    left, pages = list(openings), []

    def on(ev, sid):
        if ev["type"] == "app_open" and left:
            notes, base = left.pop(0), f"http://127.0.0.1:{ev['app']['view_port']}"

            def open_it():
                pages.append(WEB.get(f"{base}/{ev['path']}").text)
                for n in notes:
                    WEB.post(f"{base}/__lumna/recado", data=json.dumps(n))
                WEB.post(f"{base}/__lumna/foto", data="")
            threading.Thread(target=open_it).start()
    on.pages = pages
    return on


OPEN = {"kind": "open", "title": "Loja", "text": "Loja", "things": 2, "width": 390, "wide": 390}
BROKE = {"kind": "error", "text": "ReferenceError: preco is not defined", "where": "/a.js:3:1"}
color = lambda a, b: ("edit_file", {"caminho": "s.css", "trecho": a, "novo": b})  # noqa: E731
DONE = "Troquei a cor para azul, e o app abriu sem erro."


def test_a_visual_change_is_seen_before_it_is_delivered(client, site):
    """The plan's own acceptance: she edits, opens, the page breaks, she reads it, fixes it, checks again and delivers."""
    p, on = site(FILES), eye([BROKE, OPEN], [OPEN])
    m, asked, evs, sid = work(client, p, "deixa a cor do site azul", [color("red", "blue"), "Troquei a cor para azul.", ("run_app", {}), color("blue", "navy"), DONE, ("app_health", {}), DONE], on=on)
    assert not asked and m["content"] == DONE and not m["check"]  # plain pages: nothing to ask
    assert "ninguém abriu para ver" in Model.seen[2]["messages"][-1]["content"] and "preco is not defined" in result(3) and "/a.js:3:1" in result(3)
    assert "da última vez deu erro" in Model.seen[5]["messages"][-1]["content"]  # fixed, but not seen again
    assert "/__lumna/olho.js" in on.pages[0] and on.pages[0].index("olho.js") < on.pages[0].index("<title>")
    shown = "".join(e.get("content", "") for e in evs if e["type"] == "delta")
    assert "Troquei a cor para azul.\n" not in shown and shown.count("azul") == 1  # the early "pronto" never reached him
    assert m["app"]["project_id"] == p["id"] and client.get(f"{API}/projects/{p['id']}/processes").json()[0]["status"] == "running"
    claims = {c["kind"]: c for c in m["proofs"]["claims"]}
    assert claims["write"]["files"] == ["s.css"] and claims["app"]["tools"] == [m["tools"][-1]["id"]] and m["proofs"]["caught"]
    # It breaks in his hands later: in the next message she already knows.
    port = client.get(f"{API}/projects/{p['id']}/processes").json()[0]["view_port"]
    WEB.post(f"http://127.0.0.1:{port}/__lumna/recado", data=json.dumps({**BROKE, "text": "TypeError: carrinho is null"}))
    work(client, p, "deu ruim aqui quando cliquei", ["Vou olhar o carrinho. O que você clicou?"], sid=sid)
    assert "carrinho is null" in Model.seen[0]["messages"][0]["content"]
    assert client.get(f"{API}/projects/{p['id']}/processes").json()[0]["page_errors"][-1].endswith("carrinho is null")


def test_an_error_after_the_check_comes_back(client, site):
    p, on = site(FILES), eye([OPEN], [OPEN])

    def late(ev, sid):
        on(ev, sid)
        if ev["type"] == "tool_end" and ev["tool"]["name"] == "run_app":
            port = client.get(f"{API}/projects/{p['id']}/processes").json()[0]["view_port"]
            WEB.post(f"http://127.0.0.1:{port}/__lumna/recado", data=json.dumps(BROKE))
            time.sleep(0.3)
    m, _, _, _ = work(client, p, "deixa a cor do site azul", [color("red", "blue"), ("run_app", {}), ("read_file", {"caminho": "s.css"}), DONE, color("blue", "navy"), ("app_health", {}), DONE], on=late)
    assert any("Depois que você conferiu" in str(b["messages"][-1]["content"]) for b in Model.seen) and m["content"] == DONE


def test_opening_is_not_invented(client, site):
    p = site(FILES)
    lie = "O site está rodando aqui, abriu certinho."
    m, _, _, _ = work(client, p, "sobe o site pra eu ver", [lie, lie, lie])
    assert "rodando" not in m["content"] and m["check"] and m["app"] is None and "run_app" in Model.seen[1]["messages"][-1]["content"]
    # An app that opened does not prove the tests.
    m, _, _, _ = work(client, p, "sobe o site pra eu ver", [("run_app", {}), "O site está rodando. Os testes passaram."] + ["Os testes passaram."] * 2, on=eye([OPEN]))
    assert "testes passaram" not in m["content"]


def test_nobody_to_open_it_is_said(client, site):
    p = site({**FILES, "index.html": FILES["index.html"].replace("</body>", '<script src="falta.js"></script></body>')})
    m, _, _, _ = work(client, p, "sobe o site pra eu ver", [("run_app", {}), "O site subiu, mas o falta.js não existe: não carrega direito."], on=eye())
    assert "nenhuma tela o abriu" in result() and "falta.js respondeu 404" in result() and m["app"] is None
    assert m["tools"][0]["run"]["app"]["seen"] is False


def test_blank_page_and_server_error(client, site):
    p = site(FILES)
    work(client, p, "sobe o site pra eu ver", [("run_app", {}), "Abriu em branco, não deu certo."], on=eye([{**OPEN, "text": "", "things": 0, "wide": 600}]))
    assert "EM BRANCO" in result() and "mais larga que a tela" in result() and Model.seen[1]


def test_a_dev_server_asks_once(client, site):
    pack = lambda run: json.dumps({"scripts": {"dev": run}})  # noqa: E731
    p = site({"package.json": pack("node server.js"), "server.js": SERVER, "quebra.js": "console.error('Error: porta ruim');process.exit(3)\n"})
    m, asked, _, _ = work(client, p, "sobe o app", [("run_app", {}), "O app está rodando."], on=eye([OPEN]))
    assert len(asked) == 1 and asked[0]["shown"] == "npm run dev" and "primeira vez" in asked[0]["reason"] and m["content"] == "O app está rodando."
    first = m["app"]["id"]
    # A plain node server doesn't pick changes up: run_app starts it again, without asking.
    m, asked, _, _ = work(client, p, "sobe o app", [("run_app", {}), "O app está rodando.", ], on=eye([OPEN]))
    assert not asked and m["app"]["id"] != first
    px = client.get(f"{API}/projects/{p['id']}/processes").json()
    assert [x["status"] for x in px] == ["running", "stopped"]
    assert WEB.get(f"http://127.0.0.1:{px[0]['view_port']}/api").status_code == 500  # passes as it is, and is noted
    m, _, _, _ = work(client, p, "para o app", [("app_logs", {}), ("stop_app", {}), "Parei o app."])
    assert "/api respondeu 500" in result(1) and "no ar" in result(1) and client.get(f"{API}/projects/{p['id']}/processes").json()[0]["status"] == "stopped"
    with open(os.path.join(ROOT, p["folder"], "package.json"), "w") as f:
        f.write(pack("node quebra.js"))
    m, asked, _, _ = work(client, p, "sobe o app", [("run_app", {}), "Não subiu: erro de porta ruim."])
    assert "mudou" in asked[0]["reason"] and "porta ruim" in result() and "código 3" in result() and m["app"] is None and m["tools"][0]["run"]["ok"] is False


def test_only_an_app(client, site):
    p = site({"package.json": json.dumps({"scripts": {"dev": "vite", "test": "node t.js"}, "devDependencies": {"vite": "1"}}), "t.js": ""})
    for args, why in (({}, "faltam as dependências"), ({"comando": "npm test"}, "run_command"), ({"comando": "rm -rf ."}, "run_command"), ({"comando": "node ../x.js"}, "fora da pasta")):
        m, asked, _, _ = work(client, p, "sobe o app", [("run_app", args), "Não consegui subir."])
        assert why.lower() in result().lower() and not asked, args
    client.put(f"{API}/settings", json={"sandbox_profile": "safe"})
    work(client, p, "sobe o app", ["Não posso rodar neste perfil."])
    assert not {"run_app", "stop_app"} & {t["function"]["name"] for t in Model.seen[0]["tools"]}
    client.put(f"{API}/settings", json={"sandbox_profile": "build"})


def test_stop_while_it_starts(client, site):
    p = site({"package.json": json.dumps({"scripts": {"dev": "node lento.js"}}), "lento.js": "console.log('subindo');setInterval(()=>{},1000)\n"})
    work(client, p, "sobe o app", [("run_app", {}), "x"], keep=True, on=lambda ev, sid: ev["type"] == "tool_progress" and "subindo" in ev["line"] and client.post(f"{API}/sessions/{sid}/stop"))
    time.sleep(0.5)
    assert client.get(f"{API}/projects/{p['id']}/processes").json()[0]["status"] == "stopped"


def test_from_the_chat_too(client, site):
    p = site(FILES)
    m, _, _, _ = work(client, None, f"no {p['name']}, deixa a cor azul", [("edit_file", {"projeto": p["name"], **color("red", "blue")[1]}), ("run_app", {"projeto": p["name"]}), DONE], on=eye([OPEN]))
    assert m["content"] == DONE and m["app"]["project_id"] == p["id"] and disk(p, "s.css") == "body{color:blue}\n"


def test_the_job_has_a_price_limit(client, site):
    p = site(FILES)
    client.put(f"{API}/settings", json={"tools": {"max_cost": 0.0001}})
    try:
        m, _, _, _ = work(client, p, "o que tem no s.css?", [("read_file", {"caminho": "s.css"}), "Parei no limite. Li o s.css."])
        assert "limite de gasto" in Model.seen[1]["messages"][-1]["content"] and not Model.seen[1].get("tools") and m["proofs"]["spent"]["usd"] > 0
    finally:
        client.put(f"{API}/settings", json={"tools": {"max_cost": 2}})


def test_the_door():
    """The proxy itself: a page in pieces gets the script, a websocket goes through, a picture is untouched."""
    import preview_tap

    class App:
        notes, port = [], 0

        def tell(self, n):
            self.notes.append(n)
        failed = lambda self, x: self.notes.append(x)  # noqa: E731

    async def server(r, w):
        head = (await r.readuntil(b"\r\n\r\n")).decode()
        if "Upgrade" in head:
            w.write(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n")
            w.write(b"eco:" + await r.read(100))
            await w.drain()
        elif "/img" in head:
            w.write(b"HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 4\r\n\r\n\x00\xff\x01\x02")
        else:
            assert "identity" in head and head.startswith("POST /envia") == ("corpo" in (await r.read(5) if "POST" in head else b"").decode())
            w.write("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nTransfer-Encoding: chunked\r\n\r\n".encode())
            for piece in ("<html><header>", "é", "</header></html>"):
                w.write(f"{len(piece.encode()):x}\r\n".encode() + piece.encode() + b"\r\n")
            w.write(b"0\r\n\r\n")
        await w.drain()
        w.close()

    async def ask(port, raw):
        r, w = await asyncio.open_connection("127.0.0.1", port)
        w.write(raw)
        await w.drain()
        return await asyncio.wait_for(r.read(-1), 5)

    async def go():
        app, s = App(), await asyncio.start_server(server, "127.0.0.1", 0)
        app.port = s.sockets[0].getsockname()[1]
        door = await preview_tap.serve(app, 0)
        at = door.sockets[0].getsockname()[1]
        page = (await ask(at, b"GET /x HTTP/1.1\r\nHost: a\r\n\r\n")).decode()
        assert page.endswith('<html><script src="/__lumna/olho.js"></script><header>é</header></html>')
        assert (await ask(at, b"GET /img HTTP/1.1\r\nHost: a\r\n\r\n")).endswith(b"\x00\xff\x01\x02")
        assert "olho.js" not in (await ask(at, b"POST /envia HTTP/1.1\r\nHost: a\r\nContent-Length: 5\r\n\r\ncorpo")).decode()
        r, w = await asyncio.open_connection("127.0.0.1", at)
        w.write(b"GET /ws HTTP/1.1\r\nHost: a\r\nUpgrade: websocket\r\n\r\n")
        await r.readuntil(b"\r\n\r\n")
        w.write(b"oi")
        assert await asyncio.wait_for(r.read(100), 5) == b"eco:oi"
        await ask(at, b"POST /__lumna/recado HTTP/1.1\r\nContent-Length: 9\r\n\r\nnao e nad")
        assert not app.notes
        s.close(), door.close()
    asyncio.run(go())


def test_the_screens_inside_an_android_project(client, site):
    """An app whose screens are HTML packed in the Android project, with no index.html at the top: it opens here all the same."""
    at = "android/app/src/main/assets"
    page = FILES["index.html"].replace("s.css\"></head>", "s.css\"><script>window.Android.salvar('x')</script></head>")
    p, on = site({f"{at}/index.html": page, f"{at}/s.css": FILES["s.css"], "android/build.gradle": "// gradle\n", "README.md": "# Receitas\n"}), eye([OPEN])
    m, asked, evs, sid = work(client, p, "abre o app pra eu ver", [("run_app", {}), "O app abriu sem erro."], on=on)
    assert not asked and m["content"] == "O app abriu sem erro." and "<header>Loja</header>" in on.pages[0] and m["app"]


RAW = ["nenhum ícone, desenho ou imagem", "tudo chapado: nenhuma sombra, degradê ou camada", "2 botões de largura inteira empilhados"]
page = lambda name: ("write_file", {"caminho": name, "conteudo": "<!doctype html><title>Receitas</title><h1>Receitas</h1>\n"})  # noqa: E731


def test_a_crude_screen_goes_back_once(client, site):
    p, on = site(FILES), eye([{**OPEN, "raw": RAW}], [{**OPEN, "raw": RAW}])
    done = "Criei a tela de receitas e ela abriu sem erro."
    m, _, _, _ = work(client, p, "cria uma tela de receitas", [page("receitas.html"), ("run_app", {}), done, color("red", "navy"), ("app_health", {}), done], on=on)
    sent = [str(b["messages"][-1]["content"]) for b in Model.seen]
    assert sum("saiu crua" in x for x in sent) == 1 and "largura inteira" in result(2) and m["content"] == done


def test_a_small_change_does_not_ask_for_a_new_look(client, site):
    p, on = site(FILES), eye([{**OPEN, "raw": RAW}])
    done = "Troquei a cor para azul, e o app abriu sem erro."
    m, _, _, _ = work(client, p, "deixa a cor do site azul", [color("red", "blue"), ("run_app", {}), done], on=on)
    assert not any("saiu crua" in str(b["messages"][-1]["content"]) for b in Model.seen) and m["content"] == done


def test_the_picture_and_the_taps_are_only_for_her():
    import processes as pm
    ap = pm.AppProcess("p", "f", "c", 1, "full")
    assert "hers=false" in ap.for_her()  # he opened it
    ap.looking = ['Nova "receita"']
    assert ap.for_her() == 'var hers=true,taps=["Nova \\"receita\\""];' and "hers=false" in ap.for_her()
    ap.pictured("data:image/jpeg;base64,AAAA")
    assert ap.photo
    ap.pictured("https://fora.example/x.jpg")
    assert ap.photo == ""


@pytest.mark.parametrize("hours, up", [(3 / 3600, False), (0, True)])
def test_app_time(client, site, hours, up):
    """An app left running stops after the time he set, and says why; "until I stop it" leaves it up."""
    p = site({"index.html": "<h1>Oi</h1>"})
    before = client.get(f"{API}/settings").json()["tools"]
    assert client.put(f"{API}/settings", json={"tools": {**before, "app_hours": hours}}).ok
    try:
        ap = client.post(f"{API}/projects/{p['id']}/processes", json={"command": "python3 -m http.server {PORT}"}).json()
        assert ap["status"] == "running"
        time.sleep(1.5)
        now = lambda: next(x for x in client.get(f"{API}/projects/{p['id']}/processes").json() if x["id"] == ap["id"])  # noqa: E731
        assert now()["status"] == "running"  # not before its time
        time.sleep(3.5)
        assert (now()["status"] == "running") is up
        assert ("o tempo que você definiu" in client.get(f"{API}/processes/{ap['id']}/logs").text) is not up
        if up:
            client.post(f"{API}/processes/{ap['id']}/stop")
    finally:
        client.put(f"{API}/settings", json={"tools": before})
