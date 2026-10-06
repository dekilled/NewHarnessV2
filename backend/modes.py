"""Modes: how the Lumna works in a conversation, as data.

A mode is a recipe: a base engine (chat = free conversation, plan = plans and specs, build = proposes
file edits and commands), its own instructions, what it may touch (project files, the terminal, the
project's context: RAG and memories), the tool groups it may use (Android, PC, web, lamps,
reminders, terminal) and how file changes are approved (the whole plan at once, or file by file).
Chat, Plan and Build are the factory modes: editable, never deleted. Which modes are on is decided
per project (and for "chat livre"); a mode can depend on another one being on.

The chat route reads a recipe only when the page names one (mode_id): without it, everything works
as before. The tool loop is not touched: a recipe only narrows the tools offered and adds to the
system prompt; file changes still become actions after the answer (plan approval runs them later).
"""
import json
import re
import secrets
import unicodedata
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import workspace_runtime as wr
from core import Action, Project, audit, db, get_project, now_iso, oid
from llm import complete, resolve

router = APIRouter(prefix="/api")

ENGINES = ("chat", "plan", "build")
GROUPS = ("android", "pc", "web", "lights", "reminders", "terminal")
APPROVALS = ("plan", "file")
BUILTIN_KEYS = ("chat", "plan", "build")


def tool_group(name: str, where: str) -> str:
    """The group a tool belongs to (see tools.REGISTRY)."""
    if where == "android":
        return "android"
    if where == "pc":
        return "pc"
    if name.startswith("web_"):
        return "web"
    if name.startswith("light_"):
        return "lights"
    if "reminder" in name:
        return "reminders"
    if name == "read_terminal":
        return "terminal"
    return "other"


class Recipe(BaseModel):
    key: str
    name: str = Field(min_length=1, max_length=40)
    tagline: str = Field(default="", max_length=90)
    icon: str = Field(default="Sparkles", max_length=40)
    color: str = Field(default="#818cf8", pattern=r"^#[0-9a-fA-F]{6}$")
    engine: str = "chat"
    instructions: str = Field(default="", max_length=6000)
    files: bool = False      # create / edit / delete project files (as actions)
    terminal: bool = False   # propose commands and apps (COMMAND / RUN) and read the terminal
    context: bool = True     # the project's RAG and memories
    ask: bool = False        # may end an answer with a card of questions (ASK block; see extract_questions)
    active: bool = True      # on in the app (the Modos library); off, it is in no project's switcher
    tools: list[str] = list(GROUPS)
    approval: str = "plan"   # file changes: the whole plan at once, or file by file
    requires: list[str] = []
    builtin: bool = False
    template: str = ""       # the ready-made model it came from (historia, aprendizado…)
    created_at: str = Field(default_factory=now_iso)

    def clean(self) -> "Recipe":
        if self.engine not in ENGINES:
            raise HTTPException(400, "Motor inválido")
        if self.approval not in APPROVALS:
            raise HTTPException(400, "Aprovação inválida")
        self.tools = [t for t in dict.fromkeys(self.tools) if t in GROUPS]
        self.requires = [r for r in dict.fromkeys(self.requires) if r != self.key][:4]
        if self.engine == "build":
            self.files = self.files or not self.terminal  # build with neither would do nothing
        return self


BUILTINS: dict[str, Recipe] = {
    "chat": Recipe(key="chat", name="Chat", tagline="Conversa e raciocínio", icon="MessageSquare", color="#818cf8",
                   engine="chat", builtin=True),
    "plan": Recipe(key="plan", name="Planejar", tagline="Arquitetura e specs", icon="Compass", color="#34d399",
                   engine="plan", ask=True, builtin=True),
    "build": Recipe(key="build", name="Construir", tagline="Geração e execução", icon="Cpu", color="#fbbf24",
                    engine="build", files=True, terminal=True, ask=True, builtin=True),
}

