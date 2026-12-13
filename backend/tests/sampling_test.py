"""Sampling parameters per model (Settings.model_params, llm.sampling): what the user sets in
Ajustes → Roteamento reaches the model; unset ones are not sent. Live, against the fake provider."""
import os

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
API = f"{BASE_URL}/api"
FAKE = os.environ.get("FAKE_PROVIDER_URL", "http://127.0.0.1:8765")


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


def test_params_reach_the_model(api):
    before = api.get(f"{API}/settings").json()
    route = before["routing"].get("chat") or {}
    if not route.get("provider_id"):
        pytest.skip("sem rota de chat")
    key = f"{route['provider_id']}::{route['model']}"
    try:
        r = api.put(f"{API}/settings", json={"model_params": {key: {"temperature": 0.6, "top_p": 0.9, "frequency_penalty": 0, "presence_penalty": None}}})
        assert r.status_code == 200 and r.json()["model_params"][key]["temperature"] == 0.6
        sid = api.post(f"{API}/sessions", json={"mode": "chat"}).json()["id"]
        out = api.post(f"{API}/sessions/{sid}/chat", json={"content": "oi, parâmetros", "use_rag": False}, stream=True, timeout=60)
        for _ in out.iter_lines():
            pass
        body = next(rec["body"] for rec in reversed(requests.get(f"{FAKE}/__last").json())
                    if rec["body"]["messages"][-1].get("content") == "oi, parâmetros")
        assert body["temperature"] == 0.6 and body["top_p"] == 0.9 and body["frequency_penalty"] == 0
        assert "presence_penalty" not in body  # unset: the provider's default
        api.delete(f"{API}/sessions/{sid}")
        # Out of range is refused; an all-empty entry is dropped.
        assert api.put(f"{API}/settings", json={"model_params": {key: {"temperature": 3}}}).status_code == 422
        assert key not in api.put(f"{API}/settings", json={"model_params": {key: {"temperature": None}}}).json()["model_params"]
    finally:
        api.put(f"{API}/settings", json={"model_params": before.get("model_params") or {}})
