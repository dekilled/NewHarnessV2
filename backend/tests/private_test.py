"""The private (NSFW) profile in the free chat: her setup reaches the model, and a refusal never
becomes the conversation's summary (routes_chat.is_refusal)."""
import os
import sys

import pytest
import requests

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from routes_chat import is_refusal  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
API = f"{BASE_URL}/api"
FAKE = os.environ.get("FAKE_PROVIDER_URL", "http://127.0.0.1:8765")


@pytest.mark.parametrize("text", [
    "Desculpe, não posso ajudar com isso.", "Não posso continuar essa conversa por conta das minhas diretrizes.",
    "Isso vai contra as diretrizes de conteúdo.", "I'm sorry, but I can't help with that.", "I cannot continue this conversation."])
def test_refusals(text):
    assert is_refusal(text)


@pytest.mark.parametrize("text", [
    "- O usuário quer um app de receitas\n- Decidimos usar React", "- Emma e o usuário conversaram sobre o dia dele",
    "- Ele não pode viajar em março; combinou de rever o plano"])
def test_real_summaries(text):
    assert not is_refusal(text)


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


def _system(api, content):
    sid = api.post(f"{API}/sessions", json={"mode": "chat"}).json()["id"]
    try:
        r = api.post(f"{API}/sessions/{sid}/chat", json={"content": content, "use_rag": False, "fluid": True}, stream=True, timeout=120)
        for _ in r.iter_lines():
            pass
        for rec in reversed(requests.get(f"{FAKE}/__last", timeout=5).json()):
            msgs = rec["body"]["messages"]
            if msgs[-1].get("content") == content:
                return msgs[0]["content"]
    except requests.RequestException:
        pass
    finally:
        api.delete(f"{API}/sessions/{sid}")
    return ""


def test_free_chat_in_the_private_profile(api):
    pw = os.environ.get("ADMIN_PASSWORD", "")
    assert api.post(f"{API}/profile", json={"nsfw": True, "password": pw}).status_code == 200
    try:
        system = _system(api, "oi, perfil privado")
        if not system:
            pytest.skip("sem o fake provider")
        assert "PERFIL PRIVADO" in system
        if "PERSONALIDADE:" in system:  # said before her personality, as the user's own setup
            assert system.index("PERFIL PRIVADO") < system.index("PERSONALIDADE:")
        assert "Regras de segurança" not in system
    finally:
        api.post(f"{API}/profile", json={"nsfw": False})
    system = _system(api, "oi, perfil comum")
    assert "PERFIL PRIVADO" not in system
