"""How each model works with tools: natively (the API's function calling) or by writing the call
in the text, and in which "language" (Claude's XML, or ```tool_code```).

The mode of a model is, in order: what the user chose for it (Ajustes → Roteamento → ⚙ →
Ferramentas), what was detected for it (Settings.model_caps: the provider's model list says so, as
Venice's supportsFunctionCalling and OpenRouter's supported_parameters do, or "Testar capacidades"
asked the model to call a tool and saw a native call come back, or a native call failed mid-chat),
else the global setting (Sandbox → protocolo: auto/native/text).
"""
from typing import Optional

from core import Provider, db, get_settings, now_iso
from llm import params_key

PING = {"type": "function", "function": {"name": "ping", "description": "Responde pong. Use quando pedirem.",
                                         "parameters": {"type": "object", "properties": {}, "required": []}}}


def family(model: str) -> str:
    """The way this model writes a call when it writes one in text."""
    m = (model or "").lower()
    if "claude" in m or "sonnet" in m or "opus" in m or "haiku" in m:
        return "claude"
    return "code"


async def chosen(p: Provider, model: str) -> Optional[str]:
    """What the user chose for this model in the ⚙ ('native' / 'text'), if anything."""
    s = await get_settings()
    cfg = s.model_params.get(params_key(p.id or "", model))
    return cfg.tools_mode if cfg and cfg.tools_mode in ("native", "text") else None


async def mode_for(p: Provider, model: str) -> str:
    """'native', 'text' or 'auto' (try native, fall back to text if the endpoint refuses)."""
    s = await get_settings()
    key = params_key(p.id or "", model)
    chosen = (s.model_params.get(key).tools_mode if s.model_params.get(key) else None) or "auto"
    if chosen in ("native", "text"):
        return chosen
    found = (s.model_caps.get(key) or {}).get("native_tools")
    if found is True:
        return "native"
    if found is False:
        return "text"
    return s.tools.protocol if s.tools.protocol in ("native", "text") else "auto"


def from_listing(m) -> Optional[bool]:
    """Whether a model of a provider's /models list takes native tools, when the list says so."""
    extra = getattr(m, "model_extra", None) or {}
    spec = extra.get("model_spec") or {}
    caps = spec.get("capabilities") if isinstance(spec, dict) else None
    if isinstance(caps, dict) and "supportsFunctionCalling" in caps:  # Venice
        return bool(caps["supportsFunctionCalling"])
    params = extra.get("supported_parameters")
    if isinstance(params, list):  # OpenRouter
        return "tools" in params
    return None


async def remember(provider_id: str, found: dict[str, Optional[bool]], source: str) -> None:
    """Saves what was found ({model: True/False}); unknown ones (None) are left as they were."""
    found = {m: v for m, v in found.items() if v is not None}
    if not found:
        return
    s = await get_settings()
    caps = dict(s.model_caps)
    for model, native in found.items():
        caps[params_key(provider_id, model)] = {"native_tools": native, "source": source, "at": now_iso()}
    await db.settings.update_one({"key": "global"}, {"$set": {"model_caps": caps}}, upsert=True)