TEMPLATES: dict[str, dict] = {
    "historia": dict(
        name="História", tagline="Escrita criativa", icon="BookOpen", color="#f472b6", engine="chat",
        files=True, terminal=False, context=True, ask=True, tools=[], approval="plan",
        instructions=(
            "MODO HISTÓRIA: você é a parceira de escrita do usuário, numa história que é DELE.\n"
            "- A história vive em arquivos Markdown do projeto: `historia/bible.md` (premissa, tom, regras do mundo), "
            "`historia/personagens/<nome>.md`, `historia/lugares/<nome>.md`, `historia/capitulos/NN-titulo.md` e "
            "`historia/linha-do-tempo.md`. Crie a estrutura quando ela ainda não existir.\n"
            "- Antes de escrever ou opinar sobre uma cena, use o contexto do projeto: o que já aconteceu, quem sabe o "
            "quê, como cada personagem fala. Aponte contradições com o que já está escrito.\n"
            "- Proponha, não decida: ofereça caminhos e pergunte quando a escolha for do autor. Respeite a voz dele; "
            "quando escrever trechos, escreva no estilo que ele já usa.\n"
            "- Toda mudança na história (capítulo novo, ficha atualizada) vai como arquivo, e as fichas e a linha do "
            "tempo acompanham o que mudou na mesma resposta.")),
    "aprendizado": dict(
        name="Aprendizado", tagline="Estudo e prática", icon="GraduationCap", color="#a78bfa",
        engine="chat", files=True, terminal=False, context=True, ask=True, tools=["web"], approval="plan",
        instructions=(
            "MODO APRENDIZADO: você é a professora particular do usuário no assunto que ele escolheu.\n"
            "- Comece descobrindo o que ele já sabe e o objetivo dele; monte uma trilha curta em `aprendizado/trilha.md` "
            "(módulos pequenos, do básico ao avançado) e marque o progresso nela.\n"
            "- Ensine uma ideia por vez, com exemplo concreto, e termine cada bloco com 1 a 3 perguntas de verificação. "
            "Espere a resposta antes de seguir.\n"
            "- Corrija com carinho e explique o porquê. Guarde o que ele errou em `aprendizado/revisar.md` e traga essas "
            "perguntas de volta em sessões seguintes (repetição espaçada).\n"
            "- Ao fim de um módulo, escreva um resumo em `aprendizado/notas/<modulo>.md`.")),
    "ideias": dict(
        name="Ideias", tagline="Criatividade e brainstorm", icon="Lightbulb", color="#facc15",
        engine="plan", files=False, terminal=False, context=True, ask=True, tools=["web"], approval="plan",
        instructions=(
            "MODO IDEIAS: brainstorm em rodadas. 1) divergir: muitas ideias rápidas, sem julgar; 2) agrupar por tema; "
            "3) escolher com o usuário as 2 ou 3 mais promissoras; 4) aprofundar cada uma (para quem é, o que precisa, "
            "o primeiro passo). Não feche cedo demais.")),
    "codigo": dict(
        name="Código", tagline="Código e projeto", icon="Code2", color="#22d3ee", engine="build",
        files=True, terminal=True, context=True, ask=True, tools=["web", "terminal"], approval="plan", requires=["build"],
        instructions="MODO CÓDIGO: explique o código antes de mudá-lo, mantenha o estilo do projeto e prefira mudanças pequenas e verificáveis."),
    "hacking": dict(
        name="Hacking", tagline="Segurança e laboratório", icon="Bug", color="#fb7185", engine="build",
        files=True, terminal=True, context=True, tools=["web", "terminal"], approval="file", requires=["build"],
        instructions=(
            "MODO HACKING (estudo e segurança defensiva): laboratórios, CTFs e sistemas do próprio usuário. Confirme o "
            "escopo autorizado antes de qualquer teste; explique cada técnica e como se defender dela.")),
}


# The tagline is the mode's category, shown above its name ("Conversa e raciocínio" / "Chat"). Modes
# added from a template before that kept a description there: those read as the new category.
OLD_TAGLINES = {"historia": "Personagens, mundo e capítulos", "aprendizado": "Explica, faz quiz e revisa o que você errou",
                "ideias": "Brainstorm em rodadas, do solto ao concreto", "codigo": "Assistência no código do projeto",
                "hacking": "Lab, CTF e seus próprios sistemas"}


