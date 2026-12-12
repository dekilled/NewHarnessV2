"""Fluid conversation (intent.py): the gate that reads only the user's message.
The classify tests run alone; the decide tests run against a live backend, like modes_test.py."""
import os
import sys
import uuid

import pytest
import requests

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from intent import classify  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
API = f"{BASE_URL}/api"
FAKE = os.environ.get("FAKE_PROVIDER_URL", "http://127.0.0.1:8765")


@pytest.mark.parametrize("text", [
    "Perfeito, pode construir.", "constrói isso", "Pode implementar", "mãos à obra", "manda ver",
    "aplica o plano", "executa o plano", "Bora construir!", "pode codar",
    "eu te guio no plot, escreve o capítulo 1", "cria as fichas dos personagens", "monta a página de preços", "pode escrever o primeiro capítulo", "escreve a cena da taverna",
])
def test_explicit_build(text):
    assert classify(text) == "build"


@pytest.mark.parametrize("text", [
    "Ainda não constrói, quero pensar mais", "não mexe nos arquivos", "sem implementar por enquanto",
    "Como você construiria isso?", "o que acha de construir um castelo no jogo?",
    "como você escreveria o capítulo 1?", "o que acha de criar as fichas depois?", "ainda não escreve o capítulo, eu te guio",
])
def test_never_builds_without_a_clear_ask(text):
    # Questions about building and negations are talk (or planning), never a green light.
    assert classify(text) in ("chat", "plan")


def test_negation_with_plan_is_plan():
    assert classify("Só planeja, não constrói ainda") == "plan"


@pytest.mark.parametrize("text", [
    "Vamos planejar a seção de preços", "monta um plano pra isso", "faz um passo a passo", "planeja o combate",
])
def test_plan(text):
    assert classify(text) == "plan"


@pytest.mark.parametrize("text", ["pode fazer", "Ok, pode seguir", "faz isso", "manda", "aprovado", "fechado pode"])
def test_short_go(text):
    assert classify(text) == "go"


@pytest.mark.parametrize("text", ["Bora?", "vamos?", "partiu", "bora lá"])
def test_ambiguous(text):
    assert classify(text) == "ambig"


@pytest.mark.parametrize("text", ["continua", "pode continuar", "termina a construção"])
def test_continue(text):
    assert classify(text) == "continue"


@pytest.mark.parametrize("text", ["desfaz isso", "Desfaz tudo, ficou feio", "volta como estava"])
def test_undo(text):
    assert classify(text) == "undo"


@pytest.mark.parametrize("text", [
    "Tava pensando numa seção de preços com 3 planos", "o que acha?", "pode me explicar o loop de combate?",
    "faz sentido", "pode ser", "",
])
def test_talk(text):
    assert classify(text) == "chat"


# ---------- decide (live) ----------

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
    return s


@pytest.fixture(scope="module")
def project(api):
    p = api.post(f"{API}/projects", json={"name": "Intent teste", "folder": f"intent-test-{uuid.uuid4().hex[:6]}"}).json()
    yield p
    api.delete(f"{API}/projects/{p['id']}")


def decide(api, content, **kw):
    r = api.post(f"{API}/intent", json={"content": content, **kw})
    assert r.status_code == 200, r.text
    return r.json()


def test_outside_a_project_it_only_talks(api):
    assert decide(api, "pode construir")["intent"] == "chat"
    assert decide(api, "vamos planejar")["intent"] == "chat"


def test_in_a_project(api, project):
    # Planning is part of the talk: it stays in the Chat.
    assert decide(api, "vamos planejar o hero", project_id=project["id"])["intent"] == "chat"
    # Build: straight to the build action, the user's words being the approval.
    b = decide(api, "pode construir", project_id=project["id"])
    assert b["intent"] == "build" and b["action"] and not b.get("plan_id")
    for eager in ("bora?", "pode fazer"):
        ask = decide(api, eager, project_id=project["id"])
        assert ask["intent"] == "ask" and [o["key"] for o in ask["question"]["options"]] == ["chat", "build"]
    assert decide(api, "o que acha do layout?", project_id=project["id"])["intent"] == "chat"
    assert decide(api, "desfaz isso", project_id=project["id"])["intent"] == "chat"  # nothing built yet


