from typing import AsyncIterator, Optional

from fastapi import HTTPException
from openai import AsyncOpenAI

from core import Provider, db, get_settings, oid
from netguard import assert_public_url

MODE_TASK = {"chat": "chat", "plan": "planner", "build": "coder", "workspace": "coder"}

PRESETS = [
    {"preset": "ollama", "name": "Ollama Cloud", "base_url": "https://ollama.com/v1", "models": ["gemma4:31b-cloud", "gpt-oss:120b", "kimi-k2.6", "deepseek-v4.1-flash"]},
    {"preset": "openai", "name": "OpenAI", "base_url": "https://api.openai.com/v1", "models": ["gpt-5.4-mini", "gpt-5.5"]},
    {"preset": "gemini", "name": "Gemini", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai/", "models": ["gemini-3-flash", "gemini-3.1-pro"]},
    {"preset": "claude", "name": "Claude", "base_url": "https://api.anthropic.com/v1/", "models": ["claude-sonnet-4-6", "claude-haiku-4-5"]},
    {"preset": "custom", "name": "Endpoint customizado", "base_url": "http://localhost:11434/v1", "models": []},
]


def client_for(p: Provider) -> AsyncOpenAI:
    assert_public_url(p.base_url)
    return AsyncOpenAI(base_url=p.base_url, api_key=p.api_key or "none", timeout=180, max_retries=1)


async def resolve(task: str) -> tuple[Provider, str]:
    s = await get_settings()
    target = s.routing.get(task) or s.routing.get("chat")
    if not target or not target.provider_id:
        raise HTTPException(400, f"Nenhum provider configurado para a tarefa '{task}'")
    p = Provider.from_mongo(await db.providers.find_one({"_id": oid(target.provider_id)}))
    if not p:
        raise HTTPException(400, f"Provider da tarefa '{task}' não existe mais")
    return p, target.model or (p.models[0] if p.models else "")


async def stream_chat(p: Provider, model: str, messages: list[dict]) -> AsyncIterator[str]:
    c = client_for(p)
    got = False
    try:
        stream = await c.chat.completions.create(model=model, messages=messages, stream=True)
        async for ev in stream:
            if not ev.choices:
                continue
            delta = ev.choices[0].delta
            if delta and delta.content:
                got = True
                yield delta.content
        if got:
            return
    except Exception:
        if got:
            raise
    # Fallback for partially compatible endpoints without streaming
    resp = await c.chat.completions.create(model=model, messages=messages)
    yield resp.choices[0].message.content or ""


async def complete(p: Provider, model: str, messages: list[dict]) -> str:
    resp = await client_for(p).chat.completions.create(model=model, messages=messages)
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
