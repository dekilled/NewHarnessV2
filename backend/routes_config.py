import time
from typing import Optional

import local_voice
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, ValidationError

from core import SECRET_CONFIGS, EmbeddingConfig, ImageGenConfig, Provider, RouteTarget, Sampling, Settings, ToolsConfig, VoiceConfig, audit, db, enc, get_settings, oid
from netguard import assert_provider_url, assert_public_url
from llm import PRESETS, base_url, call_args, clean_key, client_for, create, embed, list_models, refused, why_failed
import tool_modes
import provider_options
from workspace_runtime import PROFILES
import tools as lumna_tools
import nsfw_profile

router = APIRouter(prefix="/api")


class ProviderIn(BaseModel):
    name: str
    preset: str = "custom"
    base_url: str
    api_key: Optional[str] = None
    models: list[str] = []
    options: Optional[dict] = None  # provider_options.py; None = keep what is stored
    extra_json: Optional[str] = None


class SettingsIn(BaseModel):
    routing: Optional[dict[str, RouteTarget]] = None
    model_params: Optional[dict[str, Sampling]] = None
    embedding: Optional[dict] = None
    image_gen: Optional[dict] = None
    voice: Optional[dict] = None
    tools: Optional[dict] = None
    personality: Optional[str] = None
    personality_sfw: Optional[str] = None
    system_prompt_sfw: Optional[str] = None
    emma_photo: Optional[str] = Field(default=None, max_length=700_000, pattern=r"^(data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+)?$")
    nsfw_on_start: Optional[bool] = None
    system_prompt: Optional[str] = None
    sandbox_profile: Optional[str] = None
    duo: Optional[bool] = None
    agents: Optional[bool] = None
    agents_quiet: Optional[bool] = None


def public_settings(s: Settings) -> dict:
    d = s.out()
    for name in SECRET_CONFIGS:
        k = d[name].pop("api_key")
        d[name]["has_key"] = bool(k)
        d[name]["api_key_masked"] = f"••••{k[-4:]}" if k else ""
    # Can the server speak / hear (Fish with its key, or the local engines on the PC)?
    v = d["voice"]
    v["server_tts"] = local_voice.engine_ready(v.get("tts_engine", ""), "tts") or (v.get("tts_engine") != "local" and v["has_key"])
    v["server_stt"] = local_voice.engine_ready(v.get("stt_engine", ""), "stt") or (v.get("stt_engine") != "local" and v["has_key"])
    return d


def merged(current, patch: dict, cls):
    """current config updated with the known fields of patch (an empty api_key keeps the stored one)."""
    e = current.model_dump()
    for k, v in patch.items():
        if k == "api_key":
            v = clean_key(v)
            if not v:
                continue
        if k in e:
            e[k] = v
    try:
        return cls(**e)
    except ValidationError as err:
        raise HTTPException(400, f"Configuração inválida: {err.errors()[0]['msg']}")


@router.get("/providers/options-schema")
async def provider_options_schema():
    return provider_options.schema()


@router.get("/providers/presets")
async def presets():
    return PRESETS


@router.get("/providers")
async def list_providers():
    docs = await db.providers.find().sort("created_at", 1).to_list(100)
    return [Provider.from_mongo(d).public() for d in docs]


@router.post("/providers")
async def create_provider(body: ProviderIn):
    body.base_url = base_url(body.base_url)
    assert_provider_url(body.base_url)
    opts, extra = provider_options.clean(provider_options.kind_of(body.preset, body.base_url), body.options or {}, body.extra_json or "")
    p = Provider(**body.model_dump(exclude={"api_key", "options", "extra_json"}), api_key=clean_key(body.api_key or ""), options=opts, extra_json=extra)
    res = await db.providers.insert_one(p.to_mongo())
    p.id = str(res.inserted_id)
    await audit("config", f"Provider criado: {p.name}")
    return p.public()


