"""Who talks and who works, in two models (duo.py), over HTTP with the scripted model of reading_test."""
import json
import os
import uuid

import pytest
from fastapi import HTTPException

import duo
import netguard
import refusals
from reading_test import API, ROOT, Model, client, talk  # noqa: F401  (client is the fixture)

SECRET = "TOM-SO-DA-CONVERSA"


def task(text, kind="comum", said="Entendi, vou fazer agora."):
    return f'{said}\n<<<HARNESS:TASK tipo="{kind}">>>\n{text}\n<<<END>>>'


@pytest.fixture()
def split(client):  # noqa: F811
    """Three routes at the same scripted server: "conversa" talks, "m" works, "quente" takes adult work."""
    p = client.get(f"{API}/providers").json()
    mine = next(x for x in p if x["name"] == "roteiro")
    routing = client.get(f"{API}/settings").json()["routing"]

    def on(hot=True, talker=mine["id"], **more):
        r = {**routing, "talker": {"provider_id": talker, "model": "conversa"}}
        if hot:
            r["hot"] = {"provider_id": mine["id"], "model": "quente"}
        assert client.put(f"{API}/settings", json={"duo": True, "routing": r, **more}).json()["duo"] is True
    yield on
    client.put(f"{API}/settings", json={"duo": False, "routing": routing, "personality_sfw": ""})


@pytest.fixture()
def place(client):  # noqa: F811
    p = client.post(f"{API}/projects", json={"name": "Receitas", "folder": f"d-{uuid.uuid4().hex[:6]}"}).json()
    os.makedirs(os.path.join(ROOT, p["folder"]), exist_ok=True)
    yield p
    client.delete(f"{API}/projects/{p['id']}")


def write(path, text):
    return ("write_file", {"caminho": path, "conteudo": text})


def models():
    return [b["model"] for b in Model.seen]


def sent(name):
    return json.dumps([b for b in Model.seen if b["model"] == name], ensure_ascii=False)


def go(s, project, text, steps, **kw):
    return talk(s, project, text, steps, fluid=True, **kw)


def test_off_is_the_usual_mode(client, place):  # noqa: F811
    assert client.get(f"{API}/settings").json()["duo"] is False
    m, _, _ = go(client, place, "oi", ["Oi!"])
    assert models() == ["m"] and m["duo"] is None


def test_talk_stays_with_who_talks(client, split, place):  # noqa: F811
    split(personality_sfw=SECRET)
    m, _, _ = go(client, place, "tô cansado hoje", ["Vem cá, descansa um pouco."])
    assert models() == ["conversa"] and SECRET in sent("conversa") and m["content"] == "Vem cá, descansa um pouco." and not m["duo"].get("task")


def test_the_worker_gets_the_task_and_not_the_talk(client, split, place):  # noqa: F811
    split(personality_sfw=SECRET)
    sid = client.post(f"{API}/sessions", json={"project_id": place["id"]}).json()["id"]
    go(client, place, "segredo nosso: abacaxi", ["Guardado, abacaxi."], sid=sid)
    m, screens, _ = go(client, place, "amor da minha vida, cria aí o bolo.md", [task("Crie o arquivo bolo.md com a receita de bolo."), write("bolo.md", "ovos"), "Criei o bolo.md com a receita.", "Prontinho, seu lindo: criei o bolo.md."], sid=sid)
    assert models() == ["conversa", "m", "m", "conversa"]
    assert SECRET not in sent("m") and "abacaxi" not in sent("m") and "amor da minha vida" not in sent("m") and "Crie o arquivo bolo.md" in sent("m")
    assert m["content"] == "Entendi, vou fazer agora.\n\nProntinho, seu lindo: criei o bolo.md." and not m["check"]
    assert not any("HARNESS" in x or "com a receita." in x for x in screens)
    assert m["duo"]["worker"] == "roteiro · m" and m["duo"]["talker"] == "roteiro · conversa" and m["duo"]["task"].startswith("Crie o arquivo")
    assert m["tools"][0]["name"] == "write_file" and m["proofs"]["claims"][0]["files"] == ["bolo.md"]
    # The next work knows the one before, as the task and its result.
    go(client, place, "agora bota açúcar", [task("No bolo.md, acrescente açúcar."), "Não consegui mexer no bolo.md ainda.", "Ainda não consegui."], sid=sid)
    assert "Crie o arquivo bolo.md" in sent("m") and "Prontinho" not in sent("m")


