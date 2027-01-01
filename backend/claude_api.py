"""Claude through Anthropic's own API (/v1/messages), instead of its OpenAI-compatible layer.

That layer ignores the effort asked for, has no prompt cache (every step of a task paid the whole
context again) and throws away what the model thought between one tool call and the next. Here the
effort is sent, the context is cached and the thinking goes back with the calls it led to.

The rest of the app speaks the OpenAI format (messages, tools, calls); this module translates. The
blocks of a turn that called tools are kept here by the id of its first call, and go back as they
came; when something before them changed (the API refuses thinking out of its conversation), only
the thinking is left out.
"""
import hashlib
import json
import logging
import re
from collections import OrderedDict
from typing import AsyncIterator, Optional

import anthropic

import refusals
import spend

log = logging.getLogger("claude")
MAX_TOKENS = 64_000  # the thinking counts too
EFFORTS = ("low", "medium", "high", "xhigh", "max")
UPDATES, FALLBACK = "thinking-display-updates-2026-08-18", "server-side-fallback-2026-07-01"
CUT = "This part of the response was interrupted before it finished."
_kept: "OrderedDict[str, dict]" = OrderedDict()  # first call id -> {blocks, seal, tools}
_off: dict[tuple[str, str], set[str]] = {}  # (address, model) -> the extras it refused since the app started


def _image(url: str) -> dict:
    m = re.match(r"data:([\w/+.-]+);base64,(.*)", url, re.S)
    return {"type": "image", "source": {"type": "base64", "media_type": m[1], "data": m[2]} if m else {"type": "url", "url": url}}


def _blocks(content) -> list[dict]:
    if isinstance(content, str) or content is None:
        return [{"type": "text", "text": content}] if (content or "").strip() else []
    out = []
    for part in content:
        if part.get("type") == "image_url":
            u = part["image_url"]
            out.append(_image(u["url"] if isinstance(u, dict) else u))
        elif part.get("type") == "text" and (part.get("text") or "").strip():
            out.append({"type": "text", "text": part["text"]})
    return out


def _args(raw) -> dict:
    try:
        v = json.loads(raw or "{}")
    except (json.JSONDecodeError, TypeError):
        v = None
    return v if isinstance(v, dict) else {}


