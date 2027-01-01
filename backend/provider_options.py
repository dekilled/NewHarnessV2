"""Provider-specific options (Ajustes → Providers → "Configurações do provedor").

Each provider takes its own extra fields on an OpenAI-compatible request: Venice's
`venice_parameters`, Gemini's `extra_body.google`, Claude's `thinking`, OpenRouter's extra
samplers, reasoning effort for the reasoning models. FIELDS says, per kind of provider, which
options the settings screen shows and where each one goes in the request body; `extra_json`
(any provider) is merged last, for anything not on the screen. An option left empty is not sent.

Sources (checked when this was written): docs.venice.ai (chat completions), ai.google.dev
(OpenAI compatibility; safety_settings through it is reported as rejected by some accounts, so
"Testar" tells), console.groq.com/docs/reasoning, openrouter.ai/docs (parameters),
platform.claude.com (OpenAI SDK compatibility), docs.ollama.com (OpenAI compatibility).
"""
import json
from typing import Any, Optional
from urllib.parse import urlparse

from fastapi import HTTPException

EFFORT = ["none", "minimal", "low", "medium", "high"]
SAFETY_CATEGORIES = [
    ("HARM_CATEGORY_HARASSMENT", "Assédio"),
    ("HARM_CATEGORY_HATE_SPEECH", "Discurso de ódio"),
    ("HARM_CATEGORY_SEXUALLY_EXPLICIT", "Conteúdo sexual"),
    ("HARM_CATEGORY_DANGEROUS_CONTENT", "Conteúdo perigoso"),
    ("HARM_CATEGORY_CIVIC_INTEGRITY", "Integridade cívica"),
]
SAFETY_LEVELS = ["OFF", "BLOCK_NONE", "BLOCK_ONLY_HIGH", "BLOCK_MEDIUM_AND_ABOVE", "BLOCK_LOW_AND_ABOVE"]


def _f(key, label, kind, where, hint="", choices=None, minimum=None, maximum=None, default_label="padrão do provedor"):
    return {"key": key, "label": label, "kind": kind, "where": where, "hint": hint, "choices": choices or [],
            "min": minimum, "max": maximum, "default_label": default_label}


SAMPLERS = [
    _f("top_k", "top_k", "int", "body", "só as K palavras mais prováveis", minimum=0, maximum=1000),
    _f("min_p", "min_p", "float", "body", "corta palavras muito menos prováveis que a melhor", minimum=0, maximum=1),
    _f("repetition_penalty", "repetition_penalty", "float", "body", "evita repetir (1 = desligado)", minimum=0, maximum=2),
]

FIELDS: dict[str, list[dict]] = {
    "venice": [
        _f("include_venice_system_prompt", "System prompt do Venice", "bool", "venice",
           "o Venice junta o prompt dele (\"sem censura\") ao seu; desligado, fica só o seu", default_label="ligado (padrão)"),
        _f("disable_thinking", "Desligar o raciocínio", "bool", "venice", "nos modelos que pensam antes de responder", default_label="desligado (padrão)"),
        _f("strip_thinking_response", "Esconder o raciocínio", "bool", "venice", "tira o <think> da resposta", default_label="desligado (padrão)"),
        _f("enable_web_search", "Busca na web do Venice", "enum", "venice", "", choices=["off", "auto", "on"]),
        _f("character_slug", "Personagem do Venice", "text", "venice", "o slug de um personagem público do Venice"),
        *SAMPLERS,
    ],
    "gemini": [
        _f("reasoning_effort", "Raciocínio", "enum", "body", "quanto o modelo pensa (nos 2.5 Pro e 3 não desliga)", choices=["none", "low", "medium", "high"]),
        *[_f(f"safety:{cat}", label, "enum", "google_safety", "filtro de segurança do Google", choices=SAFETY_LEVELS) for cat, label in SAFETY_CATEGORIES],
    ],
    "groq": [
        _f("reasoning_effort", "Raciocínio", "enum", "body", "gpt-oss: low/medium/high · qwen3: none/default", choices=["none", "default", "low", "medium", "high"]),
        _f("reasoning_format", "Como mostrar o raciocínio", "enum", "body", "hidden esconde, parsed separa num campo", choices=["hidden", "raw", "parsed"]),
    ],
    "openrouter": [
        _f("reasoning_effort", "Raciocínio", "enum", "body", "o OpenRouter repassa ao modelo que aceita", choices=EFFORT + ["xhigh"]),
        *SAMPLERS,
    ],
    "openai": [
        _f("reasoning_effort", "Raciocínio", "enum", "body", "só nos modelos que raciocinam (gpt-5, o-series)", choices=EFFORT),
        _f("verbosity", "Tamanho das respostas", "enum", "body", "gpt-5: low/medium/high", choices=["low", "medium", "high"]),
    ],
    "claude": [
        _f("effort", "Esforço", "enum", "claude_effort", "quanto ela pensa antes de responder; mais esforço gasta mais", choices=["low", "medium", "high", "xhigh", "max"],
           default_label="automático (alto ao trabalhar, médio na conversa)"),
        _f("thinking_budget", "Orçamento de raciocínio (tokens)", "int", "claude_thinking",
           "só nos Claude antes do 4.7, que não têm o esforço; mínimo 1024 (o app aumenta o limite da resposta junto)", minimum=1024, maximum=64000),
    ],
    "ollama": [
        _f("reasoning_effort", "Raciocínio", "enum", "body", "funciona no gpt-oss; outros modelos podem ignorar", choices=["none", "low", "medium", "high"]),
    ],
}
HOSTS = {"venice.ai": "venice", "generativelanguage.googleapis.com": "gemini", "groq.com": "groq", "openrouter.ai": "openrouter",
         "openai.com": "openai", "anthropic.com": "claude", "ollama.com": "ollama"}


