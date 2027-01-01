"""The first use of an empty app: key, address, model in each route, first message. The provider here
answers as the real ones do when they refuse (the address, the key, a parameter the model doesn't take)."""
import asyncio
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

import llm
from core import Provider
from provider_options import kind_of
from reading_test import API, client  # noqa: F401  (its own backend, started for the file)

KEY = "sk-ant-certa"


class Picky(BaseHTTPRequestHandler):
    seen: list = []

    def log_message(self, *a):
        pass

    def _send(self, status, body, kind="application/json"):
        out = body.encode() if isinstance(body, str) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def _no(self, status, message, kind="invalid_request_error"):
        self._send(status, {"error": {"code": kind, "message": message, "type": kind, "param": None}})

    def do_GET(self):
        # Anthropic's own list: x-api-key and anthropic-version, not a Bearer key.
        if self.path.split("?")[0] != "/v1/models":
            return self._no(404, "Not found", "not_found_error")
        if not self.headers.get("anthropic-version"):
            return self._no(400, "anthropic-version: header is required")
        if self.headers.get("x-api-key") != KEY or self.headers.get("Authorization"):
            return self._no(401, "invalid x-api-key", "authentication_error")
        self._send(200, {"data": [{"type": "model", "id": m, "display_name": m, "created_at": "2026-12-01T00:00:00Z"} for m in MODELS], "has_more": False})

    def do_POST(self):
        b = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        Picky.seen.append({"path": self.path, **b})
        if self.path != "/v1/chat/completions":
            return self._no(404, "Not found", "not_found_error")
        if self.headers.get("Authorization") != f"Bearer {KEY}":
            return self._no(401, "invalid x-api-key", "authentication_error")
        m = b["model"]
        if m in ("claude-sonnet-5-6", "claude-opus-4-7"):
            for k in ("temperature", "top_p", "top_k"):
                if k in b:
                    return self._no(400, f"`{k}` is deprecated for this model.")
        elif m == "claude-sonnet-4-6" and "temperature" in b and "top_p" in b:
            return self._no(400, "`temperature` and `top_p` cannot both be specified for this model. Please use only one.")
        elif m == "gpt-5.5":
            if "max_tokens" in b:
                return self._no(400, "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.")
            for k in ("temperature", "top_p"):
                if b.get(k, 1) != 1:
                    return self._no(400, f"Unsupported value: '{k}' does not support {b[k]} with this model. Only the default (1) value is supported.")
        elif m == "gemini-3-flash" and ("frequency_penalty" in b or "presence_penalty" in b):
            return self._no(400, "Penalty is not enabled for models/gemini-3-flash")
        elif m == "outro" and "messages" in b and "temperature" in b:
            return self._no(400, "credit balance is too low")
        msg = {"role": "assistant", "content": "Oi, Eric!"}
        if not b.get("stream"):
            return self._send(200, {"id": "x", "object": "chat.completion", "created": 1, "model": m, "choices": [{"index": 0, "message": msg, "finish_reason": "stop"}]})
        chunk = {"id": "x", "object": "chat.completion.chunk", "created": 1, "model": m, "choices": [{"index": 0, "delta": msg, "finish_reason": None}]}
        self._send(200, f"data: {json.dumps(chunk)}\n\ndata: [DONE]\n\n", "text/event-stream")


MODELS = ["claude-sonnet-5-6", "claude-opus-4-7", "claude-sonnet-4-6", "gpt-5.5", "gemini-3-flash", "outro"]
ROUTES = ("chat", "planner", "rag", "coder", "vision")


@pytest.fixture(scope="module")
def server():
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Picky)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}"
    srv.shutdown()


@pytest.mark.parametrize("typed", ["https://api.anthropic.com/v1", "https://api.anthropic.com/v1/", "https://api.anthropic.com/v1/messages",
                                   "https://api.anthropic.com/v1/messages/", " https://api.anthropic.com ", "api.anthropic.com/v1/chat/completions\n"])
def test_any_anthropic_address_works(typed):
    assert llm.base_url(typed) == "https://api.anthropic.com/v1/"
    assert kind_of("custom", llm.base_url(typed)) == "claude"