def _seal(system: str, tools: list, messages: list) -> str:
    """What came before a block: with any of it changed, the block no longer counts."""
    plain = [{**m, "content": [b for b in m["content"] if b["type"] not in ("thinking", "redacted_thinking")]} for m in messages]
    return hashlib.sha256(json.dumps([system, sorted(tools, key=lambda t: t["name"]), plain], sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def convert(messages: list[dict], tools: Optional[list[dict]] = None) -> tuple[str, list[dict], list[dict], bool]:
    """(system, tools, messages, may call) in Anthropic's format."""
    lead = 0
    while lead < len(messages) and messages[lead]["role"] == "system":
        lead += 1
    system = "\n\n".join(b["text"] for m in messages[:lead] for b in _blocks(m["content"]) if b["type"] == "text")
    rest = messages[lead:]
    offered = [{"name": t["function"]["name"], "description": t["function"].get("description") or "",
                "input_schema": t["function"].get("parameters") or {"type": "object", "properties": {}}} for t in tools or []]
    used = [_kept[c["id"]]["tools"] for m in rest for c in (m.get("tool_calls") or [])[:1] if c["id"] in _kept]
    may = bool(offered)
    if not offered and any(m.get("tool_calls") for m in rest):
        # The tools were taken away in the middle of the answer: what was called still has to be declared.
        offered = used[-1] if used else [{"name": n, "description": "", "input_schema": {"type": "object", "properties": {}}}
                                         for n in dict.fromkeys(c["function"]["name"] for m in rest for c in m.get("tool_calls") or [])]
    out: list[dict] = []

    def add(role: str, blocks: list[dict]) -> None:
        if not blocks:
            return
        if out and out[-1]["role"] == role:
            out[-1]["content"].extend(blocks)
        else:
            out.append({"role": role, "content": blocks})

    whole = True  # nothing before this point changed, as far as the thinking goes
    for m in rest:
        role = m["role"]
        if role == "assistant":
            calls = m.get("tool_calls") or []
            kept = _kept.get(calls[0]["id"]) if calls else None
            if kept:
                whole = whole and kept["seal"] == _seal(system, offered, out)
                add("assistant", [dict(b) for b in kept["blocks"] if whole or b["type"] not in ("thinking", "redacted_thinking")])
            else:
                add("assistant", _blocks(m.get("content")) + [
                    {"type": "tool_use", "id": c["id"], "name": c["function"]["name"], "input": _args(c["function"]["arguments"])} for c in calls])
        elif role == "tool":
            add("user", [{"type": "tool_result", "tool_use_id": m["tool_call_id"], "content": _blocks(m.get("content")) or "(vazio)"}])
        elif role == "system":  # said in the middle of the conversation, by the app
            add("user", [{"type": "text", "text": "[Aviso do app; não é mensagem do usuário] " + b["text"]} for b in _blocks(m["content"]) if b["type"] == "text"])
        else:
            add("user", _blocks(m.get("content")))
    if not out or out[0]["role"] != "user":
        out.insert(0, {"role": "user", "content": [{"type": "text", "text": "(a conversa continua daqui)"}]})
    if out[-1]["role"] != "user":
        out.append({"role": "user", "content": [{"type": "text", "text": "(continue)"}]})
    return system, offered, out, may


def _request(model: str, messages: list[dict], tools, max_tokens, effort: str, extra: dict, off: set[str]) -> tuple[dict, str, list]:
    system, offered, msgs, may = convert(messages, tools)
    seal = _seal(system, offered, msgs)
    haiku = "haiku" in model.lower()
    betas = [] if "display" in off else [UPDATES]
    args: dict = dict(model=model, max_tokens=max_tokens or MAX_TOKENS, messages=msgs, cache_control={"type": "ephemeral"},
                      thinking={"type": "adaptive", **({} if "display" in off else {"display": "updates"})},
                      output_config={"effort": effort if effort in EFFORTS else "medium"})
    if system:
        args["system"] = [{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}]
    if offered:
        args["tools"] = [{**t, **({} if "eager" in off else {"eager_input_streaming": True})} for t in offered]
        if not may:
            args["tool_choice"] = {"type": "none"}
    # A request the safety filter declines goes on in an earlier Claude, instead of stopping there.
    if "fallback" not in off and not haiku:
        args["fallbacks"] = "default"
        betas.append(FALLBACK)
    if betas:
        args["betas"] = betas
    if extra:
        args["extra_body"] = extra
    return args, seal, offered


def _keep(blocks: list, seal: str, tools: list, raw: dict[int, str]) -> list[dict]:
    """The turn's calls in the app's format; the turn itself stays here, to go back whole."""
    calls, out = [], []
    for i, b in enumerate(blocks):
        if b.type == "thinking":
            out.append({"type": "thinking", "thinking": b.thinking, "signature": b.signature})
        elif b.type == "redacted_thinking":
            out.append({"type": "redacted_thinking", "data": b.data})
        elif b.type == "text" and b.text.strip():
            out.append({"type": "text", "text": b.text})
        elif b.type == "tool_use":
            written = raw.get(i) or json.dumps(b.input or {}, ensure_ascii=False)
            calls.append({"id": b.id, "name": b.name, "arguments": written})
            out.append({"type": "tool_use", "id": b.id, "name": b.name, "input": _args(written)})
    if calls:
        _kept[calls[0]["id"]] = {"blocks": out, "seal": seal, "tools": tools}
        while len(_kept) > 300:
            _kept.popitem(last=False)
    return calls


def path_in(args: str) -> str:
    """The file a call being written is about, as soon as it can be read."""
    m = re.search(r'"(?:caminho|path)"\s*:\s*"((?:[^"\\]|\\.)*)"', args[:600])
    return _args('{"p": "%s"}' % m[1]).get("p", "") if m else ""


def _blame(said: str) -> Optional[str]:
    """Which of the extras a 400 is about."""
    said = said.lower()
    for word, key in (("fallback", "fallback"), ("display", "display"), ("eager_input", "eager"), ("anthropic-beta", "display"), ("beta", "fallback")):
        if word in said:
            return key
    return None


async def turn(address: str, key: str, model: str, messages: list[dict], tools: Optional[list[dict]] = None, max_tokens: Optional[int] = None,
               effort: str = "medium", extra: Optional[dict] = None) -> AsyncIterator[tuple[str, object]]:
    """One turn: ("text", piece) while she writes, ("calling", {name, path}) when a call begins and, at the end, ("calls", [...])."""
    url = re.sub(r"/v1/*$", "", address.rstrip("/"))
    off = _off.setdefault((url, model), set())
    # A key goes in x-api-key; the library would send it as a Bearer token.
    async with anthropic.AsyncAnthropic(base_url=url, api_key=key or "none", timeout=600, max_retries=2,
                                       default_headers={"x-api-key": key or "none", "Authorization": anthropic.omit}) as client:
        while True:
            args, seal, offered = _request(model, messages, tools, max_tokens, effort, extra or {}, off)
            wrote, raw, note, final, names, told = False, {}, False, None, {}, set()
            said = False
            try:
                async with client.beta.messages.stream(**args) as stream:
                    async for ev in stream:
                        if ev.type == "content_block_delta" and ev.delta.type == "input_json_delta":
                            raw[ev.index] = raw.get(ev.index, "") + ev.delta.partial_json
                            if ev.index not in told and (path := path_in(raw[ev.index])):
                                told.add(ev.index)
                                yield "calling", {"name": names.get(ev.index, ""), "path": path}
                            continue
                        if ev.type == "content_block_start" and ev.content_block.type == "tool_use":
                            names[ev.index] = ev.content_block.name
                            wrote = True
                            yield "calling", {"name": ev.content_block.name, "path": ""}
                            continue
                        # A thinking block with text is a note to the user between two steps, not the reasoning.
                        piece = ev.delta.text if ev.type == "content_block_delta" and ev.delta.type == "text_delta" else \
                            ev.delta.thinking if ev.type == "content_block_delta" and ev.delta.type == "thinking_delta" else ""
                        if not piece or piece.strip() == CUT:
                            continue
                        is_note = ev.delta.type == "thinking_delta"
                        if said and is_note != note:
                            yield "text", "\n\n"
                        wrote, said, note = True, True, is_note
                        yield "text", piece
                    final = await stream.get_final_message()
            except anthropic.BadRequestError as e:
                blame = None if wrote else _blame(str(e))
                if not blame or blame in off:
                    raise
                log.warning("Claude: %s refused (%s), going on without it", blame, str(e)[:200])
                off.add(blame)
                continue
            break
    u = final.usage
    if (meter := spend.METER.get()):
        meter.add(model, u.input_tokens, u.cache_read_input_tokens or 0, u.cache_creation_input_tokens or 0, u.output_tokens)
    log.info("Claude %s: in %s, cache read %s, cache write %s, out %s, stop %s", model, u.input_tokens, u.cache_read_input_tokens, u.cache_creation_input_tokens, u.output_tokens, final.stop_reason)
    if final.stop_reason == "refusal":
        kind = getattr(getattr(final, "stop_details", None), "category", None) or ""
        refusals.note("o filtro de segurança dele barrou a resposta" + (f" ({refusals.CATEGORIES.get(kind, kind)})" if kind else ""))
        # Calls cut in the middle are not to be run
        yield "text", ("\n\n" if said else "") + "O filtro de segurança da Anthropic barrou esta resposta. Não foi o app nem um erro na sua chave."
        return
    if (calls := _keep(final.content, seal, offered, raw)):
        yield "calls", calls