def kind_of(preset: str, base_url: str) -> str:
    """The provider's kind: the host it points to (an address can be changed after the preset was picked), else its preset."""
    host = (urlparse((base_url or "").strip()).hostname or "").lower()
    return next((k for h, k in HOSTS.items() if host == h or host.endswith("." + h)), preset if preset in FIELDS else "custom")


def _coerce(field: dict, value: Any) -> Any:
    if value is None or value == "":
        return None
    kind = field["kind"]
    try:
        if kind == "bool":
            return bool(value)
        if kind in ("int", "float"):
            n = int(value) if kind == "int" else float(value)
            if (field["min"] is not None and n < field["min"]) or (field["max"] is not None and n > field["max"]):
                raise ValueError
            return n
        if kind == "enum":
            if value not in field["choices"]:
                raise ValueError
            return value
        return str(value).strip()[:200] or None
    except (TypeError, ValueError):
        raise HTTPException(422, f"Valor inválido para {field['label']}: {value!r}")


def clean(kind: str, options: dict, extra_json: str) -> tuple[dict, str]:
    """The options kept for this kind of provider (unknown keys and empty values dropped), and the
    extra JSON checked to be an object."""
    by_key = {f["key"]: f for f in FIELDS.get(kind, [])}
    out = {}
    for k, v in (options or {}).items():
        if k in by_key and (c := _coerce(by_key[k], v)) is not None:
            out[k] = c
    extra_json = (extra_json or "").strip()
    if extra_json:
        try:
            parsed = json.loads(extra_json)
        except json.JSONDecodeError as e:
            raise HTTPException(422, f"JSON extra inválido: {e.msg} (linha {e.lineno})")
        if not isinstance(parsed, dict):
            raise HTTPException(422, "O JSON extra precisa ser um objeto: { \"chave\": valor }")
    return out, extra_json[:4000]


def _merge(a: dict, b: dict) -> dict:
    out = dict(a)
    for k, v in b.items():
        out[k] = _merge(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def request_extras(kind: str, options: dict, extra_json: str, max_tokens: Optional[int]) -> tuple[dict, Optional[int]]:
    """(extra_body for the request, max_tokens to use). Everything goes in extra_body: the OpenAI SDK
    only takes its own keyword arguments, and extra_body is merged into the JSON it sends."""
    by_key = {f["key"]: f for f in FIELDS.get(kind, [])}
    body: dict = {}
    for k, v in (options or {}).items():
        f = by_key.get(k)
        if not f or v is None:
            continue
        where = f["where"]
        if where == "body":
            body[k] = v
        elif where == "venice":
            body.setdefault("venice_parameters", {})[k] = v
        elif where == "google_safety":
            # Gemini through its OpenAI layer: the Gemini-only fields go in extra_body.google.
            body.setdefault("extra_body", {}).setdefault("google", {}).setdefault("safety_settings", []).append(
                {"category": k.split(":", 1)[1], "threshold": v})
        elif where == "claude_thinking":
            body["thinking"] = {"type": "enabled", "budget_tokens": int(v)}
            # Claude wants max_tokens above the thinking budget.
            if not max_tokens or max_tokens <= int(v):
                max_tokens = int(v) + 8000
    if extra_json:
        try:
            body = _merge(body, json.loads(extra_json))
        except (json.JSONDecodeError, TypeError):
            pass
    return body, max_tokens


def schema() -> dict:
    """For the settings screen: the options of each kind of provider."""
    return {"fields": FIELDS, "safety_levels": SAFETY_LEVELS}
