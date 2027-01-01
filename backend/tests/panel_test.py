"""The new layout's data: the conversation that becomes a project, the screens he opens and keeps, what the photo's panel shows."""
import os
import re
import uuid

import requests

from app_test import FILES, OPEN, eye, site  # noqa: F401
from desk_test import chat, disk, two  # noqa: F401
from reading_test import API, ROOT, Model, client  # noqa: F401
from shell_test import work

PAGE = "<!doctype html><html><head><title>Receitas da Mãe</title><meta name='description' content='Quatro receitas'><link rel=stylesheet href='estilo.css'></head><body><img src='img/bolo.svg'><script src='app.js' defer></script></body></html>"
panel = lambda s, what, **p: s.get(f"{API}/panel/{what}", params=p).json()  # noqa: E731


def made(client, *more):
    name = f"Receitas {uuid.uuid4().hex[:5]}"
    steps = ["Boa! Vou criar o projeto. ", ("create_project", {"nome": name}), ("write_file", {"caminho": "index.html", "conteudo": PAGE}), ("write_file", {"caminho": "estilo.css", "conteudo": "body{background:url(img/bolo.svg)}"}),
             ("write_file", {"caminho": "app.js", "conteudo": "localStorage.setItem('x','</script>')"}), ("write_file", {"caminho": "img/bolo.svg", "conteudo": "<svg xmlns='http://www.w3.org/2000/svg'/>"}), *more, "Pronto, criei o app com a página index.html."]
    m, _, evs, sid = work(client, None, "cria um app de receitas", [s for s in steps if not isinstance(s, str) or s.startswith("Pronto")])
    p = next(x for x in client.get(f"{API}/projects").json() if x["name"] == name)
    return m, evs, sid, p


def test_the_conversation_goes_to_live_in_the_project(client):
    m, evs, sid, p = made(client)
    moved = next(e for e in evs if e["type"] == "moved")
    assert moved["project_id"] == p["id"] and m["moved"]["name"] == p["name"]
    assert sid in [x["id"] for x in client.get(f"{API}/sessions", params={"project_id": p["id"]}).json()]
    assert sid not in [x["id"] for x in client.get(f"{API}/sessions").json()]
    assert panel(client, "home")["projects"][p["id"]]["count"] == 1 and panel(client, "home")["last"]["id"] == sid
    # …and it goes on there, as the project's own conversation.
    m2, _, _, _ = work(client, p, "troca o título", [("read_file", {"caminho": "index.html"}), ("edit_file", {"caminho": "index.html", "trecho": "Receitas da Mãe", "novo": "Receitas da Vó"}), "Troquei o título no index.html."], sid=sid)
    assert "Receitas da Vó" in disk(p, "index.html") and not m2.get("moved") and m2["artifacts"][0]["title"] == "Receitas da Vó"


def test_working_on_an_old_project_stays_in_the_chat(client, two):
    m, _, _ = chat(client, "na loja de bolos, cria o novo.txt", [("write_file", {"projeto": "Loja de Bolos", "caminho": "novo.txt", "conteudo": "a\n"}), "Criei o novo.txt."])
    sid = m["session_id"]
    assert not m["moved"] and not m["artifacts"] and sid in [x["id"] for x in client.get(f"{API}/sessions").json()]
    assert client.patch(f"{API}/sessions/{sid}", json={"project_id": "0" * 24}).status_code == 404
    assert client.patch(f"{API}/sessions/{sid}", json={"project_id": two[0]["id"]}).json()["project_id"] == two[0]["id"]


def test_a_page_opens_and_leaves_as_one_file(client):
    m, _, _, p = made(client)
    (a,) = m["artifacts"]
    assert (a["path"], a["title"], a["about"], a["kind"]) == ("index.html", "Receitas da Mãe", "Quatro receitas", "page")
    web = requests.Session()
    web.trust_env = False
    token = client.get(f"{API}/projects/{p['id']}/preview-token").json()["token"]
    r = web.get(f"{API}/pv/{token}/index.html")
    assert r.text.startswith("<!doctype html>") and "defineProperty" in r.text and "sandbox" in r.headers["content-security-policy"] and "allow-same-origin" not in r.headers["content-security-policy"]
    t = client.get(f"{API}/projects/{p['id']}/artifact-token", params={"path": "index.html"}).json()
    one = web.get(API[:-4] + t["url"])
    assert t["name"] == "receitas-da-mae.html" and t["name"] in one.headers["content-disposition"]
    assert "href='estilo.css'" not in one.text and "app.js" not in one.text and one.text.count("data:image/svg+xml;base64,") == 2
    assert one.text.index("</style>") < one.text.index("<body>") < one.text.index("localStorage.setItem") and "'<\\/script>'" in one.text
    # A page that reads its data from another file can't go alone: the folder goes, zipped.
    with open(os.path.join(ROOT, p["folder"], "app.js"), "w") as f:
        f.write("fetch('dados.json')")
    t = client.get(f"{API}/projects/{p['id']}/artifact-token", params={"path": "index.html"}).json()
    assert t["name"].endswith(".zip") and web.get(API[:-4] + t["url"]).content[:2] == b"PK"
    assert client.get(f"{API}/projects/{p['id']}/artifact-token", params={"path": "../x.html"}).status_code in (400, 403, 404)


def test_what_needs_a_server_is_not_a_screen(client):
    import artifacts
    folder = f"srv-{uuid.uuid4().hex[:6]}"
    p = client.post(f"{API}/projects", json={"name": folder, "folder": folder}).json()
    for path, text in (("a.html", "<html>{% block x %}</html>"), ("b.html", "<html><script type='module' src='/src/main.tsx'></script></html>")):
        m, _, _, _ = work(client, p, f"cria o {path}", [("write_file", {"caminho": path, "conteudo": text}), f"Criei o {path}."])
        assert not m["artifacts"]
    assert artifacts.NEEDS_SERVER.search("{% x") and not artifacts.NEEDS_SERVER.search("<script src='app.js'>")


