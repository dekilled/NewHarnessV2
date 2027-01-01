"""Provider-specific options (provider_options.py): what each kind of provider gets in the request,
checked on its own and against the fake provider."""
import os
import sys

import pytest
import requests
from fastapi import HTTPException

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from provider_options import clean, kind_of, request_extras  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
API = f"{BASE_URL}/api"
FAKE = os.environ.get("FAKE_PROVIDER_URL", "http://127.0.0.1:8765")


def test_kind_by_preset_or_host():
    assert kind_of("venice", "") == "venice"
    assert kind_of("custom", "https://api.venice.ai/api/v1") == "venice"
    assert kind_of("custom", "https://generativelanguage.googleapis.com/v1beta/openai/") == "gemini"
    assert kind_of("custom", "http://127.0.0.1:8765/v1") == "custom"


def test_venice():
    opts, _ = clean("venice", {"include_venice_system_prompt": False, "enable_web_search": "off", "top_k": 40, "min_p": "", "nada": 1}, "")
    assert opts == {"include_venice_system_prompt": False, "enable_web_search": "off", "top_k": 40}  # empty and unknown dropped
    body, mt = request_extras("venice", opts, "", None)
    assert body == {"venice_parameters": {"include_venice_system_prompt": False, "enable_web_search": "off"}, "top_k": 40} and mt is None


def test_gemini_safety_and_reasoning():
    opts, _ = clean("gemini", {"safety:HARM_CATEGORY_SEXUALLY_EXPLICIT": "BLOCK_NONE", "reasoning_effort": "low"}, "")
    body, _ = request_extras("gemini", opts, "", None)
    assert body["reasoning_effort"] == "low"
    assert body["extra_body"]["google"]["safety_settings"] == [{"category": "HARM_CATEGORY_SEXUALLY_EXPLICIT", "threshold": "BLOCK_NONE"}]


def test_claude_thinking_raises_max_tokens():
    body, mt = request_extras("claude", {"thinking_budget": 2000}, "", 900)
    assert body == {"thinking": {"type": "enabled", "budget_tokens": 2000}} and mt == 10000


def test_bad_values_and_extra_json():
    with pytest.raises(HTTPException):
        clean("openrouter", {"min_p": 3}, "")
    with pytest.raises(HTTPException):
        clean("groq", {"reasoning_format": "bonito"}, "")
    with pytest.raises(HTTPException):
        clean("custom", {}, "[1, 2]")
    _, extra = clean("custom", {}, '{"seed": 7, "venice_parameters": {"character_slug": "x"}}')
    body, _ = request_extras("venice", {"include_venice_system_prompt": False}, extra, None)
    assert body == {"seed": 7, "venice_parameters": {"include_venice_system_prompt": False, "character_slug": "x"}}  # merged


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json", "Origin": BASE_URL})
    try:
        r = s.post(f"{API}/auth/login", json={"email": os.environ.get("ADMIN_EMAIL", "admin@harness.app"),
                                              "password": os.environ.get("ADMIN_PASSWORD", "")}, timeout=15)
        requests.get(f"{FAKE}/__last", timeout=3)
    except requests.RequestException as e:
        pytest.skip(f"sem backend ou fake: {e}")
    if r.status_code != 200:
        pytest.skip(f"login: {r.status_code}")
    return s


def test_a_venice_provider_sends_its_options(api):
    """A provider of the Venice kind (here pointing at the fake): "Testar" sends venice_parameters."""
    r = api.post(f"{API}/providers", json={"name": "Venice teste", "preset": "venice", "base_url": f"{FAKE}/v1", "models": ["fake"],
                                           "options": {"include_venice_system_prompt": False, "repetition_penalty": 1.1}})
    if r.status_code != 200:
        pytest.skip(f"provider: {r.status_code} {r.text[:120]}")
    p = r.json()
    try:
        assert p["kind"] == "venice" and p["options"]["include_venice_system_prompt"] is False
        # Saving without options (the old page) keeps them.
        api.patch(f"{API}/providers/{p['id']}", json={"name": "Venice teste", "preset": "venice", "base_url": f"{FAKE}/v1", "models": ["fake"]})
        api.post(f"{API}/providers/{p['id']}/test", json={"model": "fake"})
        body = next(rec["body"] for rec in reversed(requests.get(f"{FAKE}/__last").json())
                    if rec["body"]["messages"][-1].get("content") == "Responda apenas: ok")
        assert body["venice_parameters"] == {"include_venice_system_prompt": False} and body["repetition_penalty"] == 1.1
        assert api.patch(f"{API}/providers/{p['id']}", json={"name": "Venice teste", "preset": "venice", "base_url": f"{FAKE}/v1",
                                                             "models": ["fake"], "extra_json": "{nope"}).status_code == 422
    finally:
        api.delete(f"{API}/providers/{p['id']}")