def _stored(d: dict) -> Recipe:
    r = Recipe(**{k: v for k, v in d.items() if k != "_id"})
    if "ask" not in d and r.template in TEMPLATES:
        r.ask = TEMPLATES[r.template].get("ask", False)  # added before questions existed: as its template
    if r.template in TEMPLATES and r.tagline == OLD_TAGLINES.get(r.template):
        r.tagline = TEMPLATES[r.template]["tagline"]
    return r


# ---------- storage ----------
async def all_recipes() -> list[Recipe]:
    """Factory modes (with the user's edits) first, then the user's own, oldest first."""
    stored = {d["key"]: d for d in await db.modes.find({}).to_list(500)}
    out = []
    for key, base in BUILTINS.items():
        d = stored.pop(key, None)
        if d and key == "build" and d.get("tagline") == "Executa o plano e reporta":
            d = {**d, "tagline": base.tagline}
        if d and "ask" not in d:
            d = {**d, "ask": base.ask}
        out.append(Recipe(**{**base.model_dump(), **{k: v for k, v in (d or {}).items() if k not in ("_id", "key", "builtin", "engine")}}) if d else base)
    out += sorted((_stored(d) for d in stored.values()), key=lambda r: r.created_at)
    return out


async def get_recipe(key: str) -> Optional[Recipe]:
    return next((r for r in await all_recipes() if r.key == key), None)


async def enabled_keys(project_id: Optional[str]) -> list[str]:
    if project_id:
        p = await db.projects.find_one({"_id": oid(project_id)})
        if not p:
            raise HTTPException(404, "Projeto não encontrado")
        keys = p.get("modes")
    else:
        doc = await db.mode_scopes.find_one({"key": "free"})
        keys = doc.get("enabled") if doc else None
    return list(BUILTIN_KEYS) if keys is None else keys


def blocked(r: Recipe, on: set[str], names: dict[str, str]) -> list[str]:
    """The modes this one needs that are off (by name)."""
    return [names.get(k, k) for k in r.requires if k not in on]


async def usable(key: str, project_id: Optional[str]) -> Optional[Recipe]:
    """The recipe for a chat turn, when it is on (and not waiting on another mode) where the chat is."""
    r = await get_recipe(key)
    if not r:
        return None
    on = await on_keys(project_id)
    if key not in on or blocked(r, on, {}):
        return None
    return r


async def on_keys(project_id: Optional[str], recipes: Optional[list[Recipe]] = None) -> set[str]:
    """The modes in use where the chat is: chosen for it and on in the app."""
    active = {r.key for r in recipes or await all_recipes() if r.active}
    return set(await enabled_keys(project_id)) & active


# ---------- what a recipe adds to a chat turn ----------
FILE_BLOCKS = """Neste modo você pode CRIAR, EDITAR e APAGAR arquivos do projeto usando blocos especiais (nada de comandos de terminal):
<<<HARNESS:EDIT path="caminho/relativo.ext">>>
(conteúdo COMPLETO e final do arquivo)
<<<END>>>
<<<HARNESS:DELETE path="caminho/relativo.ext">>>
<<<END>>>
Regras: caminhos relativos à raiz do projeto (sem o nome da pasta do projeto); sempre o arquivo inteiro no EDIT; diga brevemente o motivo antes de cada bloco."""

PLAN_NOTE = """APROVAÇÃO PELO PLANO: as mudanças de arquivo desta resposta formam UM plano que o usuário aprova de uma vez; depois de aprovado, todos os arquivos são gravados em sequência. Então comece com um plano curto (quais arquivos e por quê), depois escreva todos os blocos, na ordem em que devem ser aplicados."""