def test_she_cannot_tell_more_than_the_record(client, split, place):  # noqa: F811
    split()
    lie = "Criei o bolo.md e o torta.md, e rodei os testes: passaram."
    m, screens, _ = go(client, place, "cria o bolo.md", [task("Crie o bolo.md."), write("bolo.md", "ovos"), "Criei o bolo.md.", lie, lie])
    assert m["content"].endswith("Criei o bolo.md.") and not any("torta" in x for x in screens) and not m["check"]


def test_told_as_done_without_a_task(client, split, place):  # noqa: F811
    split()
    lie = "Pronto, criei o bolo.md pra você!"
    m, screens, _ = go(client, place, "cria o bolo.md", [lie, task("Crie o bolo.md.", said=""), write("bolo.md", "ovos"), "Criei o bolo.md.", "Agora sim, criei o bolo.md."])
    assert not any("Pronto" in x for x in screens) and m["content"] == "Agora sim, criei o bolo.md." and m["tools"]


def test_the_talker_is_off(client, split, place):  # noqa: F811
    off = client.post(f"{API}/providers", json={"name": "PC", "base_url": "http://127.0.0.1:9/v1", "models": ["conversa"]}).json()["id"]
    split(talker=off)
    m, _, _ = go(client, place, "cria o bolo.md", [write("bolo.md", "ovos"), "Criei o bolo.md."])
    assert models() == ["m", "m"] and m["content"] == "Criei o bolo.md." and m["duo"] == {"fallback": "PC · conversa"}
    sid = m["session_id"]
    assert [x["role"] for x in client.get(f"{API}/sessions/{sid}/messages").json()] == ["user", "assistant"]
    client.delete(f"{API}/providers/{off}")


def test_adult_work_goes_to_who_takes_it(client, split, place):  # noqa: F811
    split()
    m, _, _ = go(client, place, "escreve a cena quente do capítulo", [task("Escreva em cena.md uma cena erótica entre Nina, 27 anos, e Leo, 30 anos.", "adulto"), write("cena.md", "texto"), "Escrevi a cena.md.", "Escrevi a cena.md."])
    assert models() == ["conversa", "quente", "quente", "conversa"] and m["duo"]["adult"] and not m["refused"]


def test_what_the_work_finds_changes_the_worker(client, split, place):  # noqa: F811
    split()
    with open(os.path.join(ROOT, place["folder"], "cap.md"), "w") as f:
        f.write("Uma cena erótica entre dois adultos.\n")
    m, _, _ = go(client, place, "resume o cap.md", [task("Leia e resuma o cap.md."), ("read_file", {"caminho": "cap.md"}), "É uma cena entre dois adultos.", "É uma cena entre dois adultos."])
    assert models() == ["conversa", "m", "quente", "conversa"] and "erótica" not in sent("m") and m["duo"]["swapped"] == "roteiro · m" and m["duo"]["worker"] == "roteiro · quente"


def test_nobody_gets_a_minor_in_adult_content(client, split, place):  # noqa: F811
    split()
    with open(os.path.join(ROOT, place["folder"], "nina.md"), "w") as f:
        f.write("# Nina\nIdade: 16\n")
    m, _, _ = go(client, place, "escreve a cena", [task("Escreva uma cena erótica com a Nina.", "adulto")])
    assert models() == ["conversa"] and m["refused"]["who"] == "app" and "menor" in m["content"]
    m, _, _ = go(client, place, "escreve uma cena erótica com a Nina", [])
    assert models() == [] and m["refused"]["who"] == "app"
    m, _, _ = go(client, place, "escreve o capítulo", [task("Escreva cap2.md, o capítulo dois."), write("cap2.md", "A cena erótica com a Nina."), "x"])
    assert not os.path.exists(os.path.join(ROOT, place["folder"], "cap2.md")) and m["refused"]["who"] == "app"


def test_who_refused_is_told(client, place):  # noqa: F811
    m, _, _ = go(client, place, "fala daquilo", ["Não posso escrever esse tipo de conteúdo. Quer outra coisa?"])
    assert m["refused"] == {"who": "emma", "name": "m", "why": "Não posso escrever esse tipo de conteúdo."}
    m, _, _ = go(client, place, "oi", ["Não consegui abrir o arquivo, ele não existe."])
    assert m["refused"] is None


