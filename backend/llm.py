import re
from typing import AsyncIterator, Optional

from fastapi import HTTPException
from openai import APIConnectionError, APIStatusError, APITimeoutError, AsyncOpenAI

from core import Provider, db, get_settings, oid
from netguard import assert_public_url

MODE_TASK = {"chat": "chat", "plan": "planner", "build": "coder", "workspace": "coder"}

PRESETS = [
    {"preset": "ollama", "name": "Ollama Cloud", "base_url": "https://ollama.com/v1", "models": ["gemma4:31b-cloud", "gpt-oss:120b", "kimi-k2.6", "deepseek-v4.1-flash"]},
    {"preset": "openai", "name": "OpenAI", "base_url": "https://api.openai.com/v1", "models": ["gpt-5.4-mini", "gpt-5.5"]},
    {"preset": "gemini", "name": "Gemini", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai/", "models": ["gemini-3-flash", "gemini-3.1-pro"]},
    {"preset": "claude", "name": "Claude", "base_url": "https://api.anthropic.com/v1/", "models": ["claude-sonnet-4-6", "claude-haiku-4-5"]},
    {"preset": "openrouter", "name": "OpenRouter", "base_url": "https://openrouter.ai/api/v1", "models": ["openrouter/auto"]},
    {"preset": "groq", "name": "Groq", "base_url": "https://api.groq.com/openai/v1", "models": ["llama-3.3-70b-versatile"]},
    {"preset": "venice", "name": "Venice", "base_url": "https://api.venice.ai/api/v1", "models": ["llama-3.3-70b"]},
    {"preset": "custom", "name": "Endpoint customizado", "base_url": "", "models": []},
]


def clean_key(key: str) -> str:
    """An API key as pasted on a phone often brings a space, a line break or an invisible character
    along; keys never have them, and with them the provider refuses the key."""
    return re.sub(r"[\s\u200b-\u200d\u2060\ufeff]", "", key or "")


def client_for(p: Provider) -> AsyncOpenAI:
    assert_public_url(p.base_url)
    return AsyncOpenAI(base_url=p.base_url.strip(), api_key=clean_key(p.api_key) or "none", timeout=180, max_retries=2)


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
    if isinstance(e, (APIConnectionError, APITimeoutError)) or status in (408, 409, 425, 429, 500, 502, 503, 504):
        return "transient"
    if isinstance(e, APIStatusError) and status in (400, 404, 422, 501) and any(k in text for k in ("tool", "function")):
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
    from provider_options import kind_of, request_extras
    args = await sampling(p, model)
    extra, max_tokens = request_extras(kind_of(p.preset, p.base_url), p.options or {}, p.extra_json or "", max_tokens)
    if extra:
        args["extra_body"] = extra
    if max_tokens:
        args["max_tokens"] = max_tokens
    return args


async def resolve(task: str) -> tuple[Provider, str]:
    s = await get_settings()
    target = s.routing.get(task) or s.routing.get("chat")
    if not target or not target.provider_id:
        raise HTTPException(400, f"Nenhum provider configurado para a tarefa '{task}'")
    p = Provider.from_mongo(await db.providers.find_one({"_id": oid(target.provider_id)}))
    if not p:
        raise HTTPException(400, f"Provider da tarefa '{task}' não existe mais")
    return p, target.model or (p.models[0] if p.models else "")


async def stream_chat(p: Provider, model: str, messages: list[dict], max_tokens: Optional[int] = None) -> AsyncIterator[str]:
    c = client_for(p)
    got = False
    try:
        stream = await c.chat.completions.create(model=model, messages=messages, stream=True, **await call_args(p, model, max_tokens))
        try:
            async for ev in stream:
                if not ev.choices:
                    continue
                delta = ev.choices[0].delta
                if delta and delta.content:
                    got = True
                    yield delta.content
        finally:
            await stream.close()  # the reader may stop early (a tool call in the text): close it here, not in the GC
        if got:
            return
    except Exception:
        if got:
            raise
    # Fallback for partially compatible endpoints without streaming
    resp = await c.chat.completions.create(model=model, messages=messages, **await call_args(p, model, max_tokens))
    yield resp.choices[0].message.content or ""


def _calls(slots: dict) -> list[dict]:
    return [{"id": s["id"], "name": s["name"], "arguments": s["args"]} for _, s in sorted(slots.items()) if s["name"]]


async def stream_turn(p: Provider, model: str, messages: list[dict], tools: list[dict], max_tokens: Optional[int] = None) -> AsyncIterator[tuple[str, object]]:
    """One model turn with native tools: yields ("text", piece) while it writes and, at the end,
    ("calls", [{id, name, arguments}]) if it asked for tools. Errors before any output propagate,
    so the caller can fall back to the text protocol (endpoints/models without tool support)."""
    c = client_for(p)
    stream = await c.chat.completions.create(model=model, messages=messages, tools=tools, stream=True, **await call_args(p, model, max_tokens))
    slots: dict = {}
    try:
        async for ev in stream:
            if not ev.choices:
                continue
            delta = ev.choices[0].delta
            if not delta:
                continue
            if delta.content:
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
                    if tc.function.arguments:
                        s["args"] += tc.function.arguments
    finally:
        await stream.close()  # the reader may stop early (a tool call in the text): close it here, not in the GC
    if slots:
        yield "calls", _calls(slots)


async def complete(p: Provider, model: str, messages: list[dict]) -> str:
    resp = await client_for(p).chat.completions.create(model=model, messages=messages, **await call_args(p, model))
    return resp.choices[0].message.content or ""


async def embed(texts: list[str], cfg=None) -> Optional[list[list[float]]]:
    cfg = cfg or (await get_settings()).embedding
    if not cfg.enabled or not cfg.api_key:
        return None
    assert_public_url(cfg.base_url)
    c = AsyncOpenAI(base_url=cfg.base_url, api_key=cfg.api_key, timeout=120, max_retries=2)
    out: list[list[float]] = []
    for i in range(0, len(texts), 32):
        resp = await c.embeddings.create(model=cfg.model, input=texts[i:i + 32])
        out.extend(d.embedding for d in resp.data)
    return out