ASK_WHEN = {
    "plan": "Antes de montar um plano, se faltar informação que muda o plano (objetivo, público, prazo, restrições), pergunte primeiro em vez de supor.",
    "build": "Quando houver mais de um caminho de código razoável (biblioteca, arquitetura, escopo) e a escolha for do usuário, pergunte antes de propor as mudanças.",
    "chat": "Quando houver uma escolha importante que é do usuário (um rumo, uma preferência, um nível), ofereça as opções em vez de decidir por ele.",
}
ASK_RULES = """PERGUNTAS COM OPÇÕES: {when}
Para perguntar, termine a resposta com UM bloco (no máximo um por resposta), depois de uma frase curta dizendo por que precisa saber:
<<<HARNESS:ASK>>>
{{"questions": [{{"question": "pergunta curta", "context": "por que isso importa (opcional)", "multiple": false,
  "options": [{{"label": "opção curta", "description": "o que muda se escolher esta"}}]}}]}}
<<<END>>>
Regras: de 1 a 3 perguntas; de 2 a 4 opções cada, diferentes de verdade entre si; "multiple": true só quando faz sentido escolher várias. O usuário sempre pode escrever outra resposta. Não pergunte o que dá para decidir sozinha nem o que ele já disse. Depois do bloco não escreva mais nada: a resposta dele vem na próxima mensagem. Quando perguntar, não proponha mudanças de arquivo na mesma resposta."""


def prompt_extra(r: Recipe, engine: str, has_project: bool) -> str:
    parts = []
    if not r.builtin or r.instructions:
        parts.append(f"MODO ATUAL: {r.name}" + (f" — {r.tagline}" if r.tagline else "") + ".")
    if r.instructions:
        parts.append(r.instructions)
    if has_project:
        if engine == "build" and not r.terminal:
            parts.append("Neste modo você NÃO propõe COMMAND nem RUN: só mudanças de arquivo.")
        if engine == "build" and not r.files:
            parts.append("Neste modo você NÃO propõe EDIT nem DELETE: só comandos.")
        if engine != "build" and r.files:
            parts.append(FILE_BLOCKS)
        if r.files and r.approval == "plan":
            parts.append(PLAN_NOTE)
    elif r.files:
        parts.append("Sem um projeto aberto não há arquivos: se o usuário quiser guardar algo, sugira criar ou abrir um projeto.")
    if r.ask:
        parts.append(ASK_RULES.format(when=ASK_WHEN.get(engine, ASK_WHEN["chat"])))
    return "\n\n".join(parts)


ASK_RE = re.compile(r"<<<HARNESS:ASK>>>\s*(.*?)\s*<<<END>>>", re.S)


def _clip(v, n: int) -> str:
    return re.sub(r"\s+", " ", str(v or "")).strip()[:n]


def extract_questions(text: str) -> tuple[str, list[dict]]:
    """The answer without its ASK block, and the questions in it (up to 3, 2 to 4 options each).
    A block that can't be read is left out of the text all the same: raw JSON helps nobody."""
    m = ASK_RE.search(text)
    if not m:
        return text, []
    clean = (text[:m.start()] + text[m.end():]).strip()
    raw = m.group(1).strip()
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw)
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return clean, []
    items = data.get("questions") if isinstance(data, dict) else data
    out = []
    for q in items if isinstance(items, list) else []:
        if not isinstance(q, dict) or not _clip(q.get("question"), 200):
            continue
        opts = [{"label": _clip(o.get("label") if isinstance(o, dict) else o, 120), "description": _clip(o.get("description"), 240) if isinstance(o, dict) else ""}
                for o in (q.get("options") or [])][:4]
        opts = [o for o in opts if o["label"]]
        if len(opts) < 2:
            continue
        out.append({"question": _clip(q["question"], 200), "context": _clip(q.get("context"), 300), "multiple": bool(q.get("multiple")), "options": opts})
        if len(out) == 3:
            break
    return clean, out


def allowed_tool(r: Recipe, name: str, where: str) -> bool:
    if set(GROUPS) <= set(r.tools):
        return True  # everything: also tools without a group
    g = tool_group(name, where)
    if g == "terminal":
        return "terminal" in r.tools and r.terminal
    return g in r.tools


def allowed_kinds(r: Recipe) -> set[str]:
    return ({"edit", "delete"} if r.files else set()) | ({"command", "run"} if r.terminal else set())