def test_other_addresses():
    assert llm.base_url("https://api.openai.com/v1/chat/completions") == "https://api.openai.com/v1"
    assert llm.base_url("https://meu.servidor/v1/chat/completions") == "https://meu.servidor/v1"
    assert llm.base_url("https://meu.servidor/messages/v1") == "https://meu.servidor/messages/v1"
    assert llm.base_url("http://127.0.0.1:11434/v1") == "http://127.0.0.1:11434/v1"
    assert kind_of("openai", "https://api.anthropic.com/v1/") == "claude"  # the address changed after the preset was picked


def test_claude_versions():
    got = {m: llm.claude_version(m) for m in ("claude-sonnet-4-6", "anthropic/claude-sonnet-4.6", "claude-haiku-4-5-20251001", "claude-opus-4-20250514",
                                              "claude-3-5-sonnet-latest", "claude-mythos-preview", "gpt-5.5")}
    assert list(got.values()) == [(4, 6), (4, 6), (4, 5), (4, 0), (3, 5), (99, 0), None]


def test_first_use(client, server):  # noqa: F811
    """What Eric did: the whole endpoint as address, the 0.6 · 0.9 · 0 · 0 button, the same model in every route."""
    p = client.post(f"{API}/providers", json={"name": "Claude", "preset": "claude", "base_url": f"{server}/v1/messages", "api_key": "errada", "models": []}).json()
    assert p["base_url"] == f"{server}/v1"
    bad = client.get(f"{API}/providers/{p['id']}/models").json()
    assert not bad["ok"] and "recusou a chave" in bad["error"]
    client.patch(f"{API}/providers/{p['id']}", json={"name": "Claude", "preset": "claude", "base_url": f"{server}/v1", "api_key": f" {KEY}\n", "models": []})
    found = client.get(f"{API}/providers/{p['id']}/models").json()
    assert found["ok"] and sorted(MODELS) == found["models"]
    p = client.patch(f"{API}/providers/{p['id']}", json={"name": "Claude", "preset": "claude", "base_url": f"{server}/v1", "models": found["models"]}).json()
    assert p["refused_params"]["claude-sonnet-5-6"] == ["temperature", "top_k", "top_p"] and "claude-sonnet-4-6" not in p["refused_params"]
    knobs = {"temperature": 0.6, "top_p": 0.9, "frequency_penalty": 0, "presence_penalty": 0}
    for m in MODELS[:-1]:
        r = client.put(f"{API}/settings", json={"routing": {k: {"provider_id": p["id"], "model": m} for k in ROUTES}, "model_params": {f"{p['id']}::{m}": knobs}})
        assert r.status_code == 200
        assert client.post(f"{API}/providers/{p['id']}/test", json={"model": m}).json()["chat"], m
        for extra in ({}, {"fluid": True}, {"voice": True}):
            Picky.seen = []
            sid = client.post(f"{API}/sessions", json={"mode": "chat"}).json()["id"]
            out = client.post(f"{API}/sessions/{sid}/chat", json={"content": "oi", "use_rag": False, **extra}, timeout=60).text
            assert "Oi, Eric!" in out and '"error"' not in out, (m, extra, out[-400:])
            sent = Picky.seen[-1]
            if m == "claude-sonnet-4-6":
                assert sent["temperature"] == 0.6 and "top_p" not in sent  # what it does take is still sent
            if m == "claude-sonnet-5-6":
                # (Anthropic's own API first, claude_api_test.py; this server only has the compatible layer)
                assert len([x for x in Picky.seen if "output_config" not in x]) == 1  # known beforehand: no refused request first
                if extra.get("voice"):
                    assert sent["max_tokens"] > 4000  # it thinks first; a short limit left no answer
    # Learned from the refusal, and shown on the screen.
    shown = next(x for x in client.get(f"{API}/providers").json() if x["id"] == p["id"])["refused_params"]
    assert shown["gpt-5.5"] == ["temperature", "top_p"] and shown["gemini-3-flash"] == ["frequency_penalty", "presence_penalty"]


def test_other_refusals_are_shown(server):
    """A 400 about something else is not hidden nor retried without the parameters."""
    p = Provider(name="x", preset="custom", base_url=f"{server}/v1", api_key=KEY)
    Picky.seen = []

    async def go():
        c = llm.AsyncOpenAI(base_url=p.base_url, api_key=KEY, max_retries=0)
        await llm.create(c, p, "outro", messages=[{"role": "user", "content": "oi"}], temperature=0.6)
    with pytest.raises(llm.APIStatusError, match="credit balance"):
        asyncio.run(go())
    assert len(Picky.seen) == 1