@router.patch("/providers/{pid}")
async def update_provider(pid: str, body: ProviderIn):
    body.base_url = base_url(body.base_url)
    assert_provider_url(body.base_url)
    upd = body.model_dump(exclude={"api_key", "options", "extra_json"})
    if body.options is not None or body.extra_json is not None:
        cur = await _provider(pid)
        upd["options"], upd["extra_json"] = provider_options.clean(provider_options.kind_of(body.preset, body.base_url),
                                                                  cur.options if body.options is None else body.options,
                                                                  cur.extra_json if body.extra_json is None else body.extra_json)
    if clean_key(body.api_key or ""):
        upd["api_key"] = enc(clean_key(body.api_key))
    await db.providers.update_one({"_id": oid(pid)}, {"$set": upd})
    await audit("config", f"Provider atualizado: {body.name}")
    return Provider.from_mongo(await db.providers.find_one({"_id": oid(pid)})).public()


@router.delete("/providers/{pid}")
async def delete_provider(pid: str):
    await db.providers.delete_one({"_id": oid(pid)})
    return {"ok": True}


async def _provider(pid: str) -> Provider:
    p = Provider.from_mongo(await db.providers.find_one({"_id": oid(pid)}))
    if not p:
        raise HTTPException(404, "Provider não encontrado")
    return p


@router.get("/providers/{pid}/models")
async def provider_models(pid: str):
    p = await _provider(pid)
    try:
        found = await list_models(p)
        # Venice and OpenRouter say which models take native tools: remembered for each (tool_modes.py).
        await tool_modes.remember(p.id or "", {m.id: tool_modes.from_listing(m) for m in found}, "lista de modelos")
        return {"ok": True, "models": sorted(m.id for m in found)}
    except Exception as e:
        return {"ok": False, "models": p.models, "error": refused(e, p.name) or str(e)[:300]}


class TestIn(BaseModel):
    model: str


@router.post("/providers/{pid}/test")
async def test_provider(pid: str, body: TestIn):
    p = await _provider(pid)
    c = client_for(p)
    report = {"model": body.model}
    t = time.monotonic()
    try:
        r = await create(c, p, body.model, messages=[{"role": "user", "content": "Responda apenas: ok"}], **await call_args(p, body.model))
        report.update(chat=True, latency_ms=int((time.monotonic() - t) * 1000), reply=(r.choices[0].message.content or "")[:80])
    except Exception as e:
        return {**report, "chat": False, "error": refused(e, p.name) or str(e)[:300]}
    try:
        stream = await create(c, p, body.model, messages=[{"role": "user", "content": "diga oi"}], stream=True)
        async for _ in stream:
            break
        report["streaming"] = True
    except Exception:
        report["streaming"] = False
    try:
        r = await create(c, p, body.model, messages=[{"role": "user", "content": 'Retorne o JSON {"ok": true}'}], response_format={"type": "json_object"})
        report["json_mode"] = "ok" in (r.choices[0].message.content or "")
    except Exception:
        report["json_mode"] = False
    # Native tools: ask it to call "ping" and see whether a real call comes back (tool_modes.py).
    try:
        r = await create(c, p, body.model, tools=[tool_modes.PING], **await call_args(p, body.model),
                                            messages=[{"role": "user", "content": "Chame a ferramenta ping agora, sem escrever nada."}])
        report["tools"] = bool(r.choices[0].message.tool_calls)
    except Exception as e:
        report["tools"] = False if why_failed(e) in ("unsupported", "bad_call") else None  # another error says nothing about tools
    await tool_modes.remember(p.id or "", {body.model: report["tools"]}, "teste")
    return report


@router.get("/settings")
async def read_settings():
    # In the SFW profile the NSFW personality and guidelines never leave the server (someone may be
    # looking at the screen); the page edits only the current profile's (nsfw_profile.py).
    return nsfw_profile.mask(public_settings(await get_settings()), await nsfw_profile.nsfw())