# ---------- routes: the modes ----------
class RecipeIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    tagline: str = Field(default="", max_length=90)
    icon: str = Field(default="Sparkles", max_length=40)
    color: str = Field(default="#818cf8", pattern=r"^#[0-9a-fA-F]{6}$")
    engine: str = "chat"
    instructions: str = Field(default="", max_length=6000)
    files: bool = False
    terminal: bool = False
    context: bool = True
    ask: bool = False
    tools: list[str] = []
    approval: str = "plan"
    requires: list[str] = []
    template: str = ""


async def _listing(project_id: Optional[str]) -> dict:
    recipes = await all_recipes()
    chosen = await enabled_keys(project_id)
    on = await on_keys(project_id, recipes)
    names = {r.key: r.name for r in recipes}
    return {
        "project_id": project_id,
        "chosen": chosen,  # the modes picked for this project (or chat livre), on in the app or not
        "modes": [{**r.model_dump(), "enabled": r.key in on, "blocked": blocked(r, on, names)} for r in recipes],
        "templates": [{"key": k, **{f: t.get(f, []) for f in ("name", "tagline", "icon", "color", "engine", "requires")},
                       "needs": "Precisa do terminal isolado (só no PC)" if k == "hacking" else "",
                       "added": any(r.template == k for r in recipes)} for k, t in TEMPLATES.items()],
    }


@router.get("/modes")
async def list_modes(project_id: Optional[str] = None):
    return await _listing(project_id or None)


def _new_key(name: str) -> str:
    plain = unicodedata.normalize("NFKD", name.lower()).encode("ascii", "ignore").decode()
    base = re.sub(r"[^a-z0-9]+", "-", plain).strip("-")[:24] or "modo"
    return f"{base}-{secrets.token_hex(3)}"


@router.post("/modes")
async def create_mode(body: RecipeIn):
    r = Recipe(key=_new_key(body.name), **body.model_dump()).clean()
    await db.modes.insert_one(r.model_dump())
    await audit("mode", f"Modo criado: {r.name}")
    return r.model_dump()


@router.post("/modes/templates/{tkey}")
async def add_template(tkey: str):
    t = TEMPLATES.get(tkey)
    if not t:
        raise HTTPException(404, "Modelo não encontrado")
    r = Recipe(key=_new_key(t["name"]), template=tkey, **t).clean()
    await db.modes.insert_one(r.model_dump())
    await audit("mode", f"Modo criado do modelo: {r.name}")
    return r.model_dump()


@router.patch("/modes/{key}")
async def update_mode(key: str, body: RecipeIn):
    cur = await get_recipe(key)
    if not cur:
        raise HTTPException(404, "Modo não encontrado")
    data = body.model_dump()
    if cur.builtin:
        data["engine"] = cur.engine  # a factory mode keeps its engine
    r = Recipe(**{**cur.model_dump(), **data, "key": key, "builtin": cur.builtin}).clean()
    stored = {k: v for k, v in r.model_dump().items()}
    if await db.modes.find_one({"key": key}):
        await db.modes.update_one({"key": key}, {"$set": stored})
    else:
        await db.modes.insert_one(stored)
    return r.model_dump()


class ActiveIn(BaseModel):
    active: bool


@router.put("/modes/{key}/active")
async def set_active(key: str, body: ActiveIn):
    """On or off in the whole app (the library); which projects use it is kept for when it comes back."""
    cur = await get_recipe(key)
    if not cur:
        raise HTTPException(404, "Modo não encontrado")
    if await db.modes.find_one({"key": key}):
        await db.modes.update_one({"key": key}, {"$set": {"active": body.active}})
    else:
        await db.modes.insert_one({**cur.model_dump(), "active": body.active})
    return {"key": key, "active": body.active}


@router.post("/modes/{key}/reset")
async def reset_mode(key: str):
    """A factory mode back to how it came."""
    if key not in BUILTINS:
        raise HTTPException(400, "Só os modos de fábrica voltam ao original")
    await db.modes.delete_many({"key": key})
    return BUILTINS[key].model_dump()