def test_ideas_project_saves_on_request(api, project):
    m = api.post(f"{API}/modes/templates/ideias").json()
    assert "build" in m["actions"] and "ideias/" in m["focus"]
    p = api.post(f"{API}/projects", json={"name": "Ideias teste", "folder": f"intent-ideias-{uuid.uuid4().hex[:6]}"}).json()
    try:
        assert api.patch(f"{API}/projects/{p['id']}", json={"mode": m["key"]}).status_code == 200
        for ask in ("guarda essa ideia", "salva as ideias", "anota isso aí, amor"):
            d = decide(api, ask, project_id=p["id"])
            assert d["intent"] == "build" and d["kind"] == "save", ask
        for talk in ("não salva ainda", "onde você guarda as ideias?", "e se o app tivesse modo escuro?"):
            assert decide(api, talk, project_id=p["id"])["intent"] == "chat", talk
        # Outside an Ideias project "guarda essa ideia" stays talk (no file writing by surprise).
        assert decide(api, "guarda essa ideia", project_id=project["id"])["intent"] == "chat"
    finally:
        api.delete(f"{API}/projects/{p['id']}")
        api.delete(f"{API}/modes/{m['key']}")


def test_her_offer_and_a_short_yes(api, project):
    """She ends with an offer (the OFFER block leaves the text); "vai fundo" builds exactly that."""
    import json as _json
    sid = api.post(f"{API}/sessions", json={"project_id": project["id"], "mode": "chat"}).json()["id"]
    chat_key = decide(api, "oi", project_id=project["id"])["action"]
    say = ("Fechou: o hero tem título e botão. Já dá pra eu criar a página. Faço?\n"
           "<<<HARNESS:OFFER>>>\ncriar index.html com o hero combinado\n<<<END>>>")
    done = None
    r = api.post(f"{API}/sessions/{sid}/chat", json={"content": "ECOA:" + say, "use_rag": False, "fluid": True, "mode": "chat", "mode_id": chat_key}, stream=True, timeout=120)
    for line in r.iter_lines(decode_unicode=True):
        if line and line.startswith("data:") and _json.loads(line[5:])["type"] == "done":
            done = _json.loads(line[5:])
    if not done or not done["message"].get("offer"):
        pytest.skip("sem o fake provider com ECOA")
    msg = done["message"]
    assert msg["offer"] == "criar index.html com o hero combinado" and "HARNESS" not in msg["content"]
    for yes in ("vai fundo", "Emma, pode", "sim, faz"):
        d = decide(api, yes, session_id=sid)
        assert d["intent"] == "build" and d["offer_of"] == msg["id"] and d["kind"] == "offer", yes
    assert decide(api, "não, espera", session_id=sid)["intent"] == "chat"
    assert decide(api, "e se o botão fosse verde?", session_id=sid)["intent"] == "chat"
    # The build turn gets what she offered.
    d = decide(api, "vai", session_id=sid)
    r = api.post(f"{API}/sessions/{sid}/chat", json={"content": "vai", "use_rag": False, "fluid": True, "mode": "build", "mode_id": d["action"], "offer_of": d["offer_of"]}, stream=True, timeout=120)
    for _ in r.iter_lines():
        pass
    seen = [rec["body"]["messages"][0]["content"] for rec in requests.get(f"{FAKE}/__last", timeout=5).json()]
    assert any("O USUÁRIO ACEITOU A SUA PROPOSTA: criar index.html com o hero combinado" in c for c in seen)
    # After her build answer (no offer), a "vai" is no longer a yes to anything.
    assert not decide(api, "vai", session_id=sid).get("offer_of")
    api.delete(f"{API}/sessions/{sid}")