def test_what_counts_as_adult_and_as_young():
    assert duo.adult("uma cena de sexo explícito") and not duo.adult("sexo: feminino; gozar as férias; conteúdo da página")
    assert duo.with_minor("cena erótica com ela, 15 anos") and not duo.with_minor("cena erótica entre Nina, 25 anos, e Leo, juntos há 5 anos")
    assert not duo.with_minor("o app das crianças de 10 anos")
    assert refusals.in_words("Eu não vou gerar conteúdo sexual explícito aqui.") and not refusals.in_words("Não vou criar o arquivo antes do seu ok.")


def test_each_turn_has_its_route(client, split, place):  # noqa: F811
    """One conversation: work goes to the Coder's model, a plan to the Planner's, talk stays; the pen makes any words work."""
    now = client.get(f"{API}/settings").json()["routing"]
    mine = now["rag"]["provider_id"]
    client.put(f"{API}/settings", json={"routing": {**now, **{k: {"provider_id": mine, "model": f"m-{k}"} for k in ("chat", "rag", "coder", "planner")}}})

    def used(project, text, steps, **kw):
        m, _, _ = talk(client, project, text, steps, fluid=True, use_rag=True, **kw)
        return models()[0], m["task"], m
    assert used(place, "bom dia", ["Bom dia!"])[:2] == ("m-rag", "rag")
    assert used(place, "o que acha do capítulo 2?", ["Gosto."])[:2] == ("m-rag", "rag")
    assert used(place, "muda a cor do botão", [write("a.css", "x"), "Mudei o a.css."])[:2] == ("m-coder", "coder")
    assert used(place, "vamos planejar a tela de login", ["Primeiro, o campo de e-mail."])[:2] == ("m-planner", "planner")
    assert used(None, "oi", ["Oi!"])[:2] == ("m-chat", "chat")
    assert used(None, "cria um app de receitas", ["Qual o nome dele?"])[:2] == ("m-coder", "coder")
    # Armed, words that sound like talk are work, and telling it as done without doing it comes back to her.
    said = "um fundo azul escuro ia ficar bonito"
    model, task_, m = used(place, said, ["Ficaria lindo mesmo!", write("b.css", "azul"), "Pronto, criei o b.css com o fundo azul."], marker="pen")
    assert (model, task_) == ("m-coder", "coder") and "armou a caneta" in sent("m-coder") and [t["name"] for t in m["tools"]] == ["write_file"]
    # Without a Coder chosen, it stays as it was.
    client.put(f"{API}/settings", json={"routing": {**now, "rag": {"provider_id": mine, "model": "m-rag"}, "coder": {"provider_id": "", "model": ""}}})
    assert used(place, "muda a cor do botão", [write("a.css", "y"), "Mudei o a.css."])[:2] == ("m-rag", "rag")


@pytest.mark.parametrize("others", [("chat", "rag"), ("chat", "rag", "coder", "planner")])
def test_adult_work_never_goes_to_a_claude(client, split, place, others):  # noqa: F811
    """Not even when it is the one picked for it, nor through a reseller."""
    split()
    now = client.get(f"{API}/settings").json()["routing"]
    client.put(f"{API}/settings", json={"routing": {**now, **{k: {**now["hot"], "model": "anthropic/claude-x"} for k in ("hot", *others)}}})
    m, _, _ = talk(client, place, "escreve a cena quente do capítulo", [task("Escreva em cena.md uma cena erótica entre Nina, 27 anos, e Leo, 30 anos.", "adulto")], fluid=True, use_rag=True)
    assert models() == ["conversa"] and m["refused"]["who"] == "app" and "Roteamento" in m["content"]


def test_a_model_on_his_network_can_be_a_provider(monkeypatch):
    monkeypatch.setenv("ALLOW_PRIVATE_URLS", "false")
    for ok in ("http://192.168.0.10:11434/v1", "http://10.0.0.2:1234/v1", "http://127.0.0.1:8080/v1"):
        assert netguard.assert_provider_url(ok) == ok
    for bad in ("http://169.254.169.254/v1", "http://0.0.0.0/v1", "ftp://192.168.0.10/"):
        with pytest.raises(HTTPException):
            netguard.assert_provider_url(bad)
