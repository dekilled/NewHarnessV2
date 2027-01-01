import json
import logging
import re
from contextlib import aclosing
from typing import Any, AsyncIterator, Optional
from urllib.parse import urlparse

import anthropic
from fastapi import HTTPException
from openai import APIConnectionError, APIStatusError, APITimeoutError, AsyncOpenAI, Omit

import claude_api
import refusals
import spend
from core import Provider, db, get_settings, oid
from netguard import assert_provider_url, assert_public_url
from provider_options import kind_of, request_extras

MODE_TASK = {"chat": "chat", "plan": "planner", "build": "coder", "workspace": "coder"}

PRESETS = [
    {"preset": "ollama", "name": "Ollama Cloud", "base_url": "https://ollama.com/v1", "models": ["gemma4:31b-cloud", "gpt-oss:120b", "kimi-k2.6", "deepseek-v4.1-flash"]},
    {"preset": "openai", "name": "OpenAI", "base_url": "https://api.openai.com/v1", "models": ["gpt-5.4-mini", "gpt-5.5"]},
    {"preset": "gemini", "name": "Gemini", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai/", "models": ["gemini-3-flash", "gemini-3.1-pro"]},
    {"preset": "claude", "name": "Claude", "base_url": "https://api.anthropic.com/v1/", "models": ["claude-sonnet-5-6", "claude-opus-5-6", "claude-haiku-5-5", "claude-sonnet-4-6"]},
    {"preset": "openrouter", "name": "OpenRouter", "base_url": "https://openrouter.ai/api/v1", "models": ["openrouter/auto"]},
    {"preset": "groq", "name": "Groq", "base_url": "https://api.groq.com/openai/v1", "models": ["llama-3.3-70b-versatile"]},
    {"preset": "venice", "name": "Venice", "base_url": "https://api.venice.ai/api/v1", "models": ["llama-3.3-70b"]},
    {"preset": "custom", "name": "Endpoint customizado", "base_url": "", "models": []},
]


def clean_key(key: str) -> str:
    """An API key as pasted on a phone often brings a space, a line break or an invisible character
    along; keys never have them, and with them the provider refuses the key."""
    return re.sub(r"[\s\u200b-\u200d\u2060\ufeff]", "", key or "")


KNOWN_HOSTS = {urlparse(x["base_url"]).hostname: x["base_url"] for x in PRESETS if x["base_url"]}
ENDPOINT = re.compile(r"/(chat/completions|completions|messages|responses|models|embeddings|images/generations)/*$")


def base_url(url: str) -> str:
    """The address the app calls, from the one typed: a provider's documentation shows the whole
    endpoint (https://api.anthropic.com/v1/messages), and the app adds /chat/completions itself. For
    the known providers the host is enough; for any other one, only the endpoint at the end goes."""
    url = re.sub(r"[\s\u200b-\u200d\u2060\ufeff]", "", url or "")
    if url and "://" not in url:
        url = "https://" + url
    return KNOWN_HOSTS.get((urlparse(url).hostname or "").lower()) or ENDPOINT.sub("", url.split("?")[0])


def client_for(p: Provider) -> AsyncOpenAI:
    url = base_url(p.base_url)
    assert_provider_url(url)
    return AsyncOpenAI(base_url=url, api_key=clean_key(p.api_key) or "none", timeout=180, max_retries=2)


async def list_models(p: Provider) -> list:
    """The provider's models. Anthropic's list is not part of its OpenAI-compatible layer: it wants its
    own headers, and gives 20 at a time."""
    extra: dict = {}
    if kind_of(p.preset, p.base_url) == "claude":
        extra = {"extra_headers": {"x-api-key": clean_key(p.api_key) or "none", "anthropic-version": "2023-06-01", "Authorization": Omit()},
                 "extra_query": {"limit": 1000}}
    return list((await client_for(p).models.list(**extra)).data)


def error_detail(e: Exception) -> str:
    """'400: what the provider said' (its message from the body or the raw text), when it said something."""
    status = getattr(e, "status_code", None)
    body = getattr(e, "body", None)
    said = ""
    if isinstance(body, dict):
        err = body.get("error", body)
        said = (err.get("message") or err.get("detail") or "") if isinstance(err, dict) else str(err)
        said = said or str(body.get("message") or body.get("detail") or "")
    elif isinstance(body, str):
        said = body
    if not said and (resp := getattr(e, "response", None)) is not None:
        try:
            said = resp.text
        except Exception:
            said = ""
    said = " ".join(str(said).split())[:300]
    if not status:
        return said
    return f"{status}: {said}" if said else f"{status} (o provedor não disse o motivo)"


def refused(e: Exception, name: str) -> Optional[str]:
    """401/402/403 in plain words. A wrong or empty key is a 401 (or 403); a 402 means the key was
    taken and the account must pay (Venice: no API balance, or the key's spending limit)."""
    status = getattr(e, "status_code", None)
    if status not in (401, 402, 403):
        return None
    body = getattr(e, "body", None)
    detail = ""
    if isinstance(body, dict):
        err = body.get("error")
        detail = err.get("message", "") if isinstance(err, dict) else str(err or body.get("message") or "")
    detail = f": {detail[:160]}" if detail else ""
    if status == 402:
        # A wrong or empty key is a 401; a 402 means the key was taken and the account must pay.
        return (f"O {name} aceitou a chave, mas pediu pagamento (402{detail}). É do lado da conta: confira se o saldo é "
                f"de API (no {name}, o crédito do site e o da API podem ser separados) e se a chave não tem um limite "
                f"de gasto zerado ou esgotado.")
    return (f"O {name} recusou a chave ({status}{detail}). Confira em Ajustes → Providers se a chave está salva e "
            f"completa (o app já tira espaços e quebras de linha) e se é uma chave de API.")


def why_failed(e: Exception) -> str:
    """What a failed request with native tools means:
    - "unsupported": the endpoint/model doesn't take tools (use the text protocol from now on);
    - "bad_call": the server couldn't read the call the model wrote (Ollama "error parsing tool call"):
      the text protocol for this answer only;
    - "transient": network, timeout, busy or failing server: try again, change nothing;
    - "other": anything else (shown as an error)."""
    text = str(e).lower()
    status = getattr(e, "status_code", None)
    if "parsing tool call" in text or "parse tool call" in text:
        return "bad_call"
    if isinstance(e, (APIConnectionError, APITimeoutError, anthropic.APIConnectionError)) or status in (408, 409, 425, 429, 500, 502, 503, 504, 529):
        return "transient"
    if isinstance(e, (APIStatusError, anthropic.APIStatusError)) and status in (400, 404, 422, 501) and any(k in text for k in ("tool", "function")):
        return "unsupported"
    return "other"


def params_key(provider_id: str, model: str) -> str:
    return f"{provider_id}::{model}"


async def sampling(p: Provider, model: str) -> dict:
    """The sampling parameters the user set for this model (Ajustes → Roteamento); unset ones are not sent."""
    s = await get_settings()
    cfg = s.model_params.get(params_key(p.id or "", model))
    return {k: v for k, v in cfg.model_dump(exclude={"tools_mode"}).items() if v is not None} if cfg else {}


async def call_args(p: Provider, model: str, max_tokens: Optional[int] = None) -> dict:
    """Everything a request to this provider/model carries besides the messages: the model's sampling,
    the provider's own options (provider_options.py, in extra_body) and max_tokens."""
    off = refused_params(p, model)
    args = {k: v for k, v in (await sampling(p, model)).items() if k not in off}
    claude = claude_version(model)
    if claude and "temperature" in args:
        args.pop("top_p", None)  # the earlier Claudes take one or the other, not both
    if max_tokens and claude and claude >= (5, 0):
        max_tokens += 4000  # these think before answering, and the thinking counts: a short limit left no answer
    extra, max_tokens = request_extras(kind_of(p.preset, p.base_url), p.options or {}, p.extra_json or "", max_tokens)
    extra = {k: v for k, v in extra.items() if k not in off}
    if extra:
        args["extra_body"] = extra
    if max_tokens:
        args["max_tokens"] = max_tokens
    return args


SAMPLERS = ("temperature", "top_p", "top_k", "min_p", "repetition_penalty", "frequency_penalty", "presence_penalty")
_learned: dict[tuple[str, str], set[str]] = {}  # (provider address, model) -> what it refused since the app started


def claude_version(model: str) -> Optional[tuple[int, int]]:
    """(4, 6) for claude-sonnet-4-6, anthropic/claude-sonnet-4.6 or claude-haiku-4-5-20251001; a Claude
    with no number in its name counts as a new one; None when it isn't a Claude."""
    m = (model or "").lower()
    if "claude" not in m:
        return None
    found = re.search(r"claude-(?:[a-z]+-)?(\d{1,2})(?!\d)(?:[-.](\d{1,2})(?!\d))?", m)
    return (int(found[1]), int(found[2] or 0)) if found else (99, 0)


def refused_params(p: Provider, model: str) -> set[str]:
    """The sampling parameters this model doesn't take, whatever the screen has for it. Claude 4.7 and
    later answer 400 to them (the earlier ones, to temperature and top_p together: see call_args).
    Source: platform.claude.com, OpenAI SDK compatibility. For any other model, what create() learned."""
    off = set(_learned.get((base_url(p.base_url), model), ()))
    if (claude_version(model) or (0, 0)) >= (4, 7):
        off |= {"temperature", "top_p", "top_k"}
    return off


async def create(c: AsyncOpenAI, p: Provider, model: str, **args: Any):
    """chat.completions.create that gives up on a parameter the model refuses, and remembers it,
    instead of losing the answer: each provider has models with fixed sampling, and new ones appear."""
    while True:
        try:
            return await c.chat.completions.create(model=model, **args)
        except APIStatusError as e:
            said = str(e).lower()
            if e.status_code not in (400, 422):
                raise
            if "max_completion_tokens" in said and "max_tokens" in args:
                args["max_completion_tokens"] = args.pop("max_tokens")
                continue
            body = args.get("extra_body") or {}
            sent = [k for k in SAMPLERS if k in args or k in body]
            off = [k for k in sent if k in said or (k.endswith("_penalty") and "penalty is not" in said)]
            if "temperature" in off and "top_p" in off and "both" in said:
                off = ["top_p"]
            if not off:
                raise
            _learned.setdefault((base_url(p.base_url), model), set()).update(off)
            args = {k: v for k, v in args.items() if k not in off}
            if body:
                args["extra_body"] = {k: v for k, v in body.items() if k not in off}


async def resolve(task: str) -> tuple[Provider, str]:
    s = await get_settings()
    target = s.routing.get(task) or s.routing.get("chat")
    if not target or not target.provider_id:
        raise HTTPException(400, f"Nenhum provider configurado para a tarefa '{task}'")
    p = Provider.from_mongo(await db.providers.find_one({"_id": oid(target.provider_id)}))
    if not p:
        raise HTTPException(400, f"Provider da tarefa '{task}' não existe mais")
    return p, target.model or (p.models[0] if p.models else "")


def native_claude(p: Provider, model: str) -> bool:
    """Claude at Anthropic's own address: its own API (claude_api.py). The ones before 4.7 stay in the
    compatible layer, where the sampling the user set still counts."""
    return kind_of(p.preset, p.base_url) == "claude" and (claude_version(model) or (0, 0)) >= (4, 7)


async def _claude(p: Provider, model: str, messages: list[dict], tools: Optional[list[dict]], max_tokens: Optional[int], effort: str) -> AsyncIterator[tuple[str, object]]:
    """The turn in Anthropic's API. Raises Layer when it refuses the request itself before writing
    anything: the compatible layer still may take it."""
    url = base_url(p.base_url)
    assert_provider_url(url)
    try:
        extra = json.loads(p.extra_json) if p.extra_json else {}
    except json.JSONDecodeError:
        extra = {}
    extra = {k: v for k, v in extra.items() if k not in SAMPLERS} if isinstance(extra, dict) else {}
    limit = max_tokens + 4000 if max_tokens else None  # she thinks before answering, and the thinking counts
    wrote = False
    try:
        async with aclosing(claude_api.turn(url, clean_key(p.api_key), model, messages, tools, limit, (p.options or {}).get("effort") or effort, extra)) as it:
            async for got in it:
                wrote = True
                yield got
    except anthropic.APIStatusError as e:
        if wrote or e.status_code not in (400, 404, 422) or "credit balance" in str(e).lower():
            raise
        logging.getLogger("claude").warning("Anthropic's own API refused the request (%s); using the compatible layer", error_detail(e))
        raise Layer from e


class Layer(Exception):
    """Anthropic's own API didn't take the request: try its OpenAI-compatible layer."""


async def stream_chat(p: Provider, model: str, messages: list[dict], max_tokens: Optional[int] = None, effort: str = "medium") -> AsyncIterator[str]:
    if native_claude(p, model):
        try:
            async with aclosing(_claude(p, model, messages, None, max_tokens, effort)) as it:
                async for kind, piece in it:
                    if kind == "text":
                        yield piece
            return
        except Layer:
            pass
    c = client_for(p)
    got, wrote, usage = False, 0, None
    try:
        stream = await create(c, p, model, messages=messages, stream=True, **await call_args(p, model, max_tokens))
        try:
            async for ev in stream:
                usage = getattr(ev, "usage", None) or usage
                if not ev.choices:
                    continue
                if ev.choices[0].finish_reason == "content_filter":
                    refusals.note()
                delta = ev.choices[0].delta
                if delta and delta.content:
                    got = True
                    wrote += len(delta.content)
                    yield delta.content
        finally:
            spend.count(model, usage, messages, None, wrote)
            await stream.close()  # the reader may stop early (a tool call in the text): close it here, not in the GC
        if got:
            return
    except Exception:
        if got:
            raise
    # Fallback for partially compatible endpoints without streaming
    resp = await create(c, p, model, messages=messages, **await call_args(p, model, max_tokens))
    spend.count(model, resp.usage, messages, None, len(resp.choices[0].message.content or ""))
    yield resp.choices[0].message.content or ""


def _calls(slots: dict) -> list[dict]:
    return [{"id": s["id"], "name": s["name"], "arguments": s["args"]} for _, s in sorted(slots.items()) if s["name"]]


async def stream_turn(p: Provider, model: str, messages: list[dict], tools: list[dict], max_tokens: Optional[int] = None, effort: str = "medium") -> AsyncIterator[tuple[str, object]]:
    """One model turn with native tools: yields ("text", piece) while it writes, ("calling", {name, path})
    when it starts a call and, at the end, ("calls", [{id, name, arguments}]) if it asked for tools. Errors before any output propagate,
    so the caller can fall back to the text protocol (endpoints/models without tool support)."""
    if native_claude(p, model):
        try:
            async with aclosing(_claude(p, model, messages, tools, max_tokens, effort)) as it:
                async for got in it:
                    yield got
            return
        except Layer:  # (no pictures in a tool's result there)
            messages = [{**m, "content": m["content"][0]["text"]} if m["role"] == "tool" and isinstance(m["content"], list) else m for m in messages]
    c = client_for(p)
    stream = await create(c, p, model, messages=messages, tools=tools, stream=True, **await call_args(p, model, max_tokens))
    slots: dict = {}
    wrote, usage = 0, None
    try:
        async for ev in stream:
            usage = getattr(ev, "usage", None) or usage
            if not ev.choices:
                continue
            if ev.choices[0].finish_reason == "content_filter":
                refusals.note()
            delta = ev.choices[0].delta
            if not delta:
                continue
            if delta.content:
                wrote += len(delta.content)
                yield "text", delta.content
            for tc in delta.tool_calls or []:
                # Some servers (Ollama) send whole calls without an index; others stream the arguments.
                key = tc.index if tc.index is not None else len(slots)
                s = slots.setdefault(key, {"id": "", "name": "", "args": ""})
                if tc.id:
                    s["id"] = tc.id
                if tc.function:
                    if tc.function.name and not s["name"]:
                        s["name"] = tc.function.name
                        yield "calling", {"name": s["name"], "path": ""}
                    if tc.function.arguments:
                        s["args"] += tc.function.arguments
                        if not s.get("path") and (path := claude_api.path_in(s["args"])):
                            s["path"] = path
                            yield "calling", {"name": s["name"], "path": path}
    finally:
        spend.count(model, usage, messages, tools, wrote + sum(len(x["args"]) + len(x["name"]) for x in slots.values()))
        await stream.close()  # the reader may stop early (a tool call in the text): close it here, not in the GC
    if slots:
        yield "calls", _calls(slots)


async def complete(p: Provider, model: str, messages: list[dict]) -> str:
    if native_claude(p, model):
        try:
            async with aclosing(_claude(p, model, messages, None, None, "medium")) as it:
                return "".join([piece async for kind, piece in it if kind == "text"])
        except Layer:
            pass
    resp = await create(client_for(p), p, model, messages=messages, **await call_args(p, model))
    return resp.choices[0].message.content or ""


async def embed(texts: list[str], cfg=None) -> Optional[list[list[float]]]:
    cfg = cfg or (await get_settings()).embedding
    if not cfg.enabled or not cfg.api_key:
        return None
    url = base_url(cfg.base_url)
    assert_public_url(url)
    c = AsyncOpenAI(base_url=url, api_key=clean_key(cfg.api_key), timeout=120, max_retries=2)
    out: list[list[float]] = []
    for i in range(0, len(texts), 32):
        resp = await c.embeddings.create(model=cfg.model, input=texts[i:i + 32])
        out.extend(d.embedding for d in resp.data)
    return out
