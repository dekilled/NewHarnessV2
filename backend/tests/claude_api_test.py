"""Claude by Anthropic's own API: what is sent, what comes back, and what happens when a piece is refused."""
import asyncio
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

import claude_api
import llm
from core import Provider

TOOLS = [{"type": "function", "function": {"name": "write_file", "description": "grava", "parameters": {
    "type": "object", "properties": {"caminho": {"type": "string"}, "conteudo": {"type": "string"}}, "required": ["caminho", "conteudo"]}}}]
ARGS = '{"caminho": "historia/bible.md", "conteudo": "# Feira"}'


def sse(blocks, stop="tool_use"):
    """blocks: (type, text or (id, name, args))"""
    ev = [("message_start", {"message": {"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-sonnet-5-6", "content": [], "stop_reason": None,
                                         "stop_sequence": None, "usage": {"input_tokens": 9, "output_tokens": 1, "cache_read_input_tokens": 500, "cache_creation_input_tokens": 0}}})]
    for i, (kind, v) in enumerate(blocks):
        start = {"thinking": {"type": "thinking", "thinking": "", "signature": ""}, "text": {"type": "text", "text": ""},
                 "tool_use": {"type": "tool_use", "id": v[0], "name": v[1], "input": {}} if kind == "tool_use" else None}[kind]
        ev.append(("content_block_start", {"index": i, "content_block": start}))
        if kind == "tool_use":
            ev += [("content_block_delta", {"index": i, "delta": {"type": "input_json_delta", "partial_json": v[2][k:k + 15]}}) for k in range(0, len(v[2]), 15)]
        elif kind == "text":
            ev.append(("content_block_delta", {"index": i, "delta": {"type": "text_delta", "text": v}}))
        else:
            ev += [("content_block_delta", {"index": i, "delta": {"type": "thinking_delta", "thinking": v}}), ("content_block_delta", {"index": i, "delta": {"type": "signature_delta", "signature": f"sig{i}"}})]
        ev.append(("content_block_stop", {"index": i}))
    ev += [("message_delta", {"delta": {"stop_reason": stop, "stop_sequence": None}, "usage": {"output_tokens": 30}}), ("message_stop", {})]
    return "".join(f"event: {n}\ndata: {json.dumps({'type': n, **d})}\n\n" for n, d in ev)


@pytest.fixture()
def api(monkeypatch):
    seen, answers = [], []

    class H(BaseHTTPRequestHandler):
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["content-length"])))
            seen.append({"path": self.path.split("?")[0], "headers": {k.lower(): v for k, v in self.headers.items()}, **body})
            status, text = answers.pop(0)
            self.send_response(status)
            self.send_header("content-type", "text/event-stream" if status == 200 else "application/json")
            self.end_headers()
            self.wfile.write(text.encode())

        def log_message(self, *a):
            pass
    s = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    monkeypatch.setattr(llm, "assert_public_url", lambda u: None)
    claude_api._off.clear()
    p = Provider(name="Claude", preset="claude", base_url=f"http://127.0.0.1:{s.server_port}/v1/", api_key="k", models=["claude-sonnet-5-6"])
    monkeypatch.setattr(llm, "kind_of", lambda preset, url: "claude")
    yield p, seen, answers
    s.shutdown()


def turn(p, msgs, tools=TOOLS, effort="high"):
    async def go():
        return [x async for x in llm.stream_turn(p, "claude-sonnet-5-6", msgs, tools, None, effort)]
    return asyncio.run(go())


def refusal(msg):
    return 400, json.dumps({"type": "error", "error": {"type": "invalid_request_error", "message": msg}})


START = [{"role": "system", "content": "Você é a Emma."}, {"role": "user", "content": "cria a bible.md"}]


def test_effort_cache_note_and_call(api):
    p, seen, answers = api
    answers.append((200, sse([("thinking", ""), ("text", "Vou criar a bíblia."), ("tool_use", ("t1", "write_file", ARGS))])))
    got = turn(p, START)
    sent = seen[0]
    assert sent["path"] == "/v1/messages", sent["path"]
    assert "x-api-key" in sent["headers"], sorted(sent["headers"])
    assert sent["headers"]["x-api-key"] == "k"
    assert sent["output_config"] == {"effort": "high"} and sent["thinking"]["type"] == "adaptive"
    assert sent["cache_control"] == {"type": "ephemeral"} and sent["system"][0]["text"] == "Você é a Emma." and "temperature" not in sent
    assert got[0] == ("text", "Vou criar a bíblia.")
    assert ("calling", {"name": "write_file", "path": "historia/bible.md"}) in got
    assert got[-1] == ("calls", [{"id": "t1", "name": "write_file", "arguments": ARGS}])


