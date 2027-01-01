"""How each model works with tools (tool_modes.py): native or written in its own language, what was
detected for it, and the history written the way it works (routes_chat._with_tools)."""
import os
import sys
from types import SimpleNamespace

import pytest
import requests

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from routes_chat import _as_text, _with_tools  # noqa: E402
from tool_modes import family, from_listing  # noqa: E402
from tools import call_text, find_call  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
API = f"{BASE_URL}/api"
FAKE = os.environ.get("FAKE_PROVIDER_URL", "http://127.0.0.1:8765")


def test_family():
    assert family("claude-sonnet-4-6") == family("anthropic/claude-3.7-sonnet") == "claude"
    assert family("glm-4.6") == family("gemma-3-27b") == "code"


@pytest.mark.parametrize("fam", ["claude", "code"])
def test_a_call_written_in_each_language_is_read_back(fam):
    text = "Vou ler.\n" + call_text("read_file", {"caminho": "historia/bible.md"}, fam)
    name, args, bad, _, _ = find_call(text, {"read_file"})
    assert name == "read_file" and args == {"caminho": "historia/bible.md"} and not bad


def test_the_model_list_says_who_takes_tools():
    venice = SimpleNamespace(model_extra={"model_spec": {"capabilities": {"supportsFunctionCalling": False}}})
    openrouter = SimpleNamespace(model_extra={"supported_parameters": ["temperature", "tools"]})
    other = SimpleNamespace(model_extra={})
    assert from_listing(venice) is False and from_listing(openrouter) is True and from_listing(other) is None


def test_history_is_written_the_way_the_model_works():
    m = {"role": "assistant", "content": "Pronto, li o guia.", "tools": [
        {"id": "a1", "name": "read_file", "args": {"caminho": "historia/guia.md"}, "status": "ok", "summary": "Leu historia/guia.md"},
        {"id": "a2", "name": "write_file", "args": {"caminho": "x.md"}, "status": "running", "summary": ""}]}  # unfinished: left out
    item = {"role": "assistant", "content": m["content"]}
    native = _with_tools(item, m, True, "claude")
    assert native[0]["tool_calls"][0]["function"]["name"] == "read_file" and native[0]["content"] is None
    assert native[1] == {"role": "tool", "tool_call_id": "ha1", "content": "ok: Leu historia/guia.md"} and native[2] == item
    text = _with_tools(item, m, False, "claude")
    assert "<invoke name=\"read_file\">" in text[0]["content"] and text[1]["role"] == "user" and "RESULTADO" in text[1]["content"]
    assert not any("→" in x["content"] for x in text)  # no loose "→ Leu X" for the model to imitate
    # Native calls become unavailable mid-answer: the same history, rewritten as text.
    assert all("tool_calls" not in x and x["role"] != "tool" for x in _as_text(native, "claude"))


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


def test_testar_detects_and_remembers(api):
    """'Testar capacidades' asks the model to call ping; the fake answers in text, so: no native tools."""
    p = api.post(f"{API}/providers", json={"name": "Modos teste", "preset": "custom", "base_url": f"{FAKE}/v1", "models": ["fake"]}).json()
    try:
        rep = api.post(f"{API}/providers/{p['id']}/test", json={"model": "fake"}).json()
        assert rep["chat"] and rep["tools"] is False
        caps = api.get(f"{API}/settings").json()["model_caps"][f"{p['id']}::fake"]
        assert caps["native_tools"] is False and caps["source"] == "teste"
    finally:
        api.delete(f"{API}/providers/{p['id']}")