@router.put("/settings")
async def write_settings(body: SettingsIn):
    s = await get_settings()
    if body.routing is not None:
        s.routing = body.routing
    if body.model_params is not None:
        # Only what says something is kept (an all-empty entry is the provider's default anyway).
        s.model_params = {k[:300]: v for k, v in body.model_params.items() if "::" in k and any(x is not None for x in v.model_dump().values())}
    if body.embedding is not None:
        s.embedding = merged(s.embedding, body.embedding, EmbeddingConfig)
        s.embedding.base_url = base_url(s.embedding.base_url)
        assert_public_url(s.embedding.base_url)
    if body.image_gen is not None:
        s.image_gen = merged(s.image_gen, body.image_gen, ImageGenConfig)
        s.image_gen.base_url = base_url(s.image_gen.base_url)
        assert_public_url(s.image_gen.base_url)
    if body.voice is not None:
        s.voice = merged(s.voice, body.voice, VoiceConfig)
    if body.tools is not None:
        s.tools = merged(s.tools, body.tools, ToolsConfig)
        s.tools.max_steps = max(5, min(200, s.tools.max_steps))
        s.tools.max_cost = max(0.0, min(500.0, s.tools.max_cost))
        s.tools.app_hours = max(0.0, min(72.0, s.tools.app_hours))
        if s.tools.protocol not in ("auto", "native", "text"):
            raise HTTPException(400, "Protocolo de ferramentas inválido")
        s.tools.permissions = {k: v for k, v in s.tools.permissions.items() if k in lumna_tools.REGISTRY}
        if any(v not in lumna_tools.PERMISSIONS for v in s.tools.permissions.values()):
            raise HTTPException(400, "Permissão inválida (auto, ask ou off)")
    if body.personality is not None:
        s.personality = body.personality
    if body.personality_sfw is not None:
        s.personality_sfw = body.personality_sfw
    if body.system_prompt_sfw is not None:
        s.system_prompt_sfw = body.system_prompt_sfw
    if body.emma_photo is not None:
        s.emma_photo = body.emma_photo
    if body.nsfw_on_start is not None:
        s.nsfw_on_start = body.nsfw_on_start
    if body.system_prompt is not None:
        s.system_prompt = body.system_prompt
    if body.duo is not None:
        s.duo = body.duo
    if body.agents is not None:
        s.agents = body.agents
    if body.agents_quiet is not None:
        s.agents_quiet = body.agents_quiet
    if body.sandbox_profile is not None:
        prof = PROFILES.get(body.sandbox_profile)
        if not prof or not prof["enabled"]:
            raise HTTPException(400, "Perfil de sandbox indisponível no V1")
        s.sandbox_profile = body.sandbox_profile
    data = s.to_mongo()
    data.pop("_id", None)
    await db.settings.update_one({"key": "global"}, {"$set": data}, upsert=True)
    await audit("config", "Configurações atualizadas")
    return nsfw_profile.mask(public_settings(s), await nsfw_profile.nsfw())


@router.post("/settings/embedding/test")
async def test_embedding():
    cfg = (await get_settings()).embedding
    if not cfg.api_key:
        return {"ok": False, "error": "Sem API key de embeddings"}
    try:
        v = await embed(["teste de embedding"], EmbeddingConfig(**{**cfg.model_dump(), "enabled": True}))
        return {"ok": True, "dimensions": len(v[0])}
    except Exception as e:
        return {"ok": False, "error": str(e)[:300]}


@router.get("/tools")
async def tool_list():
    return lumna_tools.describe()


@router.get("/sandbox/profiles")
async def sandbox_profiles():
    import isolated_shell
    shell = await isolated_shell.status()  # Full's terminal: isolated (Docker/bubblewrap) or the Build list
    return [{"key": k, **{kk: vv for kk, vv in v.items()}, **({"shell": shell} if k == "full" else {})} for k, v in PROFILES.items()]


@router.get("/audit")
async def audit_logs(project_id: Optional[str] = None, limit: int = 100):
    q = {"project_id": project_id} if project_id else {}
    docs = await db.audit_logs.find(q).sort("created_at", -1).to_list(min(limit, 500))
    for d in docs:
        d["id"] = str(d.pop("_id"))
    return docs