def after(call, result="gravado"):
    return [{"role": "assistant", "content": "Vou.", "tool_calls": [{"id": call["id"], "type": "function", "function": {"name": call["name"], "arguments": call["arguments"]}}]},
            {"role": "tool", "tool_call_id": call["id"], "content": result}]


def test_thinking_goes_back_unless_something_before_it_changed(api):
    p, seen, answers = api
    answers += [(200, sse([("thinking", ""), ("tool_use", ("t2", "write_file", ARGS))]))] + [(200, sse([("text", "ok")], "end_turn"))] * 3
    call = turn(p, START)[-1][1][0]
    msgs = START + after(call)
    turn(p, msgs)
    back = seen[1]["messages"][1]["content"]
    assert [b["type"] for b in back] == ["thinking", "tool_use"] and back[0]["signature"] == "sig0"
    assert seen[1]["messages"][2]["content"][0]["type"] == "tool_result"
    turn(p, [{"role": "system", "content": "Outra."}] + msgs[1:])
    assert [b["type"] for b in seen[2]["messages"][1]["content"]] == ["tool_use"]
    # The tools were taken away in the middle of the answer: still declared, none may be called.
    turn(p, msgs + [{"role": "system", "content": "Pare."}], tools=[])
    assert seen[3]["tool_choice"] == {"type": "none"} and seen[3]["tools"][0]["name"] == "write_file"
    assert [b["type"] for b in seen[3]["messages"][1]["content"]] == ["thinking", "tool_use"]


def test_a_refused_extra_is_left_out_and_remembered(api):
    p, seen, answers = api
    ok = (200, sse([("text", "oi")], "end_turn"))
    answers += [refusal("fallbacks: Extra inputs are not permitted"), ok, ok]
    assert turn(p, START) == [("text", "oi")]
    turn(p, START)
    assert "fallbacks" in seen[0] and "fallbacks" not in seen[1] and "fallbacks" not in seen[2]


def test_the_compatible_layer_is_the_net(api):
    p, seen, answers = api
    chunk = {"id": "1", "object": "chat.completion.chunk", "created": 1, "model": "m", "choices": [{"index": 0, "delta": {"content": "pela outra"}, "finish_reason": None}]}
    answers += [refusal("something else"), (200, f"data: {json.dumps(chunk)}\n\ndata: [DONE]\n\n")]
    assert turn(p, START) == [("text", "pela outra")]
    assert seen[1]["path"].endswith("/chat/completions")
    answers.append(refusal("Your credit balance is too low"))
    with pytest.raises(Exception, match="credit balance"):
        turn(p, START)
    assert len(seen) == 3


def test_a_cut_call_is_not_run_as_if_whole(api):
    p, _, answers = api
    answers.append((200, sse([("tool_use", ("t9", "write_file", '{"caminho": "a.md", "conteudo": "era um'))], "max_tokens")))
    import tools as lumna_tools
    args = turn(p, START)[-1][1][0]["arguments"]
    assert lumna_tools.parse_args(args)[1]


def test_a_note_between_steps_is_shown_and_a_refusal_is_told(api):
    p, _, answers = api
    answers += [(200, sse([("thinking", "Achei o erro, vou trocar."), ("tool_use", ("t8", "write_file", ARGS))])), (200, sse([], "refusal"))]
    assert turn(p, START)[0] == ("text", "Achei o erro, vou trocar.")
    assert "filtro de segurança" in turn(p, START)[0][1]


def test_a_picture_goes_inside_the_tools_result():
    call = {"id": "a1", "type": "function", "function": {"name": "write_file", "arguments": "{}"}}
    shown = [{"type": "text", "text": "A tela abriu."}, {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64,AAAA"}}]
    _, _, out, _ = claude_api.convert([{"role": "user", "content": "oi"}, {"role": "assistant", "content": None, "tool_calls": [call]}, {"role": "tool", "tool_call_id": "a1", "content": shown}], TOOLS)
    got = out[-1]["content"][0]
    assert got["type"] == "tool_result" and [b["type"] for b in got["content"]] == ["text", "image"] and got["content"][1]["source"]["media_type"] == "image/jpeg"