@router.delete("/modes/{key}")
async def delete_mode(key: str):
    if key in BUILTINS:
        raise HTTPException(400, "Os modos de fábrica não podem ser apagados")
    if not await db.modes.find_one({"key": key}):
        raise HTTPException(404, "Modo não encontrado")
    await db.modes.delete_many({"key": key})
    for p in await db.projects.find({}).to_list(500):
        if key in (p.get("modes") or []):
            await db.projects.update_one({"_id": p["_id"]}, {"$set": {"modes": [k for k in p["modes"] if k != key]}})
    doc = await db.mode_scopes.find_one({"key": "free"})
    if doc and key in (doc.get("enabled") or []):
        await db.mode_scopes.update_one({"key": "free"}, {"$set": {"enabled": [k for k in doc["enabled"] if k != key]}})
    return {"ok": True}


class ScopeIn(BaseModel):
    project_id: Optional[str] = None
    enabled: list[str] = Field(max_length=60)


async def save_scope(project_id: Optional[str], enabled: list[str]) -> list[str]:
    known = {r.key for r in await all_recipes()}
    keys = [k for k in dict.fromkeys(enabled) if k in known]
    if project_id:
        await get_project(project_id)
        await db.projects.update_one({"_id": oid(project_id)}, {"$set": {"modes": keys}})
    elif await db.mode_scopes.find_one({"key": "free"}):
        await db.mode_scopes.update_one({"key": "free"}, {"$set": {"enabled": keys}})
    else:
        await db.mode_scopes.insert_one({"key": "free", "enabled": keys})
    return keys


@router.put("/modes/scope")
async def put_scope(body: ScopeIn):
    await save_scope(body.project_id or None, body.enabled)
    return await _listing(body.project_id or None)


class DraftIn(BaseModel):
    description: str = Field(min_length=3, max_length=1500)


DRAFT_PROMPT = """O usuário quer um novo MODO de trabalho para a assistente Lumna (um app de IA pessoal). Monte a receita.
Responda SOMENTE com um objeto JSON, sem texto extra, com os campos:
{"name": "até 3 palavras", "tagline": "frase curta", "icon": "um ícone lucide (ex.: BookOpen, GraduationCap, Lightbulb, Code2, Music, Dumbbell, Languages, Sparkles)",
 "color": "#rrggbb", "engine": "chat|plan|build", "instructions": "como a Lumna deve agir neste modo, em português, 3 a 8 linhas",
 "files": true|false, "terminal": true|false, "context": true|false, "ask": true|false, "tools": ["android","pc","web","lights","reminders","terminal"], "approval": "plan|file"}
Regras: engine "chat" para conversa, "plan" para planejamento estruturado, "build" só se o modo programa/executa coisas.
files=true se o modo precisa guardar coisas em arquivos do projeto (textos, notas, código). terminal=true só para programação.
tools: só as ferramentas de que o modo realmente precisa. ask=true se o modo se beneficia de perguntar com opções (planejar, escolher rumos, quizzes)."""


@router.post("/modes/draft")
async def draft_mode(body: DraftIn):
    provider, model = await resolve("planner")
    raw = await complete(provider, model, [{"role": "system", "content": DRAFT_PROMPT}, {"role": "user", "content": body.description}])
    m = re.search(r"\{.*\}", raw, re.S)
    try:
        d = json.loads(m.group(0)) if m else {}
    except json.JSONDecodeError:
        d = {}
    if not isinstance(d, dict) or not d.get("name"):
        raise HTTPException(502, "A Emma não conseguiu montar o modo; tente descrever de outro jeito")
    try:
        r = Recipe(key="draft", **{k: v for k, v in d.items() if k in RecipeIn.model_fields}).clean()
    except Exception:
        raise HTTPException(502, "A receita veio incompleta; tente de novo")
    return {k: v for k, v in r.model_dump().items() if k in RecipeIn.model_fields}


# ---------- routes: approving a whole plan ----------
async def _plan(mid: str) -> tuple[dict, Project, list[Action]]:
    msg = await db.messages.find_one({"_id": oid(mid)})
    if not msg or not msg.get("action_ids"):
        raise HTTPException(404, "Plano não encontrado")
    acts = [Action.from_mongo(d) for d in await db.actions.find({"_id": {"$in": [oid(a) for a in msg["action_ids"]]}}).to_list(200)]
    order = {a: i for i, a in enumerate(msg["action_ids"])}
    acts.sort(key=lambda a: order.get(a.id, 0))
    p = await get_project(acts[0].project_id) if acts else None
    if not p:
        raise HTTPException(404, "Projeto não encontrado")
    return msg, p, acts