def test_a_screen_in_the_chat(client):
    m, evs, _, sid = work(client, None, "me mostra um protótipo de tela de login", [("show_screen", {"titulo": "Tela de login", "descricao": "Entrar com e-mail", "html": "<!doctype html><html><body><button>Entrar</button></body></html>"}), "Fiz a tela de login. Toque em Abrir para usar."])
    (a,) = m["artifacts"]
    assert a["title"] == "Tela de login" and m["content"].startswith("Fiz") and not m["check"] and not m["moved"]
    token = client.get(f"{API}/attachments/{a['attachment_id']}/preview-token").json()["token"]
    web = requests.Session()
    web.trust_env = False
    r = web.get(f"{API}/pv/{token}/")
    assert "Entrar" in r.text and r.headers["content-type"].startswith("text/html") and "sandbox" in r.headers["content-security-policy"]
    assert client.get(f"{API}/projects/att:{a['attachment_id']}").status_code >= 400
    assert web.get(API[:-4] + client.get(f"{API}/attachments/{a['attachment_id']}/download-token").json()["url"]).headers["content-disposition"].count("tela-de-login.html") == 1
    assert [x["title"] for x in panel(client, "artifacts", session_id=sid)] == ["Tela de login"]
    # Saying she drew one without drawing is still caught.
    m, _, _, _ = work(client, None, "cria o arquivo da tela de login", ["Criei a tela de login e salvei no arquivo.", "Ainda não criei a tela."])
    assert not m["artifacts"] and "salvei" not in m["content"]


def test_activity_and_approvals(client, site):  # noqa: F811
    p = site(FILES)
    seen = {}

    def decide(ev):
        seen.update(pulse=panel(client, "pulse"), now=panel(client, "approvals", project_id=p["id"]))
        return True
    m, asked, _, sid = work(client, p, "apaga o s.css e cria o a.txt", [("read_file", {"caminho": "s.css"}), ("delete_file", {"caminho": "s.css"}), ("write_file", {"caminho": "a.txt", "conteudo": "a\n"}), "Apaguei o s.css e criei o a.txt."], decide=decide, keep=True)
    assert [w["session_id"] for w in seen["pulse"]["waiting"]] == [sid] == [w["session_id"] for w in seen["pulse"]["working"]]
    (w,) = seen["now"]["waiting"]
    assert w["tool"]["name"] == "delete_file" and w["tool"]["confirm"]["label"] and w["project"] == p["name"]
    after = panel(client, "approvals", project_id=p["id"])
    assert not after["waiting"] and [(d["tool"]["name"], d["allowed"]) for d in after["done"]] == [("delete_file", True)] and not panel(client, "pulse")["waiting"]
    acts = panel(client, "activity", project_id=p["id"])
    assert [a["title"] for a in acts] == ["Gravou a.txt", "Apagou s.css", "Leu s.css"] and acts[0]["message_id"] == m["id"] and {a["state"] for a in acts} == {"ok"}
    assert not panel(client, "activity", project_id=p["id"], session_id="x") and panel(client, "activity", session_id=sid)[0]["project"] == p["name"]


def test_what_was_held_back_shows(client, site):  # noqa: F811
    p = site(FILES)
    work(client, p, "deixa o site azul", ["Troquei a cor no s.css.", "Ainda não troquei a cor. Quer que eu troque agora?"])
    held = [a for a in panel(client, "activity", project_id=p["id"]) if a["state"] == "held"]
    assert held and held[0]["title"] == "Uma frase segurada" and re.search(r"refazer", held[0]["detail"])


def test_the_reminder_switch(client):
    import datetime as dt
    import reminders
    r = client.get(f"{API}/reminders").json()
    when = (dt.datetime.now() + dt.timedelta(days=1)).strftime("%Y-%m-%dT%H:%M")
    work(client, None, "me lembra amanhã de pagar a luz", [("create_reminder", {"text": "Pagar a luz", "when": when}), "Marcado."])
    i = next((x for x in client.get(f"{API}/reminders").json()["items"] if x["text"] == "Pagar a luz"), None)
    if not i:  # reminders are off in this profile's tools
        return
    url = f"{API}/reminders/{i['id']}"
    state = lambda: next(x["status"] for x in client.get(f"{API}/reminders").json()["items"] if x["id"] == i["id"])  # noqa: E731
    assert client.put(url, json={"on": False}).status_code == 200 and state() == "cancelled"
    assert client.put(url, json={"on": True}).status_code == 200 and state() == "pending"
    assert reminders and isinstance(r["items"], list)


def test_the_conversation_name_ends_in_a_whole_word():
    from routes_chat import _title
    assert _title("  oi,\n tudo   bem? ") == "oi, tudo bem?"
    t = _title("quero um aplicativo para guardar as receitas da minha mãe com foto e modo de preparo")
    assert t.endswith("…") and len(t) <= 60 and t[:-1] == "quero um aplicativo para guardar as receitas da minha mãe"
    assert len(_title("a" * 90)) == 60


def test_what_she_remembers_names_the_project(client, site):  # noqa: F811
    p = site(FILES)
    r = client.post(f"{API}/projects/{p['id']}/memories", json={"content": "Gosta de azul", "kind": "preference"})
    assert r.status_code in (200, 201), r.text
    (m,) = panel(client, "memories", project_id=p["id"])
    assert m["content"] == "Gosta de azul" and m["project"] == p["name"]
    assert m["id"] in [x["id"] for x in panel(client, "memories")]
