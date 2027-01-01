"""The Chat outside projects (desk.py): same tools, any project read, changes only inside a project's folder."""
import json
import os
import uuid

import pytest

from reading_test import API, ROOT, Model, client, result, talk  # noqa: F401  (client is the fixture)


def disk(p, path):
    try:
        with open(os.path.join(ROOT, p["folder"], path)) as f:
            return f.read()
    except FileNotFoundError:
        return None


@pytest.fixture()
def two(client):
    out = []
    for name, text in (("Loja de Bolos", "preço = 10\n"), ("Diário da Aiko", "capítulo um\n")):
        p = client.post(f"{API}/projects", json={"name": name, "folder": f"p-{uuid.uuid4().hex[:6]}"}).json()
        os.makedirs(os.path.join(ROOT, p["folder"]), exist_ok=True)
        with open(os.path.join(ROOT, p["folder"], "base.txt"), "w") as f:
            f.write(text)
        out.append(p)
    yield out
    for p in out:
        client.delete(f"{API}/projects/{p['id']}")


def chat(s, text, steps, **kw):
    return talk(s, None, text, steps, fluid=True, **kw)


def read(p, path="base.txt"):
    return ("read_file", {"projeto": p, "caminho": path})


def edit(p, a, b, path="base.txt"):
    return ("edit_file", {"projeto": p, "caminho": path, "trecho": a, "novo": b})


def write(path, text, **kw):
    return ("write_file", {"caminho": path, "conteudo": text, **kw})


def test_the_chat_is_not_barred(client, two):
    m, _, _ = chat(client, "na loja de bolos, muda o preço pra 12", [read("Loja de Bolos"), edit("Loja de Bolos", "10", "12"), "Mudei o preço para 12 no base.txt."])
    assert disk(two[0], "base.txt") == "preço = 12\n" and disk(two[1], "base.txt") == "capítulo um\n"
    assert m["content"].startswith("Mudei") and not m["check"] and len(m["action_ids"]) == 1
    system = json.dumps(Model.seen[0]["messages"][0], ensure_ascii=False)
    assert "modo Construir" not in system and "sugira mudar" not in system and "Diário da Aiko" in system
    names = {t["function"]["name"] for t in Model.seen[0]["tools"]}
    assert {"read_file", "search_code", "edit_file", "write_file", "delete_file", "list_projects", "create_project"} <= names
    assert Model.seen[0]["messages"][0]["content"].count("PROJETO EM USO") == 1


def test_the_project_stays_in_use(client, two):
    sid = client.post(f"{API}/sessions", json={"project_id": None, "mode": "chat"}).json()["id"]
    chat(client, "lê o diário da aiko", [read("diario da aiko"), "Li: é o capítulo um."], sid=sid)
    m, _, _ = chat(client, "agora troca um por dois", [("read_file", {"caminho": "base.txt"}), ("edit_file", {"caminho": "base.txt", "trecho": "um", "novo": "dois"}), "Troquei."], sid=sid)
    assert disk(two[1], "base.txt") == "capítulo dois\n" and not m["check"]


def test_unclear_project_lists_them(client, two):
    chat(client, "muda o base.txt", [write("solto.txt", "x"), "De qual projeto: Loja de Bolos ou Diário da Aiko?"])
    assert "Loja de Bolos" in result() and "Diário da Aiko" in result()
    assert not any(disk(p, "solto.txt") for p in two) and not os.path.exists(os.path.join(ROOT, "solto.txt"))


def test_nothing_is_written_outside_a_project(client, two):
    chat(client, "na loja de bolos cria um arquivo", [write("../fora.txt", "x", projeto="Loja de Bolos"), write("/tmp/fora-daqui.txt", "x", projeto="Loja de Bolos"), "Não consegui."])
    assert not os.path.exists(os.path.join(ROOT, "fora.txt")) and not os.path.exists("/tmp/fora-daqui.txt")


def test_something_new_gets_its_own_project(client, two):
    name = f"Jogo {uuid.uuid4().hex[:5]}"
    m, _, _ = chat(client, "cria um projeto de jogo da velha com um arquivo index.html", [("create_project", {"nome": name, "descricao": "velha"}), write("index.html", "<h1>oi</h1>"), ("run_app", {}), f"Criei o projeto {name} com o index.html."])
    p = next(x for x in client.get(f"{API}/projects").json() if x["name"] == name)
    assert disk(p, "index.html") == "<h1>oi</h1>\n" and not m["check"] and m["content"].startswith("Criei")
    client.delete(f"{API}/projects/{p['id']}")