@router.post("/plans/{mid}/approve")
async def approve_plan(mid: str):
    """Every pending file change of the answer, in order, with one approval. Commands keep their own cards."""
    from routes_projects import execute_action
    msg, p, acts = await _plan(mid)
    todo = [a for a in acts if a.status == "pending" and a.type in ("edit", "delete")]
    if not todo:
        raise HTTPException(409, "Nada pendente neste plano")
    for a in todo:
        await execute_action(a, p)
    done = sum(a.status == "executed" for a in todo)
    await db.messages.update_one({"_id": oid(mid)}, {"$set": {"plan_status": "executed", "plan_at": now_iso()}})
    await audit("action", f"Plano aprovado: {done} de {len(todo)} arquivos", p.id, message_id=mid)
    return {"actions": [a.out() for a in acts], "done": done, "total": len(todo)}


@router.post("/plans/{mid}/reject")
async def reject_plan(mid: str):
    msg, p, acts = await _plan(mid)
    for a in acts:
        if a.status == "pending" and a.type in ("edit", "delete"):
            await db.actions.update_one({"_id": oid(a.id)}, {"$set": {"status": "rejected", "result": "Plano descartado", "resolved_at": now_iso()}})
            a.status, a.result = "rejected", "Plano descartado"
    await db.messages.update_one({"_id": oid(mid)}, {"$set": {"plan_status": "rejected"}})
    await audit("action", "Plano descartado", p.id, message_id=mid)
    return {"actions": [a.out() for a in acts]}


@router.post("/plans/{mid}/undo")
async def undo_plan(mid: str):
    """Puts back what the plan changed (from the content each action saved before writing). A file
    that changed again since then is left as it is, and said so."""
    msg, p, acts = await _plan(mid)
    undone, kept = 0, []
    for a in reversed(acts):
        if a.status != "executed" or a.type not in ("edit", "delete"):
            continue
        try:
            if a.type == "edit":
                if wr.current_hash(p.folder, a.path) != wr.sha(a.new_content or ""):
                    kept.append(a.path)
                    continue
                if a.base_hash:
                    wr.write_file(p.folder, a.path, a.old_content or "")
                else:
                    wr.delete_file(p.folder, a.path)  # it was created by the plan
            else:
                if wr.safe_path(p.folder, a.path).exists():
                    kept.append(a.path)
                    continue
                wr.write_file(p.folder, a.path, a.old_content or "")
        except HTTPException:
            kept.append(a.path)
            continue
        await db.actions.update_one({"_id": oid(a.id)}, {"$set": {"status": "reverted", "result": "Desfeito com o plano", "resolved_at": now_iso()}})
        a.status, a.result = "reverted", "Desfeito com o plano"
        undone += 1
    await db.messages.update_one({"_id": oid(mid)}, {"$set": {"plan_status": "undone"}})
    await audit("action", f"Plano desfeito: {undone} arquivos" + (f" ({len(kept)} mudaram depois e ficaram)" if kept else ""), p.id, message_id=mid)
    return {"actions": [a.out() for a in acts], "undone": undone, "kept": kept}


# ---------- routes: answering a card of questions ----------
class AnswerIn(BaseModel):
    question: str = Field(max_length=300)
    choices: list[str] = Field(default=[], max_length=4)
    other: str = Field(default="", max_length=1000)


class AnswersIn(BaseModel):
    answers: list[AnswerIn] = Field(min_length=1, max_length=3)


@router.post("/messages/{mid}/answers")
async def save_answers(mid: str, body: AnswersIn):
    """Marks the card answered (it shows what was picked); the answers themselves go as the next message."""
    msg = await db.messages.find_one({"_id": oid(mid)})
    if not msg or not msg.get("questions"):
        raise HTTPException(404, "Perguntas não encontradas")
    answers = [a.model_dump() for a in body.answers]
    await db.messages.update_one({"_id": oid(mid)}, {"$set": {"answers": answers}})
    return {"answers": answers}
