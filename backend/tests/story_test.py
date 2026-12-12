"""Story projects (story.py): the author's guide in historia/guia.md and the rédea."""
import json
import os
import sys
import uuid

import pytest
import requests

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from story import REIN_RULES, parse, render  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
API = f"{BASE_URL}/api"
FAKE = os.environ.get("FAKE_PROVIDER_URL", "http://127.0.0.1:8765")


def test_guide_round_trip_keeps_everything():
    fields = {"tom": "sombrio, com humor seco", "narracao": "3ª pessoa, passado, limitada à Aiko", "formula": "Jornada do Herói"}
    back = parse(render(fields))
    assert back["tom"] == fields["tom"] and back["narracao"] == fields["narracao"] and back["formula"] == fields["formula"]
    assert back["notas"] == ""  # the file's title and intro line are not notes
    assert parse(render(back)) == back  # saving again changes nothing
    # Something written by hand under another heading is not lost: it becomes "notas".
    text = render(fields) + "\n## Regras de magia\nMagia cobra sangue.\n"
    assert "Magia cobra sangue." in parse(text)["notas"]


def test_autor_rules_say_the_essentials():
    r = REIN_RULES["autor"]
    assert "Nunca decida" in r and "vai guiar" in r and "batidas" in r and "ofereça o próximo passo" in r
    assert "resuma" not in r  # no summary-and-wait loop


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


def last_system_prompt() -> str:
    """The system prompt of the last chat turn (a title or summary made in the background may come later)."""
    try:
        for rec in reversed(requests.get(f"{FAKE}/__last", timeout=5).json()):
            content = rec["body"]["messages"][0]["content"]
            if "RÉDEA:" in content:
                return content
    except Exception:
        pass
    return ""


def test_story_project(api):
    h = api.post(f"{API}/modes/templates/historia").json()
    p = api.post(f"{API}/projects", json={"name": "Livro teste", "folder": f"story-{uuid.uuid4().hex[:6]}", "mode": h["key"]}).json()
    try:
        g = api.put(f"{API}/projects/{p['id']}/story-guide", json={"fields": {"tom": "épico e melancólico", "proibido": "nada de humor pastelão"}}).json()
        assert g["exists"] and api.get(f"{API}/projects/{p['id']}/story-guide").json()["fields"]["tom"] == "épico e melancólico"
        assert "## Proibido" in api.get(f"{API}/projects/{p['id']}/file", params={"path": "historia/guia.md"}).json()["content"]
        sid = api.post(f"{API}/sessions", json={"project_id": p["id"], "mode": "chat"}).json()["id"]
        r = api.post(f"{API}/sessions/{sid}/chat", json={"content": "oi", "use_rag": False, "fluid": True}, stream=True, timeout=120)
        for _ in r.iter_lines():
            pass
        prompt = last_system_prompt()
        if not prompt:
            pytest.skip("sem o fake provider")
        assert "GUIA DA HISTÓRIA" in prompt and "épico e melancólico" in prompt and "RÉDEA: AUTOR GUIA" in prompt  # the default
        assert api.patch(f"{API}/projects/{p['id']}", json={"rein": "livre"}).json()["rein"] == "livre"
        r = api.post(f"{API}/sessions/{sid}/chat", json={"content": "oi de novo", "use_rag": False, "fluid": True}, stream=True, timeout=120)
        for _ in r.iter_lines():
            pass
        assert "RÉDEA: EMMA LIVRE" in last_system_prompt()
        assert api.patch(f"{API}/projects/{p['id']}", json={"rein": "mandona"}).status_code == 422
    finally:
        api.delete(f"{API}/projects/{p['id']}")
        api.delete(f"{API}/modes/{h['key']}")