def test_the_mode_chosen_for_a_model_shapes_the_prompt(api):
    before = api.get(f"{API}/settings").json()
    route = before["routing"].get("chat") or {}
    if not route.get("provider_id"):
        pytest.skip("sem rota de chat")
    key = f"{route['provider_id']}::{route['model']}"
    import uuid
    proj = api.post(f"{API}/projects", json={"name": "Modo ferramentas", "folder": f"toolmode-{uuid.uuid4().hex[:6]}"}).json()
    try:
        for mode, says in (("text", "escreva SÓ este bloco"), ("native", "mecanismo de funções")):
            assert api.put(f"{API}/settings", json={"model_params": {key: {"tools_mode": mode}}}).status_code == 200
            sid = api.post(f"{API}/sessions", json={"project_id": proj["id"], "mode": "chat"}).json()["id"]
            r = api.post(f"{API}/sessions/{sid}/chat", json={"content": f"modo {mode}", "use_rag": False, "fluid": True, "mode": "chat"}, stream=True, timeout=60)
            for _ in r.iter_lines():
                pass
            body = next(rec["body"] for rec in reversed(requests.get(f"{FAKE}/__last").json())
                        if rec["body"]["messages"][-1].get("content") == f"modo {mode}")
            assert says in body["messages"][0]["content"], mode
            assert ("tools" in body) is (mode == "native")
            api.delete(f"{API}/sessions/{sid}")
        assert api.put(f"{API}/settings", json={"model_params": {key: {"tools_mode": "sim"}}}).status_code == 422
    finally:
        api.put(f"{API}/settings", json={"model_params": before.get("model_params") or {}})
        api.delete(f"{API}/projects/{proj['id']}")


def test_a_long_past_call_stays_valid_json():
    """A file written earlier goes back shortened, never with the JSON cut (that made the provider answer 400)."""
    import json as _json
    m = {"role": "assistant", "content": "Criei.", "tools": [
        {"id": "w1", "name": "write_file", "args": {"caminho": "a.md", "conteudo": "x" * 9000}, "status": "ok", "summary": "Criou a.md"}]}
    out = _with_tools({"role": "assistant", "content": "Criei."}, m, True, "claude")
    args = _json.loads(out[0]["tool_calls"][0]["function"]["arguments"])
    assert args["caminho"] == "a.md" and args["conteudo"].endswith("[9000 caracteres]") and len(args["conteudo"]) < 400


def test_error_detail_says_what_the_provider_said():
    import httpx
    from openai import APIStatusError
    from llm import error_detail
    req = httpx.Request("POST", "https://api.venice.ai/api/v1/chat/completions")
    e = APIStatusError("x", response=httpx.Response(400, request=req), body={"error": {"message": "tools are not supported"}})
    assert error_detail(e) == "400: tools are not supported"
    assert error_detail(APIStatusError("x", response=httpx.Response(400, request=req), body=None)) == "400 (o provedor não disse o motivo)"


def test_a_400_on_native_tools_falls_back_to_text(api):
    """The provider refuses the native round with a bare 400: the answer still comes, by the text protocol.
    A fresh provider (nothing detected yet), so the native round is really tried first."""
    import uuid
    proj = api.post(f"{API}/projects", json={"name": "Falha 400", "folder": f"f400-{uuid.uuid4().hex[:6]}"}).json()
    prov = api.post(f"{API}/providers", json={"name": "Falha 400", "preset": "custom", "base_url": f"{FAKE}/v1", "models": ["fake"]}).json()
    before = api.get(f"{API}/settings").json()
    try:
        route = {"provider_id": prov["id"], "model": "fake"}
        api.put(f"{API}/settings", json={"routing": {**before["routing"], "chat": route, "rag": route}, "tools": {"protocol": "auto"}})
        sid = api.post(f"{API}/sessions", json={"project_id": proj["id"], "mode": "chat"}).json()["id"]
        r = api.post(f"{API}/sessions/{sid}/chat", json={"content": "FALHA400 oi", "use_rag": False, "fluid": True, "mode": "chat"}, stream=True, timeout=60)
        events = [line for line in r.iter_lines(decode_unicode=True) if line and line.startswith("data:")]
        assert not any('"type": "error"' in e for e in events) and any('"type": "done"' in e for e in events)
        mine = [rec["body"] for rec in requests.get(f"{FAKE}/__last").json() if "FALHA400 oi" in str(rec["body"]["messages"][-1].get("content"))]
        assert any("tools" in b for b in mine) and any("tools" not in b for b in mine)  # tried native, then text
    finally:
        api.put(f"{API}/settings", json={"routing": before["routing"], "tools": {"protocol": before["tools"].get("protocol", "auto")}})
        api.delete(f"{API}/providers/{prov['id']}")
        api.delete(f"{API}/projects/{proj['id']}")