def test_undo_reaches_both_projects(client, two):
    m, _, _ = chat(client, "muda a loja de bolos e o diário da aiko", [read("Loja de Bolos"), edit("Loja de Bolos", "10", "11"), read("Diário da Aiko"), edit("Diário da Aiko", "um", "três"), "Mudei o base.txt dos dois."])
    assert disk(two[0], "base.txt") == "preço = 11\n" and disk(two[1], "base.txt") == "capítulo três\n" and not m["check"]
    r = client.post(f"{API}/plans/{m["id"]}/undo")
    assert r.status_code == 200, r.text
    assert disk(two[0], "base.txt") == "preço = 10\n" and disk(two[1], "base.txt") == "capítulo um\n"


def test_observe_only_proposes(client, two):
    client.put(f"{API}/settings", json={"sandbox_profile": "safe"})
    try:
        block = f'Proponho assim:\n<<<HARNESS:EDIT path="{two[0]["folder"]}/base.txt">>>\npreço = 15\n<<<END>>>'
        m, _, _ = chat(client, "na loja de bolos muda o preço pra 15", [read("Loja de Bolos"), block])
        names = {t["function"]["name"] for t in Model.seen[0]["tools"]}
        assert "read_file" in names and not names & {"edit_file", "write_file", "delete_file", "create_project"}
        a = client.get(f"{API}/actions?ids={m['action_ids'][0]}").json()[0]
        assert a["status"] == "pending" and a["project_id"] == two[0]["id"] and a["path"] == "base.txt" and disk(two[0], "base.txt") == "preço = 10\n"
        assert client.post(f"{API}/actions/{a['id']}/approve", json={}).status_code == 200 and disk(two[0], "base.txt") == "preço = 15\n"
    finally:
        client.put(f"{API}/settings", json={"sandbox_profile": "build"})


def test_a_lie_in_the_chat_is_never_seen(client, two):
    lie = "Pronto! Mudei o preço para 12 no base.txt."
    m, screens, _ = chat(client, "na loja de bolos, muda o preço pra 12", [lie, lie, lie])
    assert not any("Mudei" in x for x in screens) and "Mudei" not in m["content"] and m["check"]


def test_a_yes_to_her_offer_has_to_be_done(client, two):
    sid = client.post(f"{API}/sessions", json={"project_id": None, "mode": "chat"}).json()["id"]
    chat(client, "queria um app de receitas", ["Quer que eu crie um projeto pra isso?"], sid=sid)
    lie = "Prontinho, criei o projeto Receitas!"
    m, screens, _ = chat(client, "sim", [lie, lie, lie], sid=sid)
    assert not any("criei" in x for x in screens) and "criei" not in m["content"]


def test_asking_about_a_project_is_not_an_order(client, two):
    for said, reply in (("faz um resumo da loja de bolos", "O preço é 10."), ("o que tem na loja de bolos?", "Só um base.txt com o preço."), ("adoro a loja de bolos", "Eu também, é uma graça.")):
        m, _, _ = chat(client, said, [read("Loja de Bolos"), reply])
        assert m["content"] == reply and not m["check"] and len(Model.seen) == 2, said


def test_just_talk_stays_talk(client, two):
    for said, reply in (("escreve um poema sobre a chuva", "A chuva cai mansa\nno telhado de barro."), ("tô cansado hoje", "Vem cá, descansa."),
                        ("me dá uma ideia de projeto", "Que tal um app de receitas?"), ("como eu organizo os arquivos de um site?", "Separe em html, css e js.")):
        m, _, _ = chat(client, said, [reply])
        assert m["content"] == reply and not m["check"] and len(Model.seen) == 1, said


def test_an_open_file_with_unsaved_changes_is_left_alone(client, two):
    chat(client, "na loja de bolos muda o preço", [read("Loja de Bolos"), edit("Loja de Bolos", "10", "99"), "O arquivo está aberto no editor."], editing=["base.txt"], editing_project=two[0]["id"])
    assert disk(two[0], "base.txt") == "preço = 10\n"
    chat(client, "no diário da aiko troca um por seis", [read("Diário da Aiko"), edit("Diário da Aiko", "um", "seis"), "Troquei."], editing=["base.txt"], editing_project=two[0]["id"])
    assert disk(two[1], "base.txt") == "capítulo seis\n"


def test_delete_asks_first(client, two):
    sid = client.post(f"{API}/sessions", json={"project_id": None, "mode": "chat"}).json()["id"]
    asked = []
    Model.steps, Model.seen = [("delete_file", {"projeto": "Loja de Bolos", "caminho": "base.txt"}), "Você não deixou, então ficou."], []
    with client.post(f"{API}/sessions/{sid}/chat", json={"content": "na loja de bolos apaga o base.txt", "mode": "chat", "use_rag": False, "fluid": True}, stream=True, timeout=60) as r:
        for line in r.iter_lines(decode_unicode=True):
            if line.startswith("data: ") and (e := json.loads(line[6:]))["type"] == "tool_confirm":
                asked.append(e)
                assert disk(two[0], "base.txt")
                break
    assert asked and disk(two[0], "base.txt")


def test_spoken_or_plain_chat_has_no_mode_to_switch(client, two):
    talk(client, None, "muda o preço da loja", ["Pelo Chat escrito eu faço."], voice=True)
    system = Model.seen[0]["messages"][0]["content"]
    assert "sugira mudar para o modo" not in system


# ---------- story files: a full start, and what he told goes into them ----------
IDEA = ("A história é da Aiko, uma ladra de memórias que vive numa cidade flutuante chamada Kharah. Ela rouba lembranças para pagar a dívida do irmão, "
        "até roubar a memória de um crime do próprio governador. A magia custa anos de vida de quem usa.")
BODY = "Aiko rouba lembranças nos mercados suspensos de Kharah porque herdou a dívida do irmão, e cada roubo lhe custa um pedaço do que ela mesma lembra."


@pytest.fixture()
def tale(client):
    t = client.post(f"{API}/modes/templates/historia")
    key = next(m["key"] for m in client.get(f"{API}/modes").json()["modes"] if m["template"] == "historia")
    p = client.post(f"{API}/projects", json={"name": "Kharah", "folder": f"h-{uuid.uuid4().hex[:6]}", "mode": key}).json()
    yield p
    client.delete(f"{API}/projects/{p['id']}")


def test_files_asked_before_the_story_explain_themselves(client, tale):
    """His real request (2027-01-01): only the files, no story yet."""
    ask = "Emma, cria pra mim o status.md, capítulo.md e bible.md, vão ser a base só app, status onde você atualiza, bible onde você constrói o mundo e capítulo vai ser o primeiro passo pra história."
    form = "# Bíblia\n\n> Status: tudo por definir.\n\n" + "\n\n".join(f"## {n}\n\n_A definir._" for n in ("Premissa", "Conflito", "Regras", "Temas")) + "\n"
    good = form.replace("_A definir._", "*O que esta seção precisa responder para a história ficar de pé, em poucas frases. Ainda por definir.*")
    m, screens, _ = talk(client, tale, ask, [write("historia/status.md", "# Status\n\nComeçando.\n"), write("historia/capitulos/01-capitulo.md", "# Capítulo 1\n"), write("historia/capítulo.md", "# Capítulo 1\n"),
                                            write("historia/bible.md", form), "Os três arquivos estão prontos.", write("historia/bible.md", good), "OK."], fluid=True)
    assert "capítulo.md" in result(2) and disk(tale, "historia/capitulos/01-capitulo.md") is None and disk(tale, "historia/capítulo.md")
    assert "só com" in Model.seen[5]["messages"][-1]["content"] and disk(tale, "historia/bible.md") == good
    assert m["content"] == "Os três arquivos estão prontos." and not m["check"]


def full(*names):
    return "# Bíblia\n\n" + "\n\n".join(f"## {n}\n\n{BODY}" for n in names) + "\n"


def test_the_idea_he_tells_goes_to_the_files(client, tale):
    whole = full("Premissa", "Conflito", "O mundo", "Regras")
    m, screens, _ = talk(client, tale, IDEA, ["Adorei a Aiko, que premissa boa.", write("historia/bible.md", whole), "Registrei isso na bíblia."], fluid=True)
    assert "foi para os arquivos" in Model.seen[1]["messages"][-1]["content"] and disk(tale, "historia/bible.md") == whole
    assert m["content"].startswith("Adorei a Aiko") and m["content"].endswith("Registrei isso na bíblia.") and not m["check"]


def test_a_poor_file_is_developed(client, tale):
    poor = "# Aiko\n\n## Quem é\nUma ladra.\n\n## Passado\n_A definir._\n\n## Medos\n_A definir._\n"
    m, _, _ = talk(client, tale, IDEA + " Cria a ficha dela.", [write("historia/personagens/aiko.md", poor), "Criei a ficha da Aiko.", write("historia/personagens/aiko.md", full("Quem é", "Passado", "Medos")), "Deixei a ficha completa."], fluid=True)
    assert "Passado, Medos" in Model.seen[2]["messages"][-1]["content"] and "definir" not in disk(tale, "historia/personagens/aiko.md") and not m["check"]


def test_talk_in_a_story_is_left_alone(client, tale):
    m, _, _ = talk(client, tale, "tô cansado hoje", ["Descansa um pouco."], fluid=True)
    assert len(Model.seen) == 1 and m["content"] == "Descansa um pouco."
    long = "hoje o trabalho foi puxado demais, o chefe pediu relatório em cima da hora, peguei chuva na volta e ainda esqueci a chave de casa, tive que esperar o vizinho chegar"
    m, _, _ = talk(client, tale, long, ["Que dia, hein. Vem cá.", "OK."], fluid=True)
    assert m["content"] == "Que dia, hein. Vem cá." and len(Model.seen) == 2
