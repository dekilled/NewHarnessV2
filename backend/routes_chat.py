import asyncio
import base64
import json
import logging
import os
import re
import unicodedata
import uuid
from collections import deque
from contextlib import aclosing, suppress
from typing import Optional

from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

import agents
import quick
import pc_actions  # noqa: F401  registers the PC tools (when the backend runs on a computer)
import reminders  # registers the reminder tools
import yeelight  # registers the lamp tools
import isolated_shell
import memories as keeps
import modes
import nsfw_profile
import terminal_log  # registers read_terminal
import file_tools
import git_tools
from desk import NAMES as DESK_NAMES, Desk
import tool_modes
import shell_tools
import project_tools  # registers the project's reading tools
import intent
import tools as lumna_tools
import truth
import duo as duo_mod
import readings
import refusals
from duo import Duo
import workspace_runtime as wr
from core import Action, Memory, cut_session, Message, Project, Provider, Session, Skill, audit, db, get_project, get_settings, now_iso, oid
from llm import error_detail, native_claude, refused, why_failed, MODE_TASK, complete, resolve, stream_chat, stream_turn
from media import ATTACH_DIR, attachment_text, load_attachment
import scene
import story
from destructive import command_level
import app_tools
import artifacts
import processes
import spend
from app_tools import missing_deps
from prompts import DEEP_RE, SCREEN_CONTEXT, VOICE_DEEP, VOICE_RULES, ACTION_RE, MEMORY_EXTRACT, build_system
from rag import retrieve

router = APIRouter(prefix="/api")
MODES = ("chat", "plan", "build", "workspace")
DESK_WORK = (*project_tools.READ_TOOLS, *file_tools.NAMES, *shell_tools.NAMES, *app_tools.NAMES, *git_tools.NAMES, *DESK_NAMES)  # in the Chat: she is working on a project


# ---- Sessions ----
class SessionIn(BaseModel):
    project_id: Optional[str] = None
    title: str = "Nova sessão"
    mode: str = "chat"
    assist_log: bool = False  # created by the assistant panel (see commands.py)


def _title(said: str) -> str:
    """The conversation's name, from his first message: whole words."""
    said = re.sub(r"\s+", " ", said).strip()
    return said if len(said) <= 60 else (said[:59].rpartition(" ")[0] or said[:59]).rstrip(",.;:") + "…"


class SessionPatch(BaseModel):
    title: Optional[str] = None
    pinned: Optional[bool] = None
    mode: Optional[str] = None
    system_prompt: Optional[str] = None
    project_id: Optional[str] = None  # "Continuar no projeto": the conversation goes to live there


async def _session(sid: str) -> Session:
    d = await db.sessions.find_one({"_id": oid(sid)})
    s = Session.from_mongo(d) if await nsfw_profile.visible(d) else None  # the other profile's: as if it didn't exist
    if not s:
        raise HTTPException(404, "Sessão não encontrada")
    return s


@router.get("/sessions")
async def list_sessions(project_id: Optional[str] = None):
    q = {"project_id": project_id if project_id and project_id != "none" else None}
    docs = await db.sessions.find(await nsfw_profile.scope(q)).sort("updated_at", -1).to_list(400)
    # Commands from the assistant panel live in the command log (GET /api/commands), not here.
    return [Session.from_mongo(d).out() for d in docs if not d.get("assist_log") and not d.get("parent")][:200]


@router.post("/sessions")
async def create_session(body: SessionIn):
    s = Session(**body.model_dump(), nsfw=await nsfw_profile.nsfw())
    res = await db.sessions.insert_one(s.to_mongo())
    s.id = str(res.inserted_id)
    return s.out()


@router.patch("/sessions/{sid}")
async def patch_session(sid: str, body: SessionPatch):
    await _session(sid)
    upd = {k: v for k, v in body.model_dump().items() if v is not None}
    if body.project_id:
        await get_project(body.project_id)
        if _working(sid):
            raise HTTPException(409, "Espere ela terminar para mudar a conversa de lugar.")
    await db.sessions.update_one({"_id": oid(sid)}, {"$set": upd})
    return (await _session(sid)).out()


@router.delete("/sessions/{sid}")
async def delete_session(sid: str):
    await _session(sid)
    await agents.forget(sid)
    await db.sessions.delete_one({"_id": oid(sid)})
    await db.messages.delete_many({"session_id": sid})
    await readings.forget(sid)
    return {"ok": True}


@router.get("/sessions/{sid}/messages")
async def list_messages(sid: str):
    await _session(sid)
    docs = await db.messages.find({"session_id": sid}).sort("created_at", 1).to_list(1000)
    return [Message.from_mongo(d).out() for d in docs]


# ---- Chat ----
class LumnaToolDef(BaseModel):
    """One action of the LUMNA OS shell, offered to the model as a tool for this answer."""
    name: str = Field(pattern=r"^lumna_[a-z0-9_]{1,60}$")
    label: str = Field(default="", max_length=80)
    description: str = Field(max_length=800)
    params: dict = Field(default_factory=dict)
    risk: str = Field(default="act", pattern=r"^(read|act)$")
    default: str = Field(default="ask", pattern=r"^(auto|ask|off)$")


class ChatIn(BaseModel):
    content: str = ""
    attachments: list[str] = Field(default=[], max_length=6)
    mode: str = "chat"
    mode_id: Optional[str] = Field(default=None, max_length=60)  # the action (modes.py) of the project's mode; without it, as before
    use_rag: bool = True
    skill_id: Optional[str] = None
    active_file: Optional[str] = None
    approved_plan: Optional[str] = Field(default=None, max_length=40)
    marker: Optional[str] = Field(default=None, pattern=r"^(plan|build|continue|offer|pen)$")  # sent by the app, not typed; pen: his words, with the pen armed (lib/fluid.ts)  # build turn: the Planner message whose plan was approved
    offer_of: Optional[str] = Field(default=None, max_length=40)  # fluid build: the message whose offer the user accepted (intent.py)
    replace_from: Optional[str] = None  # last user message to replace (edit / retry / regenerate)
    client_tools: list[str] = Field(default=[], max_length=40)  # phone tools the Android app can run for this answer
    lumna_tools: list[LumnaToolDef] = Field(default=[], max_length=120)  # the LUMNA OS shell's actions (it runs them)
    client_now: str = Field(default="", max_length=80)  # the user's local date/time, for alarms and "amanhã"
    defer_launch: bool = False  # the page opens apps/links itself after the answer (see tools.LAUNCHERS)
    editing_project: Optional[str] = Field(default=None, max_length=40)  # the project of those files, when the chat is outside it
    editing: list[str] = Field(default=[], max_length=50)  # files open in the editor with changes not saved yet: she leaves them alone
    keep: bool = False  # the answer goes on without the page (screen off, network lost): jobs below; "Parar" is POST /stop
    fluid: bool = False  # fluid conversation (intent.py): the page picks the action from the user's words; she never hands off by herself
    voice: bool = False  # spoken conversation (conversation screen, assistant panel): short, spoken answers
    # What the user is looking at (assistant panel, 👁 on): the screen's text and a screenshot (an uploaded attachment).
    screen: str = Field(default="", max_length=14000)
    screen_url: str = Field(default="", max_length=500)
    screen_image: Optional[str] = None


MAX_FILE_CONTEXT = 120_000


def file_blocks(files: list[dict]) -> str:
    """Attached documents as delimited blocks after the message, within a total character budget."""
    out, left = [], MAX_FILE_CONTEXT
    for d in files:
        name = re.sub(r'["<>\n]', "", d.get("name", "arquivo"))[:100]
        text = attachment_text(d["_id"])
        cut = text[:max(left, 0)]
        note = "" if len(cut) == len(text) else f"\n[... cortado: {len(text) - len(cut)} caracteres não enviados]"
        heard = " transcricao-de-audio" if d.get("type") == "audio" else ""
        out.append(f'\n\n<<<ARQUIVO nome="{name}"{heard}>>>\n{cut}{note}\n<<<FIM>>>')
        left -= len(cut)
    return "".join(out)


HISTORY_WINDOW = 16   # recent messages sent verbatim
SUMMARY_BATCH = 10    # older messages that trigger a summary update
SUMMARY_PROMPT = """Você mantém o resumo de uma conversa longa entre um usuário e a assistente Lumna.
Atualize o resumo existente incorporando as mensagens novas abaixo. Guarde o que importa para continuar a
conversa: fatos e dados citados, decisões, nomes, preferências do usuário, tarefas e perguntas em aberto,
trechos de código ou valores que foram combinados. Descarte saudações e repetições. Escreva em português,
em tópicos curtos, no máximo ~300 palavras. Responda só com o resumo."""
SUMMARY_PRIVATE = """É uma conversa particular de um adulto, no perfil privado que ele configurou. Resuma de forma factual e
neutra o que aconteceu, inclusive assuntos adultos, sem julgar, censurar nem recusar."""
# A summary that is a refusal ("não posso ajudar com isso…") would go into every later answer and
# make her refuse too: it is never saved, and one saved before is ignored and redone.
REFUSAL_RE = re.compile(r"\b(n[aã]o (posso|consigo|vou) (ajudar|resumir|continuar|fazer|criar|participar)|minhas diretrizes|"
                        r"diretrizes de (conte[uú]do|seguran[cç]a|uso)|pol[ií]ticas? de (conte[uú]do|uso)|"
                        r"I can(no|')t (help|assist|continue|summari[sz]e)|I'm (sorry|unable)|against my guidelines)", re.I)


def is_refusal(text: str) -> bool:
    return bool(REFUSAL_RE.search(text[:600]))
_summarizing: set = set()


async def update_summary(sid: str):
    """Folds the messages that left the history window into the session's running summary (after an
    answer, in the background; one at a time per session)."""
    if sid in _summarizing:
        return
    _summarizing.add(sid)
    try:
        session = await _session(sid)
        recent = await db.messages.find({"session_id": sid}).sort("created_at", -1).to_list(HISTORY_WINDOW)
        if len(recent) < HISTORY_WINDOW:
            return
        window_start = recent[-1]["created_at"]
        flt = {"session_id": sid, "created_at": {"$lt": window_start}}
        if session.summary_upto:
            flt["created_at"]["$gt"] = session.summary_upto
        older = await db.messages.find(flt).sort("created_at", 1).to_list(400)
        if len(older) < SUMMARY_BATCH:
            return
        who = {"user": "Usuário", "assistant": "Lumna"}
        convo = "\n\n".join(f"{who.get(m['role'], m['role'])}: {m['content'][:2500]}" for m in older if m.get("content"))
        provider, model = await duo_mod.talk_route("chat", await get_settings())
        private = bool(session.nsfw)
        text = await complete(provider, model, [
            {"role": "system", "content": SUMMARY_PROMPT + ("\n" + SUMMARY_PRIVATE if private else "")},
            {"role": "user", "content": f"Resumo atual:\n{session.summary or '(vazio)'}\n\nMensagens novas:\n{convo}"},
        ])
        if text.strip() and not is_refusal(text):
            await db.sessions.update_one({"_id": oid(sid)}, {"$set": {"summary": text.strip()[:6000], "summary_upto": older[-1]["created_at"]}})
    except Exception as e:  # a failed summary just waits for the next answer
        logging.getLogger("summary").warning("resumo da sessão %s falhou: %s", sid, e)
    finally:
        _summarizing.discard(sid)


_tasks: set = set()
_tasks_of_stop: set = set()  # answers being saved after "Parar"


def _background(coro, name: Optional[str] = None):
    """Runs coro on its own (kept referenced until done)."""
    t = asyncio.get_running_loop().create_task(coro, name=name)
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


def sse(obj: dict) -> str:
    return f"data: {json.dumps(obj, ensure_ascii=False)}\n\n"


# ---- Tools (Modo Full): calls waiting for the user's OK, and endpoints that refused native tools ----
# The last answers' tool activity, for Settings → Sandbox → Diagnóstico (what was offered, what the
# model wrote, what ran). In memory only; message text is cut short.
TRACE: deque = deque(maxlen=15)
CONFIRM_TIMEOUT = 300
KEEP_CONFIRM = 6 * 3600  # the work goes on with the screen off: a question waits for him to come back
CLIENT_TIMEOUT = 45
LUMNA_TIMEOUT = 600  # the shell may install a program or wait for the user's password
ASKING: dict[str, dict] = {}  # what each call waiting for his OK shows ("sid:call id" -> {tool}): the panel's Aprovações
_pending: dict[str, tuple[asyncio.Future, type]] = {}  # "sid:call id" -> (future, bool for the user's decision | dict for the phone's result)
_text_only: set = set()
_always: set = set()  # calls he allowed for good


class DecisionIn(BaseModel):
    call_id: str
    allow: bool
    always: bool = False  # "Permitir sempre" (a command: shell_tools.py)


class ClientResultIn(BaseModel):
    call_id: str
    ok: bool
    summary: str = Field(default="", max_length=300)
    content: str = Field(default="", max_length=4000)


def _resolve(sid: str, call_id: str, value):
    fut, expects = _pending.get(f"{sid}:{call_id}", (None, None))
    if not fut or fut.done() or type(value) is not expects:
        raise HTTPException(404, "Nada aguardando esta resposta")
    fut.set_result(value)
    return {"ok": True}


@router.post("/sessions/{sid}/tool-decision")
async def tool_decision(sid: str, body: DecisionIn):
    out = _resolve(sid, body.call_id, body.allow)
    if body.allow and body.always:
        _always.add(f"{sid}:{body.call_id}")
    return out


@router.post("/sessions/{sid}/tool-result")
async def tool_result(sid: str, body: ClientResultIn):
    """The Android app ran a phone tool (relayed by the page) and reports how it went."""
    return _resolve(sid, body.call_id, body.model_dump())


async def _wait(fut: asyncio.Future, timeout: int):
    """Waits for the user/phone, yielding SSE comments meanwhile so proxies keep the stream open."""
    waited = 0
    while not fut.done() and waited < timeout:
        try:
            await asyncio.wait_for(asyncio.shield(fut), min(15, timeout - waited))
        except asyncio.TimeoutError:
            waited += 15
            yield ": aguardando\n\n"


def _with_tools(item: dict, m: dict, native: bool, family: str, read: Optional[dict] = None) -> list[dict]:
    """An earlier answer with its tool use, the way the model itself works: natively, the calls and
    their results as real tool messages; in text, each call written in the model's language followed by
    the app's result (`read`: what the last ones returned, readings.py). Never a loose "→ Leu X" line: a model reads that as "writing it is acting"."""
    if (a := m.get("agent")):  # an agent's report: known, and not hers to imitate
        files = list(dict.fromkeys(str((t.get("args") or {}).get("caminho") or "") for t in m.get("tools") or [] if t["name"] in file_tools.NAMES and t["status"] == "ok"))
        return [{"role": "user", "content": f"(Aviso do app: a parte {a['n']} do seu trabalho no fundo, \"{a['title']}\", {'terminou' if a['status'] == 'done' else 'parou com erro'}" + (f"; gravou {', '.join(files[:20])}" if files else "") + f". O que você contou ao usuário no fim: {item['content']})"}]
    done = [t for t in m.get("tools") or [] if t.get("status") in ("ok", "error", "denied")]
    if m["role"] != "assistant" or not done:
        return [item]
    done = [{**t, "name": agents.WERE[t["name"]]} if t["name"] in agents.WERE else t for t in done]
    out: list[dict] = []

    def result(t: dict) -> str:
        return f"{t['status']}: {t.get('summary') or ''}" + (f"\n{(read or {})[t['id']]}" if t["id"] in (read or {}) else "")
    if native:
        calls = [{"id": f"h{t['id']}", "type": "function", "function": {"name": t["name"], "arguments": json.dumps(_short_args(t.get("args") or {}), ensure_ascii=False)}}
                 for t in done]
        out.append({"role": "assistant", "content": None, "tool_calls": calls})
        out += [{"role": "tool", "tool_call_id": f"h{t['id']}", "content": result(t)} for t in done]
    else:
        for t in done:
            args = {k: (v[:200] + "…" if isinstance(v, str) and len(v) > 200 else v) for k, v in (t.get("args") or {}).items()}
            out.append({"role": "assistant", "content": lumna_tools.call_text(t["name"], args, family)})
            out.append({"role": "user", "content": f'<<<RESULTADO name="{t["name"]}">>>\n{result(t)}\n<<<FIM>>>\n'
                                                   "(Resultado da ferramenta, executada pelo app; não é mensagem do usuário.)"})
    return out + ([item] if (item.get("content") or "").strip() else [])


def _short_args(args: dict) -> dict:
    """A past call's arguments, long texts shortened (a whole file written earlier) but still valid JSON:
    cutting the JSON itself made the provider refuse the whole request (400)."""
    return {k: (f"{v[:300]}… [{len(v)} caracteres]" if isinstance(v, str) and len(v) > 600 else v) for k, v in args.items()}


def _as_text(msgs: list[dict], family: str) -> list[dict]:
    """The history rewritten for the text protocol (native calls became unavailable mid-answer)."""
    out = []
    for mm in msgs:
        if mm.get("tool_calls"):
            for c in mm["tool_calls"]:
                try:
                    args = json.loads(c["function"]["arguments"] or "{}")
                except json.JSONDecodeError:
                    args = {}
                out.append({"role": "assistant", "content": lumna_tools.call_text(c["function"]["name"], args, family)})
        elif mm.get("role") == "tool":
            said = mm["content"] if isinstance(mm["content"], str) else mm["content"][0]["text"]
            out.append({"role": "user", "content": f"<<<RESULTADO>>>\n{said}\n<<<FIM>>>\n(Resultado da ferramenta, executada pelo app.)"})
        else:
            out.append(mm)
    return out


def _lines_around(*folders: str):
    """For truth.py: the lines around "arquivo:linha", or None when there is no such place."""
    def around(path: str, n: int) -> Optional[list[str]]:
        texts = []
        for folder in folders:
            try:
                # She may cite only the file's name, which more than one file can have.
                found = [path] if wr.safe_path(folder, path).is_file() else [rel for rel, _ in project_tools._files(folder) if rel.endswith("/" + path)][:5]
                texts += [wr.read_file(folder, rel)["content"].splitlines() for rel in found]
            except (HTTPException, OSError):
                continue
        near = [ln for lines in texts if 1 <= n <= len(lines) for ln in lines[max(0, n - 4):n + 3]]
        return near or None
    return around


async def _auto_apply(project: Project, actions: list[dict], plan_msg: Optional[dict], asked: bool = False, seen: Optional[dict] = None) -> list[dict]:
    """What runs without asking: the files of an approved plan (or, asked: every file of a build the
    user asked for in words, fluid conversation), and the commands the user allowed for good in this
    project ("Permitir sempre"). Everything else stays pending as before."""
    from routes_projects import execute_action
    paths = modes.plan_files((plan_msg or {}).get("plan_doc") or {})
    allowed = set(project.allowed_commands)
    out = []
    for d in actions:
        # A build asked for in words writes its files; deleting one still waits for the user (destructive).
        # (A whole file written over one she didn't read, `seen`, waits for the user too: it could lose text.)
        blind = seen is not None and bool((d.get("old_content") or "").strip()) and not file_tools.saw_all(seen, d["path"], {"hash": d["base_hash"], "content": d["old_content"]})
        in_plan = (d["type"] == "edit" and asked and not blind) or (d["type"] in ("edit", "delete") and modes.plan_match(paths, d["path"], project.folder) is not None)
        free = d["type"] == "command" and d.get("level") == "free"
        # "Permitir sempre" never covers a destructive command (checked now: older allowances included).
        always = d["type"] == "command" and d["command"] in allowed and command_level(d["command"])[0] != "danger"
        go = d["status"] == "pending" and (in_plan or free or always)
        if go:
            a = Action.from_mongo(await db.actions.find_one({"_id": oid(d["id"])}))
            a.auto = "free" if free else "always" if a.type == "command" else "plan"
            await db.actions.update_one({"_id": oid(a.id)}, {"$set": {"auto": a.auto}})
            await execute_action(a, project)
            d = a.out()
        out.append(d)
    return out


async def _record_build(plan_msg: dict, actions: list[dict], folder: str = "") -> dict:
    """The build card: what this turn wrote from the plan, what it proposed outside it, what is missing."""
    files = modes.plan_files(plan_msg["plan_doc"])
    applied = [a["path"] for a in actions if a.get("auto") == "plan" and a["status"] == "executed"]
    # The plan's names (a block may write "caido" for the plan's "caído"): what is done and what is missing.
    done = list(dict.fromkeys((plan_msg.get("plan_done") or []) + [modes.plan_match(files, p, folder) or p for p in applied]))
    await db.messages.update_one({"_id": plan_msg["_id"]}, {"$set": {"plan_done": done}})
    outside = [a["path"] for a in actions if a["type"] in ("edit", "delete") and modes.plan_match(files, a["path"], folder) is None]
    return {"plan_id": str(plan_msg["_id"]), "title": plan_msg["plan_doc"].get("title", ""), "applied": applied,
            "outside": outside, "missing": [p for p in files if p not in done]}


async def _create_actions(project: Project, session_id: str, message_id: str, content: str, kinds: Optional[set] = None) -> list[dict]:
    out = []
    for kind, path, body in ACTION_RE.findall(content):
        kind = kind.lower()
        if kinds is not None and kind not in kinds:
            continue  # the mode doesn't touch this (e.g. no terminal in "História")
        a = Action(project_id=project.id, session_id=session_id, message_id=message_id, type=kind)
        if kind in ("command", "run"):
            a.level, a.danger = command_level(body.strip())
            if kind == "run" and a.level == "free":
                a.level = "ask"  # starting a server is never silent
        elif kind == "delete":
            a.level, a.danger = "danger", "apaga um arquivo do projeto"
        try:
            if kind in ("edit", "delete"):
                a.path = modes.clean_path(path)
                prefix = project.folder + "/"
                if a.path.startswith(prefix) and not wr.safe_path(project.folder, a.path).exists():
                    a.path = a.path[len(prefix):]
                cur = wr.read_file(project.folder, a.path) if wr.safe_path(project.folder, a.path).is_file() else None
                a.old_content = cur["content"] if cur else ""
                a.base_hash = cur["hash"] if cur else ""
                if kind == "edit":
                    a.new_content = body.rstrip("\n") + "\n"
            else:
                a.command = body.strip()
                profile = (await get_settings()).sandbox_profile
                if kind == "command" and profile == "full" and await isolated_shell.detect():
                    reason = ""  # Full with an isolated shell: any command (it still waits for approval)
                else:
                    _, reason = wr.check_command(project.folder, a.command.replace("{PORT}", "4100"), profile)
                if kind == "run" and profile == "safe":
                    reason = "RUN exige o perfil Build"
                if reason:
                    a.status, a.result = "blocked", f"Bloqueado pela política: {reason}"
        except HTTPException as e:
            a.status, a.result = "blocked", f"Bloqueado pela política: {e.detail}"
        res = await db.actions.insert_one(a.to_mongo())
        a.id = str(res.inserted_id)
        out.append(a.out())
    return out


def for_him(detail: str) -> str:
    """What the check told her, told to him: "você contou que…" is about her."""
    return re.sub(r"\bele\b|\bvocê\b", lambda m: "você" if m.group(0) == "ele" else "ela", detail)


def _opened(trail: list[dict]) -> Optional[dict]:
    """The app she left running and that opened well in this answer: its button goes with the message."""
    last = next((t["run"] for t in reversed(trail) if t.get("run") and "app" in t["run"]["kinds"] and t["run"]["app"]["kind"] == "app"), None)
    ap = processes.REGISTRY.get(last["app"]["id"]) if last and last["ok"] else None
    return {"id": ap.id, "project_id": ap.project_id, "command": ap.raw, "folder": ap.sub} if ap and ap.status == "running" else None


OFF = re.compile(r"\b(?:erros?|bugs?|problemas?|quebr\w+|trav\w+|falh\w+|test\w+|commit\w*|push|git)\b", re.I)


def turn_route(content: str, history: list[dict], project: bool, named: bool) -> str:
    """Whose turn this message is, in the one conversation: "coder" (work on files, a go-ahead, something that
    broke), "planner" (a plan, in a project), or "" for talk, which stays with the usual route."""
    words, kind = truth.words(content), intent.classify(content)
    if project and kind == "plan":
        return "planner"
    if truth.needs_hands(content) or kind == "build":
        return "coder"
    if truth.only_talk(content, words):
        return ""
    last = next((m for m in reversed(history) if m["role"] == "assistant"), {})
    asked = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")
    yes = kind in ("go", "continue", "undo") or truth.agrees(content) or intent.is_yes(content)
    if yes and (last.get("offer") or last.get("task") in ("coder", "planner") or truth.offers(last.get("content", "")[-600:]) or truth.needs_hands(asked)):
        return "coder"
    if (project or named) and (truth.asks_run(content) or truth.place(words) or OFF.search(content)):
        return "coder"
    return ""


async def _turn(sid: str, body: ChatIn, duo: Optional[Duo] = None, user_msg: Optional[Message] = None, use: Optional[tuple[Provider, str]] = None, missed: str = "", ctl: Optional[agents.Agent] = None):
    """The events of one answer. With `duo`, the one who works answers a task and another model tells him
    (duo.py); user_msg: his message, when it is already saved; use: the model, instead of the route's;
    missed: the talker that didn't answer, when this is the usual mode in its place; ctl: this is an agent's work (agents.py)."""
    session = await _session(sid)
    if duo:
        session.summary = session.system_prompt = ""  # the talk stays with who talks
    mode = body.mode if body.mode in MODES else "chat"
    # The action asked for, in the project's mode (modes.py): its base, instructions and files; the
    # mode's focus and tools. From the Workspace too: the open file goes along with a build action.
    picked = await modes.turn(body.mode_id, session.project_id, "build" if mode == "workspace" else mode) if body.mode_id else None
    recipe, mode_def = picked if picked else (None, None)
    in_workspace = mode == "workspace"
    if recipe:
        mode = recipe.engine
    use_rag = body.use_rag and (recipe is None or recipe.context)
    project = Project.from_mongo(await db.projects.find_one({"_id": oid(session.project_id)})) if session.project_id else None
    settings = await get_settings()
    # One conversation (file_tools.py): inside a project, with the fluid conversation on, there are no
    # chat/plan/build modes any more: she talks and, when asked, does the work with the file tools.
    # Outside a project it is the same conversation: her tools reach every project (desk.py).
    agent = bool(body.fluid and project)
    pen = body.fluid and body.marker == "pen"  # he armed the pen: whatever the words, this message builds
    desk = await Desk.open(session, body.content, file_done := [], body.editing, body.editing_project) if body.fluid and not project else None
    if desk:
        mode = "chat"
        if recipe and recipe.engine != "chat":
            recipe = mode_def = None
    if agent:
        mode = "chat"
        if recipe and recipe.engine != "chat" and (chat_key := await modes.action_with(mode_def, "chat")):
            recipe, mode_def = await modes.turn(chat_key, session.project_id, "chat")
    task = "rag" if (mode == "chat" and use_rag and project) else MODE_TASK[mode]
    # The screen goes along only when the message needs it: a plain command ("abre o Spotify") doesn't.
    screen, screen_image = body.screen.strip(), body.screen_image
    if (screen or screen_image) and quick.match(body.content, set(lumna_tools.REGISTRY), []):
        screen, screen_image = "", None
    attach_ids = body.attachments + ([screen_image] if screen_image else [])
    docs = [await load_attachment(a) for a in attach_ids]
    images = [((ATTACH_DIR / d["_id"]).read_bytes(), d) for d in docs if d.get("type", "image") == "image"]
    files = [d for d in docs if d.get("type", "image") != "image"]
    # Turns with images go to the "vision" route when one is configured (the chat model may not see).
    vision = settings.routing.get("vision")
    if images and vision and vision.provider_id:
        task = "vision"
    provider, model = use or (duo.hot if duo and duo.adult and duo.hot else await resolve(task))

    if body.replace_from:
        await cut_session(sid, body.replace_from)
    history = duo.history if duo else await _window(sid, user_msg, session.summary_upto)
    if not user_msg:
        user_msg = Message(session_id=sid, role="user", content=body.content, marker=body.marker, mode=mode, mode_id=recipe.key if recipe else None, skill_id=body.skill_id, attachments=attach_ids)
        res = await db.messages.insert_one(user_msg.to_mongo())
        user_msg.id = str(res.inserted_id)
    # One conversation, but each kind of turn has its route: work goes to the Coder's model, a plan to the Planner's.
    if not use and task != "vision" and (agent or desk) and not (duo and duo.adult and duo.hot):
        kind = "coder" if duo or pen else turn_route(body.content, history, bool(project), bool(desk and desk.named))
        if kind and (r := await duo_mod.route(settings, kind)) and not (duo and duo.adult and duo_mod.is_claude(*r)):
            task, (provider, model) = kind, r

    memories, citations, active = [], [], None
    if project:
        if recipe is None or recipe.context:
            memories = [Memory.from_mongo(d) for d in await db.memories.find(await nsfw_profile.scope({"project_id": project.id})).sort("created_at", -1).to_list(40)]
        if use_rag and body.content.strip():
            citations = await retrieve(project.id, body.content, 6)
            if story.is_story((await modes.mode_of(project.id)).template):  # those already go whole (story.prompt)
                at_hand = {path for path, _, _ in story.pinned(project.folder)}
                citations = [c for c in citations if c["source"] not in at_hand]
        if body.active_file and (mode in ("workspace", "build") or in_workspace):
            try:
                active = wr.read_file(project.folder, body.active_file)
            except HTTPException:
                active = None
    if duo and not duo.adult:  # one adult line doesn't make the whole work adult: it only stays out
        memories, citations = [m for m in memories if not duo_mod.adult(m.content)], [c for c in citations if not duo_mod.adult(c["text"])]
    known = [] if duo else await keeps.general(project)
    observe = bool(agent or desk) and settings.sandbox_profile == "safe"  # Observar: she reads and suggests; the user applies
    team = bool(settings.agents and agent and body.keep and not observe and not ctl and not duo and not missed)  # she hands the work out and stays free to talk (agents.py)
    isolated = await isolated_shell.detect() if settings.sandbox_profile == "full" else None
    # The Emma of the current profile (SFW / NSFW: nsfw_profile.py); the settings object is per request.
    private = await nsfw_profile.nsfw()
    if duo or (missed and duo_mod.is_claude(provider, model)):  # the +18 texts are for who talks, never for a Claude in its place
        private = False
    nsfw_profile.apply(settings, private)
    if duo:
        settings.personality, settings.system_prompt = duo_mod.WORKER, ""
    # She runs the project's commands herself when the project's mode has the terminal (shell_tools.py).
    shell = bool(agent and not observe and not team and "terminal" in (mode_def or await modes.mode_of(project.id)).tools)
    system = build_system(settings, project.model_copy(update={"personality": ""}) if duo and project else project, session, mode, memories, citations, active,
                          {"key": settings.sandbox_profile, **wr.PROFILES[settings.sandbox_profile], "isolated": isolated}, private=private, agent=agent, observe=observe, desk=bool(desk), voice=body.voice, shell=shell, team=team, known=keeps.prompt(known))
    # Building an approved plan (modes.accept_plan): its files are written without asking, the rest waits.
    plan_msg = None
    if body.approved_plan and project and mode == "build":
        d = await db.messages.find_one({"_id": oid(body.approved_plan)})
        if d and d.get("plan_doc") and d.get("plan_doc_status") == "approved" and d.get("session_id") == sid:
            plan_msg = d
    can_build = bool(recipe and mode == "plan" and project and await modes.build_action(mode_def))
    # The Chat of a mode with a Planner passes the turn to it by itself (modes.HANDOFF_RULES).
    # (Unless the mode's "Trocar de ação sozinha" is off.)
    plan_key = await modes.action_with(mode_def, "plan") if recipe and mode == "chat" and project and mode_def.auto_switch and not body.fluid else None
    if recipe and (extra := modes.prompt_extra(recipe, mode_def, mode, bool(project), can_build, bool(plan_key), body.fluid, agent or bool(desk))):
        system += "\n\n" + extra
    if plan_msg:
        system += "\n\n" + modes.build_note(plan_msg["plan_doc"], plan_msg.get("plan_done") or [])
    if project and (shell or not agent) and (install := missing_deps(project.folder)):  # (the terminal off, or the work with the agents: not hers to install)
        system += f"\n\nDEPENDÊNCIAS: este projeto tem package.json e ainda não tem node_modules. Antes de um teste, lint ou build que dependa delas, rode `{install}` com run_command (o app pede o OK dele)." if shell else f"\n\nDEPENDÊNCIAS: este projeto tem package.json e ainda não tem node_modules. Antes de rodar o app (RUN) ou um script que dependa delas, proponha primeiro o comando `{install}` (um COMMAND sozinho) e só depois o RUN."
    if project:
        # A story project: the author's guide and who leads (story.py), in every action.
        tpl = mode_def.template if mode_def else (await modes.mode_of(project.id)).template
        if (extra_story := story.prompt(project, tpl)):
            system += "\n\n" + extra_story
    last_said = next((m["content"] for m in reversed(history) if m["role"] == "assistant" and m.get("content")), "")
    how = "" if body.voice else scene.brief(body.content, last_said, bool(project) and story.is_story(tpl), truth.agrees(body.content) or intent.is_yes(body.content))
    tells = bool(how)
    if how:
        system += "\n\n" + how
    if agent:
        system += "\n\n" + (modes.AGENT_CHAT + "\n\n" if not ctl else "") + (await agents.state(sid) if team else file_tools.OBSERVE_RULES if observe else file_tools.RULES)
        if ctl:
            system += "\n\n" + ctl.about
        if shell:
            system += "\n\n" + await asyncio.to_thread(shell_tools.prompt, project.folder) + "\n\n" + await asyncio.to_thread(app_tools.prompt, project) + "\n\n" + git_tools.RULES
    elif desk:
        system += "\n\n" + desk.prompt(not observe)
    elif body.fluid and project and mode == "chat" and recipe:
        system += "\n\n" + modes.FLUID_CHAT
    if pen and not observe:
        system += "\n\nEle armou a caneta: esta mensagem é um pedido para construir agora, mesmo que soe como ideia ou conversa. Faça o trabalho nos arquivos nesta resposta." if not team else "\n\nEle armou a caneta: esta mensagem é um pedido para construir agora, mesmo que soe como ideia ou conversa. Comece o trabalho com start_work nesta resposta."
    if body.offer_of and project and mode in ("build", "workspace"):
        # "vai" to her offer (intent.py): what she offered is what she builds now.
        d = await db.messages.find_one({"_id": oid(body.offer_of)})
        if d and d.get("session_id") == sid and d.get("offer"):
            system += ("\n\nO USUÁRIO ACEITOU A SUA PROPOSTA: " + d["offer"] + "\nFaça isso agora, nos arquivos, com o que vocês "
                       "combinaram na conversa: só isso, completo. Depois diga em poucas frases o que fez e, se ficou algo em aberto, qual é o próximo passo.")
    # Spoken conversation: short answers unless this turn asks for detail; a ceiling so she never rambles.
    max_tokens = None
    if body.voice:
        deep = bool(re.search(DEEP_RE, unicodedata.normalize("NFKD", body.content.lower()).encode("ascii", "ignore").decode()))
        system += "\n\n" + VOICE_RULES + ("\n" + VOICE_DEEP if deep else "")
        max_tokens = 900 if deep else 320
    if screen:
        system += "\n\n" + SCREEN_CONTEXT.format(url=f"página/app: {body.screen_url[:300]}" if body.screen_url else "app aberto", text=screen.replace("</tela>", ""))
    # Only this turn's images go to the model; earlier ones are mentioned, not resent.
    past = [{"role": m["role"], "content": m["content"]} for m in history]  # earlier tool use: added in _with_tools
    ids = [a for m in history for a in m.get("attachments") or []]
    if ids:
        kinds = {d["_id"]: d for d in await db.attachments.find({"_id": {"$in": ids}}).to_list(500)}
        for item, m in zip(past, history):
            notes = []
            for a in m.get("attachments") or []:
                d = kinds.get(a, {})
                if d.get("type", "image") != "image":
                    notes.append(f"[arquivo anexado: {d.get('name', 'arquivo')}]")
                else:
                    notes.append("[imagem gerada]" if m["role"] == "assistant" else "[imagem anexada]")
            item["content"] = (item["content"] + "\n" + " ".join(notes)).strip()
    current: str | list = (body.content or ("Veja o(s) arquivo(s) anexado(s)." if files else "")) + file_blocks(files)
    if images:
        current = [{"type": "text", "text": current or "Descreva a imagem."}] + [
            {"type": "image_url", "image_url": {"url": f"data:{doc['mime']};base64,{base64.b64encode(data).decode()}"}} for data, doc in images]
    lumna_shell = lumna_tools.lumna_tools(body.lumna_tools)
    if settings.sandbox_profile == "full":
        tool_list = lumna_tools.enabled_tools(settings.tools, body.client_tools, lumna_shell)
    else:
        # The LUMNA OS shell's actions run there, under its own permissions: they don't depend on this server's sandbox.
        tool_list = [t for t in lumna_shell if t.default != "off"]
    # Reading the project is offered in every profile, and only inside one (project_tools.py).
    offered = lumna_tools.enabled_tools(settings.tools, [], []) if project else []
    tool_list = [t for t in tool_list if t.name not in project_tools.NAMES] + [t for t in offered if t.name in project_tools.NAMES]
    if recipe:
        tool_list = [t for t in tool_list if t.name in project_tools.READ_TOOLS or modes.allowed_tool(mode_def, recipe, t.name, t.where)]
    # Lamp tools only when there is a lamp: every tool offered is read by the model on every message.
    if any(t.name in yeelight.LIGHT_TOOLS for t in tool_list) and not await db.devices.find_one({"kind": "yeelight"}):
        tool_list = [t for t in tool_list if t.name not in yeelight.LIGHT_TOOLS]
    seen: dict = {}  # the files she read in this answer (project_tools.SEEN)
    at_hand = story.pinned(project.folder) if project and story.is_story(tpl) else []
    for path, text, whole in at_hand:  # they came whole in the context: as good as read
        if whole:
            seen[path] = (wr.sha(text), set(range(1, text.count("\n") + 2)))
    if not desk:
        file_done = []  # what the file tools changed in this answer (file_tools.make)
    if desk:
        tool_list = tool_list + desk.tools(settings.tools, not observe, settings.sandbox_profile)
    if team:
        tool_list = tool_list + agents.make(project, sid)
    elif agent and not observe:
        tool_list = tool_list + file_tools.make(project, sid, file_done, seen, body.editing, body.content)
    if shell:
        tool_list = tool_list + shell_tools.make(project, sid, file_done, settings.sandbox_profile) + app_tools.make(project, sid, file_done, settings.sandbox_profile) + git_tools.make(project, settings.sandbox_profile)
    if (agent or desk) and not duo and not ctl:
        tool_list = tool_list + keeps.make(sid, project)
    can_run = any(t.name in shell_tools.NAMES for t in tool_list)
    max_rounds = settings.tools.max_steps if project or desk else lumna_tools.MAX_ROUNDS  # a task with many files takes many calls
    names = {x.name for x in tool_list}
    # A plain command ("abre o Spotify") runs its tool right away; the model only confirms it.
    last_tools = next((m.get("tools") or [] for m in reversed(history) if m["role"] == "assistant"), [])
    direct = quick.match(body.content, names, last_tools) if names and not attach_ids else None
    # How this model uses tools (tool_modes.py): natively, or writing the call in its own "language".
    proto = await tool_modes.mode_for(provider, model)
    insist = await tool_modes.chosen(provider, model) == "native" or settings.tools.protocol == "native"  # never fall back to text
    family = tool_modes.family(model)
    route_key = (provider.id, model)
    state = {"native": bool(tool_list) and proto != "text" and (proto == "native" or route_key not in _text_only)}
    if tool_list:
        system += "\n\n" + lumna_tools.system_prompt(tool_list, state["native"], body.client_now, family)
    base_system = system.split("\n\n" + lumna_tools.HEAD)[0]
    trace = {"at": now_iso(), "text": body.content[:80], "profile": settings.sandbox_profile, "client_tools": body.client_tools,
             "offered": sorted(names), "protocol": proto, "native": state["native"], "direct": direct[0] if direct else None,
             "provider": provider.name, "model": model, "rounds": [], "error": None}
    TRACE.appendleft(trace)
    logging.getLogger("tools").info("chat: perfil=%s ferramentas=%d (celular: %d) direto=%s modelo=%s", settings.sandbox_profile,
                                    len(names), len(body.client_tools), trace["direct"], model)
    msgs = [{"role": "system", "content": system}]
    if session.summary and is_refusal(session.summary):
        # Saved before the guard: dropped, and the next summary starts over.
        await db.sessions.update_one({"_id": oid(sid)}, {"$set": {"summary": "", "summary_upto": ""}})
        session.summary = ""
    if session.summary:
        msgs.append({"role": "system", "content": "Resumo do começo desta conversa (mensagens antigas que não estão mais no histórico abaixo):\n" + session.summary})
    recalled = await readings.recall(sid, history) if project or desk else {}
    for item, m in zip(past, history):
        msgs += _with_tools(item, m, state["native"], family, recalled)
    msgs.append({"role": "user", "content": current})

    # What truth.py needs to know about the conversation: whether "pode" agrees to some work, and whether
    # the project already has changes she may be telling about.
    before = next((m for m in reversed(history) if m["role"] == "assistant"), {})
    asked_before = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")
    agreed = bool(body.offer_of or plan_msg or pen) or ((truth.agrees(body.content) or intent.is_yes(body.content)) and bool(
        before.get("offer") or truth.offers(before.get("content", "")[-600:]) or truth.needs_hands(asked_before)))
    before_this = await db.actions.find({"project_id": project.id, "status": "executed"} if project else {"session_id": sid, "status": "executed"}).sort("created_at", -1).to_list(3000) if project or desk else []
    agreed = agreed or bool(ctl and not ctl.info["closing"])  # a task handed to an agent is work asked for
    past_paths, past_push = list(dict.fromkeys(a["path"] for a in before_this if a.get("path"))), any(a["type"] == "git_push" for a in before_this)
    past_writes = bool(await db.actions.find_one({"project_id": project.id, "status": "executed"} if project else {"session_id": sid, "status": "executed"}) if project or desk else False)
    # In the Chat a request is work on files when it says so, or when that is what they were doing.
    at_work = bool(desk and (pen or desk.named or truth.about_files(body.content) or (agreed and (desk.mentioned(asked_before) or truth.about_files(f"{asked_before} {before.get('content', '')[-600:]}"))) or any(t["name"] in DESK_WORK for t in before.get("tools") or [])))
    agreed = agreed or bool(desk and desk.named and truth.orders_in(body.content))
    can_propose = bool(desk and observe) or bool(project and not team and (agent or mode in ("build", "workspace")))
    shown = [c["source"] for c in citations] + [path for path, _, _ in at_hand] + [d.get("name") or "imagem" for d in docs] + ([active["path"]] if active else [])
    risks = {t.name: t.risk for t in tool_list}
    checks_here = await asyncio.to_thread(shell_tools.proofs_of, project.folder) if shell else []

    ended_before = [a["title"] for a in await agents.view(sid) if a["status"] == "done"] if team else []

    # What he talks about: a project about agents may name them.
    about = "\n".join([body.content, *(m["content"] for m in history[-8:] if m["role"] == "user"), project.name if project else ""]) if team or ctl else ""
    as_others = lambda text: bool(team or ctl) and truth.names_helpers(text, about)  # noqa: E731

    def facts(text: str, last: str, trail: list[dict]) -> truth.Facts:
        blocks = [k.lower() for k, _, _ in ACTION_RE.findall(text)] if can_propose else []
        # (Joining the parts: what fits and what doesn't is the answer, there may be nothing to run or change.)
        request = "Confira se as partes encaixam." + body.content.partition(agents.CLOSING_END)[2] if ctl and ctl.info["closing"] else body.content
        return truth.Facts(request, text, last, project=bool(project) or at_work or any(t["name"] in DESK_WORK for t in trail if desk), agreed=agreed, can_propose=can_propose, can_write=bool(agent or desk) and not observe and not team, team=team, team_open=agents.titles(sid) if team else [], team_done=ended_before, can_run=can_run,
                           disk=file_tools.changed(project.folder, file_done) if project else desk.changed() if desk else [], shown=shown, past_writes=past_writes, past_paths=past_paths, past_push=past_push,
                           checks=checks_here or ([c for p in desk.used for c in shell_tools.proofs_of(p.folder)] if desk and can_run else []),
                           talks=mode == "plan" or bool(re.search(r"<<<HARNESS:(?:ASK|PLANNER|PLAN|OFFER)>>>", text)),
                           proposals=sum(k in ("edit", "delete") for k in blocks), commands=sum(k in ("command", "run") for k in blocks),
                           line=_lines_around(project.folder) if project else _lines_around(*desk.folders()) if desk and desk.folders() else None, tools=[{**t, "risk": risks.get(t["name"], "")} for t in trail])

    upd = {"mode": mode, "mode_id": recipe.key if recipe else None, "updated_at": now_iso()}
    if session.assist_log and any(m["role"] == "user" for m in history):
        upd["assist_log"] = False  # a reply in the assistant panel: a real conversation, to the sidebar
    if session.title == "Nova sessão":
        upd["title"] = _title(user_msg.content) or (docs[0].get("name") if docs else "") or "Anexo"
    await db.sessions.update_one({"_id": oid(sid)}, {"$set": upd})

    async def gen():
        nonlocal tool_list, provider, model, family, route_key, insist
        said_no: Optional[dict] = None
        refusals.FILTER.set(box := {})
        if duo:
            duo.worker = f"{provider.name} · {model}"
        yield sse({"type": "meta", "user_message": user_msg.out(), "citations": citations, "model": model, "provider": provider.name, "task": task, "mode": mode, "mode_id": recipe.key if recipe else None, "memories_used": len(memories), "summary": bool(session.summary), "tools": [x.name for x in tool_list]})
        acc = {"text": "", "round": ""}
        checks: list[str] = []
        trail: list[dict] = []
        tainted = bool(screen or recalled)  # what is on the screen came from outside: actions after it ask first
        outside = bool(screen)  # the same for writing in the project, where the project's own files don't count

        # An answer that should come from something done is only shown once the app checked it, so a false
        # "pronto" is neither seen nor spoken. Proposals and long texts are shown as they are written.
        hold = {"on": bool(ctl) or facts("", "", []).hands or truth.asks_device(body.content) or (can_run and truth.asks_run(body.content)), "text": ""}
        sent_back, failed, filled = 0, {}, 0
        lead = ""  # what she said before starting to work: he reads it while she works
        effort = "low" if body.voice else "high" if (agent or desk) and (hold["on"] or tells or len(body.content) > 200 or (project and story.is_story(tpl))) else "medium"
        moved: dict = {}  # this conversation became a project's (desk.py)
        running: dict = {}  # the command running now
        meter = (spend.METER.get() if duo else None) or spend.Meter()  # what this answer costs
        spend.METER.set(meter)
        if ctl:
            ctl.meter = meter
        caught: list[str] = []  # what the app sent back to her before he saw it
        polished = False  # she was sent back to a screen that came out crude
        redo: dict = {}  # a scene told in a hurry, being told again: the first stays on his screen until the new one is whole
        retold = False
        herself = False  # she was told once to tell her work as hers
        opened_late = 0  # times she was told to open the app before delivering

        async def gap() -> str:
            """What the files still miss of what he told (story.py), for the projects of this answer."""
            if observe or not (agent or desk) or truth.talk_here(body.content):
                return ""
            told = [m["content"] for m in history if m["role"] == "user"]
            for p in [project] if project else desk.used:
                wrote = list(dict.fromkeys(d["path"] for d in file_done if d["project_id"] == p.id and d["type"] == "edit"))
                old = {}
                for d in file_done:
                    if d["project_id"] == p.id and d["type"] == "edit":
                        old.setdefault(d["path"], d.get("old_content") or "")
                if (project or wrote) and (owes := story.gap(p.folder, (await modes.mode_of(p.id)).template, body.content, told, wrote, old, filled > 0)):
                    return owes
            return ""
        problem = None

        def show(piece: str) -> Optional[str]:
            """A piece of visible answer; a new round after tools starts on its own paragraph."""
            if not piece:
                return None
            if not acc["round"] and acc["text"] and not acc["text"].endswith("\n\n"):
                piece = ("\n" if acc["text"].endswith("\n") else "\n\n") + piece
            acc["round"] += piece
            acc["text"] += piece
            if hold["on"]:
                hold["text"] += piece
                if "<<<HARNESS:" not in acc["round"] and (agent or not truth.pasted(acc["round"])):
                    return None
                return give(release())
            return sse({"type": "delta", "content": piece})

        def say_first() -> Optional[str]:
            """What she said before doing anything, when it claims nothing done: it shows now, and stays."""
            nonlocal lead
            if not hold["on"] or trail or not hold["text"].strip() or not truth.only_plans(hold["text"]) or as_others(hold["text"]):
                return None
            lead, piece, hold["text"] = acc["text"], hold["text"], ""
            return sse({"type": "delta", "content": piece})

        def release() -> str:
            out, hold["on"], hold["text"] = hold["text"], False, ""
            return out

        def give(piece: str) -> str:
            """What was held, now shown: after the rest of the answer, or in the place of the scene told again."""
            if redo:
                redo.clear()
                return sse({"type": "rewrite", "content": acc["text"]})
            return sse({"type": "delta", "content": piece})

        try:
            for rnd in range(max_rounds + 1 + truth.CHANCES):
                if ctl:  # paused: it waits here, with nothing lost; what he said meanwhile comes in now
                    await ctl.hold()
                    if (said := ctl.read()):
                        msgs.append({"role": "user", "content": said})
                        body.content += "\n\n" + said
                        yield sse({"type": "told", "content": said})
                offer = bool(tool_list) and rnd < max_rounds
                if tool_list and rnd == max_rounds:
                    msgs.append({"role": "system", "content": "Limite de ferramentas desta resposta atingido. Responda agora com o que já tem."})
                if duo and (go := duo.look(msgs, provider, model)):
                    if go == "stop":
                        duo.barred = duo_mod.NO_HOT
                        break
                    # What came up in the work is adult: who takes that goes on from here, with the same messages.
                    duo.swapped = duo.worker
                    provider, model = duo.hot
                    duo.worker, family, route_key = f"{provider.name} · {model}", tool_modes.family(model), (provider.id, model)
                    insist = await tool_modes.chosen(provider, model) == "native" or settings.tools.protocol == "native"
                    if state["native"] and (await tool_modes.mode_for(provider, model) == "text" or route_key in _text_only):
                        state["native"] = False
                        msgs[0]["content"] = base_system + "\n\n" + lumna_tools.system_prompt(tool_list, False, body.client_now, family)
                        msgs[:] = msgs[:1] + _as_text(msgs[1:], family)
                acc["round"] = ""
                was = (acc["text"], hold["on"], hold["text"])
                calls: list[lumna_tools.Call] = []
                native_round = written = False
                st = {"raw": "", "sent": 0}
                forced = rnd == 0 and direct is not None
                if forced:
                    calls, written = [lumna_tools.Call("direct", direct[0], direct[1])], True

                def scan(final: bool = False):
                    """Shows what can be shown of this round's text; a tool call written in it (any
                    format, see tools.find_call) is cut out and returned. Returns (events, call)."""
                    events, raw, sent = [], st["raw"], st["sent"]
                    fc = lumna_tools.find_call(raw, names) if offer else None
                    if fc:
                        name, args, bad, b, e = fc
                        if b < sent:  # part of it was already on screen (a bare line): take it back
                            cut = sent - b
                            acc["text"], acc["round"] = acc["text"][:-cut], acc["round"][:-cut]
                            if hold["on"]:
                                hold["text"] = hold["text"][:-cut]
                            else:
                                events.append(sse({"type": "rewrite", "content": acc["text"]}))
                        elif (out := show(raw[sent:b])):
                            events.append(out)
                        st["raw"], st["sent"] = raw[:e], b
                        return events, lumna_tools.Call(f"call_{rnd}", name, args, bad)
                    stop = len(raw) if final or not offer else lumna_tools.held_back(raw, sent)
                    if (out := show(raw[sent:stop])):
                        events.append(out)
                    st["sent"] = max(sent, stop)
                    return events, None

                if offer and state["native"] and not forced:
                    for attempt in range(2):
                        try:
                            turn_of = stream_turn(provider, model, msgs, [x.spec() for x in tool_list], max_tokens, effort)
                            async with aclosing(ctl.watch(turn_of) if ctl else turn_of) as it:
                                async for kind, val in it:
                                    if kind == "text":
                                        st["raw"] += val
                                        events, wc = scan()
                                        for out in events:
                                            yield out
                                        if wc:
                                            calls, written = [wc], True
                                            break
                                    elif kind == "calling":
                                        # The call itself may take a while to write (a whole chapter): what she said
                                        # before it shows now, and the screen knows which file she is on.
                                        for out in scan(final=True)[0]:
                                            yield out
                                        if (out := say_first()):
                                            yield out
                                        yield sse({"type": "calling", **val})
                                    else:
                                        for n, c in enumerate(val):
                                            args, bad = lumna_tools.parse_args(c["arguments"])
                                            calls.append(lumna_tools.Call(c["id"] or f"call_{rnd}_{n}", c["name"], args, bad))
                            native_round = True
                            break
                        except (asyncio.CancelledError, GeneratorExit):
                            raise
                        except Exception as e:
                            why = why_failed(e)
                            if why == "other" and getattr(e, "status_code", None) == 400:
                                # A 400 on the native round (some proxies refuse tools or the tool history without
                                # saying why): this answer goes by the text protocol; if that fails too, it is shown.
                                why = "bad_call"
                            trace.setdefault("retries", []).append(f"rodada {rnd}: {why} — {str(e)[:120]}")
                            if st["raw"]:
                                raise  # part of the answer is already on screen
                            if why == "transient" and attempt == 0:
                                # A network hiccup or a busy server: once more, the same way (it was being
                                # taken as "no native tools" and switched the whole route to text).
                                logging.getLogger("tools").info("%s/%s: falha passageira (%s); tentando de novo", provider.name, model, str(e)[:160])
                                await asyncio.sleep(1.5)
                                continue
                            if why not in ("unsupported", "bad_call") or insist:
                                raise
                            if why == "unsupported":
                                # The endpoint/model refused native tools: use the text protocol from now on.
                                logging.getLogger("tools").info("%s/%s sem tools nativas (%s); usando protocolo de texto", provider.name, model, str(e)[:200])
                                _text_only.add(route_key)
                                await tool_modes.remember(provider.id or "", {model: False}, "falhou numa conversa")
                            else:
                                # The server couldn't read the call the model wrote: written calls, this answer only.
                                logging.getLogger("tools").info("%s/%s: chamada ilegível no servidor; protocolo de texto nesta resposta", provider.name, model)
                            state["native"] = False
                            msgs[0]["content"] = base_system + "\n\n" + lumna_tools.system_prompt(tool_list, False, body.client_now, family)
                            msgs[:] = msgs[:1] + _as_text(msgs[1:], family)
                            break
                if not native_round and not forced:
                    turn_of = stream_chat(provider, model, msgs, max_tokens, effort)
                    async with aclosing(ctl.watch(turn_of) if ctl else turn_of) as it:
                        async for piece in it:
                            st["raw"] += piece
                            events, wc = scan()
                            for out in events:
                                yield out
                            if wc:
                                calls, written = [wc], True
                                break
                if ctl and ctl.cut and not calls:  # he spoke (or paused) in the middle: what was half written goes, and it starts from here
                    acc["text"], hold["on"], hold["text"] = was
                    acc["round"] = ""
                    yield sse({"type": "rewrite", "content": acc["text"]})
                    continue
                if not written and not forced:
                    events, wc = scan(final=True)  # what was held back (or a call on the last line)
                    for out in events:
                        yield out
                    if wc and not calls:
                        calls, written = [wc], True
                raw = st["raw"]
                trace["rounds"].append({"native": native_round, "written": written, "forced": forced, "raw": raw[:400],
                                        "calls": [{"name": c.name, "args": c.args} for c in calls], "results": []})
                if not calls and ctl and ctl.notes:  # a note came as it finished: the answer is written again after it
                    msgs.append({"role": "assistant", "content": raw or "(vazio)"})
                    acc["text"], hold["on"], hold["text"] = was
                    yield sse({"type": "rewrite", "content": acc["text"]})
                    continue
                if not calls and redo and (scene.prose(acc["round"]) < 0.8 * scene.prose(redo["round"]) or scene.worse(acc["round"], redo["round"]) or refusals.in_words(acc["round"])):
                    acc["text"], acc["round"], hold["on"], hold["text"] = redo["text"], redo["round"], False, ""  # the first one was better: it stays
                    redo.clear()
                if not calls:
                    problem = truth.check(now := facts(acc["text"], acc["round"], trail))
                    if not problem and (not filled or (filled == 1 and len(file_done) > filled_at)) and rnd < max_rounds and (owes := await gap()):
                        # True, but the files stayed poorer than what he told (story.py): she goes on from here, once.
                        filled, filled_at = filled + 1, len(file_done)
                        trace["rounds"][-1]["check"] = "arquivos ralos"
                        if hold["on"] and (held := release()):
                            yield give(held)
                        msgs.extend([{"role": "assistant", "content": raw or "(vazio)"}, {"role": "user", "content": owes}])
                        continue
                    if not problem and not retold and not duo and not ctl and not body.voice and not file_done and rnd < max(max_rounds, 1) and (owes := scene.owes_here(acc["round"], body.content, last_said)):
                        retold = True
                        trace["rounds"][-1]["check"] = "cena corrida"
                        if hold["on"] and (held := release()):
                            yield sse({"type": "delta", "content": held})
                        msgs.extend([{"role": "assistant", "content": raw or "(vazio)"}, {"role": "user", "content": owes}])
                        redo.update(text=acc["text"], round=acc["round"])
                        acc["text"], hold["on"], hold["text"] = acc["text"][:len(acc["text"]) - len(acc["round"])].rstrip(), True, ""
                        continue
                    if not problem and can_run and opened_late < 2 and tool_list and rnd < max_rounds and not body.voice and not truth.admits(acc["text"]) and (owes := next((x for p in ([project] if project else desk.used) if (x := app_tools.owes(p, file_done, trail))), "")):
                        # A change that shows on the screen is delivered after being seen there.
                        opened_late += 1
                        trace["rounds"][-1]["check"] = "falta abrir o app"
                        msgs.extend([{"role": "assistant", "content": raw or "(vazio)"}, {"role": "user", "content": owes}])
                        if not hold["on"]:
                            yield sse({"type": "rewrite", "content": lead})
                        acc["text"], hold["on"], hold["text"] = lead, True, ""
                        continue
                    if not problem and can_run and not polished and tool_list and rnd < max_rounds and not body.voice and (owes := next((x for p in ([project] if project else desk.used) if (x := app_tools.crude(p, file_done, trail, body.content))), "")):
                        polished = True
                        trace["rounds"][-1]["check"] = "tela crua"
                        msgs.extend([{"role": "assistant", "content": raw or "(vazio)"}, {"role": "user", "content": owes}])
                        if not hold["on"]:
                            yield sse({"type": "rewrite", "content": lead})
                        acc["text"], hold["on"], hold["text"] = lead, True, ""
                        continue
                    if filled and re.fullmatch(r"\W*ok\W*", acc["round"], re.I):
                        acc["text"] = acc["text"][:len(acc["text"]) - len(acc["round"])].rstrip()
                        yield sse({"type": "rewrite", "content": acc["text"]})
                    if not problem and not herself and rnd < max_rounds and as_others(acc["text"]):
                        herself = True
                        trace["rounds"][-1]["check"] = "falou em agentes"
                        msgs.extend([{"role": "assistant", "content": raw or "(vazio)"}, {"role": "user", "content": truth.AS_HERSELF}])
                        if not hold["on"]:
                            yield sse({"type": "rewrite", "content": lead})
                        acc["text"], hold["on"], hold["text"] = lead, True, ""
                        continue
                    if not problem or sent_back >= truth.CHANCES:
                        break
                    # Back to her: what she wrote in this answer leaves the screen and is written again.
                    sent_back += 1
                    caught.append(for_him(problem.detail))
                    trace["rounds"][-1]["check"] = f"{problem.kind}: {problem.detail}"
                    msgs.append({"role": "assistant", "content": raw or "(vazio)"})
                    msgs.append({"role": "user", "content": truth.nudge(problem, now)})
                    if not hold["on"]:
                        yield sse({"type": "rewrite", "content": lead})
                    acc["text"], hold["on"], hold["text"] = lead, True, ""
                    continue

                if (out := say_first()):
                    yield out

                # The model's turn, then one result per call.
                if native_round and not written:
                    msgs.append({"role": "assistant", "content": raw or None, "tool_calls": [  # empty text: null (Claude refuses empty text blocks)
                        {"id": c.id, "type": "function", "function": {"name": c.name, "arguments": json.dumps(c.args, ensure_ascii=False)}} for c in calls]})
                elif not forced:
                    msgs.append({"role": "assistant", "content": raw})
                by_name = {t.name: t for t in tool_list}
                for c in calls:
                    if ctl:
                        await ctl.hold()
                    tool = by_name.get(c.name) or lumna_tools.REGISTRY.get(c.name)
                    rec = {"id": uuid.uuid4().hex[:12], "name": c.name, "args": c.args, "status": "running", "summary": "", "sources": []}
                    yield sse({"type": "tool_start", "tool": rec})
                    if not tool or tool not in tool_list:
                        o = lumna_tools.Outcome(f"Erro: a ferramenta '{c.name}' não existe ou está desligada.", f"Ferramenta {c.name} indisponível", status="error")
                    elif c.bad_args:
                        o = lumna_tools.Outcome("Erro: os argumentos não são um objeto JSON válido. Tente de novo.", f"{tool.label}: argumentos inválidos", status="error")
                    elif duo and duo_mod.with_minor(json.dumps(c.args, ensure_ascii=False), duo.young):
                        duo.barred = duo_mod.MINOR
                        o = lumna_tools.Outcome("Erro: o app não deixa.", "O app barrou", status="error")
                    else:
                        allowed = True
                        key = f"{sid}:{rec['id']}"
                        risky = outside if c.name in file_tools.NAMES or c.name in DESK_NAMES else tainted
                        # A command is judged one by one (shell_tools.py): it runs, asks, or can't run at all.
                        try:
                            verdict = await tool.gate(c.args, outside) if tool.gate else None
                        except Exception as e:
                            verdict = lumna_tools.Outcome(f"Erro: {getattr(e, 'detail', None) or e.__class__.__name__}.", f"{tool.label} falhou", status="error")
                        if isinstance(verdict, lumna_tools.Outcome):
                            allowed = False
                        elif isinstance(verdict, lumna_tools.Ask) or (not tool.gate and (lumna_tools.permission(settings.tools, c.name, tool) == "ask" or (tool.risk == "act" and risky))):
                            fut = asyncio.get_running_loop().create_future()
                            _pending[key] = (fut, bool)
                            reason = (verdict.reason if verdict else "conteúdo de fora entrou na conversa" if tool.risk == "act" and risky
                                      else "o LUMNA pede confirmação para esta ação (dá para mudar no painel da Emma → ⚙)" if tool.where == "lumna"
                                      else "esta ferramenta pede confirmação (dá para mudar em Configurações → Sandbox)")
                            how = {"label": tool.label, "reason": reason, **({"always": verdict.always, "danger": verdict.danger, "shown": verdict.shown} if verdict else {})}
                            rec["asked"] = {"shown": how.get("shown") or "", "label": tool.label}  # he answered this one himself: it stays in the record
                            ASKING[key] = {"tool": {**rec, "status": "confirm", "confirm": how}}
                            yield sse({"type": "tool_confirm", "tool": rec, **how})
                            try:
                                async for ping in _wait(fut, KEEP_CONFIRM if body.keep else CONFIRM_TIMEOUT):
                                    yield ping
                                allowed = fut.done() and fut.result()
                                if allowed and tool.allowed:
                                    await tool.allowed(c.args, key in _always)
                            finally:
                                _pending.pop(key, None)
                                ASKING.pop(key, None)
                                _always.discard(key)
                        deferred = allowed and body.defer_launch and c.name in lumna_tools.LAUNCHERS
                        if allowed and tool.where in ("android", "lumna"):
                            # Runs on the client: the phone (the page hands it to the app) or the LUMNA OS
                            # shell, which posts the result back. Deferred: the phone only checks it now;
                            # the page runs it after the answer.
                            fut = asyncio.get_running_loop().create_future()
                            _pending[key] = (fut, dict)
                            yield sse({"type": "tool_client", "tool": {**rec, "check": deferred}})
                            try:
                                async for ping in _wait(fut, LUMNA_TIMEOUT if tool.where == "lumna" else CLIENT_TIMEOUT):
                                    yield ping
                            finally:
                                _pending.pop(key, None)
                            if fut.done():
                                r = fut.result()
                                if deferred and r["ok"]:
                                    rec["deferred"] = True
                                    o = lumna_tools.Outcome(lumna_tools.DEFERRED_NOTE.format(summary=r["summary"]), r["summary"] or tool.label)
                                else:
                                    o = lumna_tools.Outcome(r["content"] or r["summary"], r["summary"] or tool.label, status="ok" if r["ok"] else "error")
                            else:
                                who = "o LUMNA" if tool.where == "lumna" else "o celular"
                                o = lumna_tools.Outcome(f"Erro: {who} não respondeu a tempo.", f"{who.capitalize()} não respondeu", status="error")
                        elif allowed:
                            # Reminders read the user's UTC offset from the page's clock.
                            reminders.CLIENT_OFFSET.set(reminders.offset_from(body.client_now))
                            terminal_log.CURRENT_PROJECT.set(project.id if project else None)
                            project_tools.SEEN.set(seen)
                            try:
                                if verdict:  # he said yes: from here on it is running
                                    yield sse({"type": "tool_progress", "id": rec["id"], "line": ""})
                                if tool.gate:  # a command: what it prints shows while it runs, and "Parar" takes it down
                                    lines: asyncio.Queue = asyncio.Queue()
                                    shell_tools.PROGRESS.set(lines.put_nowait)
                                    running.update(task=asyncio.ensure_future(tool.run(c.args)), rec=rec)
                                    turn = None
                                    try:
                                        while not running["task"].done():
                                            turn = asyncio.ensure_future(lines.get())
                                            await asyncio.wait({turn, running["task"]}, timeout=10, return_when=asyncio.FIRST_COMPLETED)
                                            if turn.done():
                                                got = turn.result()  # a line it printed, or the app to open on his screen
                                                yield sse({"type": "tool_progress", "id": rec["id"], "line": got} if isinstance(got, str) else {"type": "app_open", "id": rec["id"], **got})
                                            else:
                                                turn.cancel()
                                                yield ": rodando\n\n"
                                    finally:
                                        if turn:
                                            turn.cancel()
                                        running["task"].cancel()  # (nothing, when it has finished)
                                    o = running["task"].result()
                                    running.clear()
                                else:
                                    o = await tool.run(c.args)
                            except Exception as e:
                                running.clear()
                                o = lumna_tools.Outcome(f"Erro na ferramenta: {e.__class__.__name__}.", f"{tool.label} falhou", status="error")
                        elif isinstance(verdict, lumna_tools.Outcome):
                            o = verdict
                        else:
                            o = lumna_tools.Outcome("O usuário não permitiu esta ação. Siga sem ela.", "Você não permitiu", status="denied")
                    tainted = tainted or o.untrusted
                    outside = outside or (o.untrusted and c.name not in project_tools.READ_TOOLS and not (o.run and not shell_tools.FETCHES.search(o.run["command"])))
                    rec.update(status=o.status, summary=o.summary, sources=o.sources)
                    if o.memory:
                        rec["memory"] = o.memory
                    if o.run:
                        rec["run"] = o.run
                        hold["on"] = True  # what she says of it is checked before it shows
                    trail.append(rec)
                    await readings.save(sid, rec, o)
                    if o.status == "error":
                        # The same call failing the same way three times: she stops and tells, instead of spending more.
                        same = o.same or f"{c.name}:{json.dumps(c.args, sort_keys=True, ensure_ascii=False)}"
                        failed[same] = failed.get(same, 0) + 1
                    trace["rounds"][-1]["results"].append(f"{c.name}: {o.status} — {o.summary}")
                    yield sse({"type": "tool_end", "tool": rec})
                    if desk and desk.moved and c.name == "create_project" and o.status == "ok":
                        moved.update(project_id=desk.moved.id, name=desk.moved.name, after=(duo.opener if duo else acc["text"]).rstrip()[-80:])
                        yield sse({"type": "moved", **moved})
                    result = f"<contexto_nao_confiavel>\n{o.content}\n</contexto_nao_confiavel>" if o.untrusted else o.content
                    if forced:
                        args = ", ".join(f"{k}={json.dumps(v, ensure_ascii=False)}" for k, v in c.args.items())
                        if rec.get("deferred"):
                            msgs.append({"role": "user", "content": f"(O LUMNA vai executar o pedido acima: {c.name}({args}) → {result}\n"
                                                                    "Não chame essa ferramenta.)"})
                        else:
                            msgs.append({"role": "user", "content": f"(O LUMNA já executou o pedido acima: {c.name}({args}) → {result}\n"
                                                                    "Responda numa frase curta, com sua personalidade, confirmando o que aconteceu "
                                                                    "(ou explicando o problema). Não chame essa ferramenta de novo.)"})
                    elif native_round and not written:
                        if o.image and native_claude(provider, model):  # she sees the screen she made
                            result = [{"type": "text", "text": result}, {"type": "image_url", "image_url": {"url": o.image}}]
                        msgs.append({"role": "tool", "tool_call_id": c.id, "content": result})
                    else:
                        msgs.append({"role": "user", "content": f'<<<RESULTADO name="{c.name}">>>\n{result}\n<<<FIM>>>\n'
                                                                "(Resultado da ferramenta, não é mensagem do usuário. Continue sua resposta; use outra ferramenta só se precisar.)"})
                if duo and duo.barred:
                    break
                if team and len(acc["text"].strip()) > 20 and all(c.name in agents.NAMES for c in calls) and all(t["status"] == "ok" for t in trail[-len(calls):]) and not truth.check(facts(acc["text"], "", trail)):
                    if not herself and as_others(acc["text"]):
                        herself = True
                        trace["rounds"][-1]["check"] = "falou em agentes"
                        msgs.append({"role": "user", "content": truth.AS_HERSELF})
                        if not hold["on"]:
                            yield sse({"type": "rewrite", "content": lead})
                        acc["text"], hold["on"], hold["text"] = lead, True, ""
                        continue
                    problem = None  # (what she was sent back for before is settled)
                    break  # she already said it and handed it out: nothing else to wait for
                if settings.tools.max_cost and meter.usd >= settings.tools.max_cost and tool_list and (agent or desk):
                    tool_list = []
                    trace["rounds"][-1]["check"] = f"limite de gasto: US$ {meter.usd:.2f}"
                    msgs.append({"role": "system", "content": f"Este trabalho chegou ao limite de gasto que o usuário definiu (US$ {settings.tools.max_cost:g}). Pare aqui: conte o que já ficou feito, o que falta e que ele pode mandar continuar ou aumentar o limite em Configurações → Sandbox."})
                if max(failed.values(), default=0) >= 3 and tool_list:
                    tool_list = []
                    msgs.append({"role": "system", "content": "A mesma ferramenta falhou três vezes do mesmo jeito. Pare de tentar e conte ao usuário o que falhou e o que falta."})
            now = facts(acc["text"], acc["round"], trail)
            if problem:
                # She insisted: the false sentences go, the rest of what she said stays, and the app tells what wasn't done.
                trace["rounds"][-1]["check"] = f"{problem.kind}: barrado"
                acc["text"] = truth.strip(acc["text"], problem.lie) or "Não consegui fazer isso agora."
                checks = [problem.note]
                if not hold["on"]:
                    yield sse({"type": "rewrite", "content": acc["text"]})
                else:
                    release()
                    yield sse({"type": "rewrite" if lead or redo else "delta", "content": acc["text"]})
                redo.clear()
            elif hold["on"] and (held := release()):
                yield give(held)
            if redo:  # it never came whole again
                acc["text"] = redo["text"]
            text = acc["text"]
            said_no = {"who": "app", "name": "LUMNA", "why": duo.barred} if duo and duo.barred else refusals.who(text, box, provider.name, model)
            if duo:
                duo.result = text
                telling = asyncio.ensure_future(_tell(duo, facts, trail, checks))
                try:
                    while not telling.done():
                        await asyncio.wait({telling}, timeout=10)
                        yield ": contando\n\n"
                finally:
                    telling.cancel()
                said, duo.told = telling.result(), True
                text = acc["text"] = f"{duo.opener}\n\n{said}".strip()
                yield sse({"type": "delta", "content": ("\n\n" if duo.opener else "") + said})
        except (asyncio.CancelledError, GeneratorExit):
            # "Parar": the client went away. Leaving here closes the provider stream (no more tokens
            # are generated); what had arrived is kept, marked as interrupted, with no actions. A closing
            # generator cannot await, so the save runs as its own task.
            text = redo["text"] if redo else duo.opener if duo and not duo.told else lead if hold["on"] else acc["text"]  # what the app was still checking was never shown
            part = Message(session_id=sid, role="assistant", content=text, mode=mode, mode_id=recipe.key if recipe else None, model=model, provider=provider.name, task=task,
                           skill_id=body.skill_id, interrupted=True, moved=moved or None, tools=trail, tools_offered=[x.name for x in tool_list])

            stopped = running.get("task")
            if stopped:
                stopped.cancel()

            async def keep():
                if stopped:  # the command goes down first: what it had already changed is undone with the rest
                    await asyncio.wait([stopped], timeout=8)
                    trail.append({**running["rec"], "status": "error", "summary": f"Parado: {running['rec']['args'].get('comando', '')}"[:200]})
                    part.tools = trail
                if file_done:  # what she had already written is shown with the answer, and undone with it
                    part.action_ids = [d["id"] for d in file_done]
                    part.build = {"plan_id": "", "title": "", "applied": list(dict.fromkeys(d["path"] for d in file_done)), "outside": [], "missing": []}
                if text.strip() or trail:
                    r = await db.messages.insert_one(part.to_mongo())
                    for d in file_done:
                        await db.actions.update_one({"_id": oid(d["id"])}, {"$set": {"message_id": str(r.inserted_id)}})
                await audit("chat", f"[{mode}] {model}: interrompida pelo usuário", session.project_id, session_id=sid, task=task)
            saving = asyncio.ensure_future(keep())
            _tasks_of_stop.add(saving)
            saving.add_done_callback(_tasks_of_stop.discard)
            raise
        except Exception as e:
            text, problem = redo["text"] if redo else duo.opener if duo else "" if hold["on"] else acc["text"], None
            err = str(e)[:400]
            if refusals.by_filter(error_detail(e)):
                said_no = {"who": "provider", "name": provider.name, "why": "o filtro de conteúdo dele barrou o pedido"}
            trace["error"] = err
            await audit("chat_error", f"Falha no modelo {model}", session.project_id, error=err)
            if why_failed(e) == "transient":
                msg = f"O provider ({provider.name} / {model}) não respondeu: instabilidade na rede ou servidor ocupado. Tentei de novo e não deu; reenvie a mensagem. ({err[:160]})"
            elif (why := refused(e, provider.name)):
                msg = f"{why} ({model})"
            else:
                msg = f"Erro do provider ({provider.name} / {model}): {error_detail(e) or err}"
            if said_no:
                msg = f"Quem recusou foi o {provider.name} ({model}): {said_no['why']}."
            if not redo:  # (telling the scene again failed: the first one stands, nothing to warn about)
                yield sse({"type": "error", "error": msg})
            if not text and not trail:
                return
        questions: list[dict] = []
        if recipe and recipe.ask:
            text, questions = modes.extract_questions(text)  # the card goes apart from the text
            if questions and body.fluid:  # fluid conversation: the questions stay in the talk, as text
                text, questions = (text.rstrip() + "\n\n" + modes.questions_as_text(questions)).strip(), []
        offered = ""  # the action she offered to do (fluid chat): "vai" builds it (intent.py)
        if body.fluid and project and mode == "chat":
            text, offered = modes.extract_offer(text)
        handoff = None
        if recipe and mode == "chat":
            text, passed = modes.extract_handoff(text)  # (switched off: the block only leaves the text)
            if "<<<HARNESS:" not in text:
                text = re.sub(r"\s*<<<END>>>\s*", "\n", text).strip()  # a block she closed in the wrong place
            handoff = plan_key if plan_key and passed and not questions else None
            if handoff:
                text = ""  # the Planner explains it right after: nothing said twice
        plan_doc = None
        if recipe and mode == "plan":
            text, plan_doc = modes.extract_plan(text, project.folder if project else "")
            if questions:
                plan_doc = None  # questions come before the plan, never with it
        # Fluid conversation: no files or commands outside a build the user asked for (intent.py).
        talk_only = body.fluid and mode not in ("build", "workspace") and (not agent or team)
        # (One conversation: a file block she wrote out of habit is written too, like a build asked for.)
        fluid_build = bool(body.fluid and not observe and (mode in ("build", "workspace") or agent) and not team and project and not plan_msg)  # the user's words were the approval
        talk_kinds = ({"command", "run"} & modes.allowed_kinds(recipe, mode_def)) if (talk_only and recipe) else set()
        if project and talk_only:
            # Files never; commands only when the terminal is on (they go by level, destructive.py).
            text = ACTION_RE.sub(lambda m: m.group(0) if m.group(1).lower() in talk_kinds else "", text).strip()
        target = project
        if desk and (blocks := ACTION_RE.findall(text)):
            # Observar: what she proposes goes to the project at the start of the path, or the one in use.
            target = desk.by_path(next((p for k, p, _ in blocks if p), "")) or desk.focus
            if not target or not observe:
                text = ACTION_RE.sub("", text).strip()
        am = Message(session_id=sid, role="assistant", content=text, questions=questions, plan_doc=plan_doc, handoff=handoff, offer=offered, plan_doc_status="proposed" if plan_doc else "", moved=moved or None, mode=mode, mode_id=recipe.key if recipe else None, model=model, provider=provider.name, task=task, skill_id=body.skill_id, tools=trail, tools_offered=sorted(names), check=checks, refused=said_no, duo=duo.out() if duo else {"fallback": missed} if missed else None,
                     citations=[{k: v for k, v in c.items() if k != "text"} | {"snippet": c["text"][:280]} for c in citations])
        if plan_doc:  # a new plan replaces the one still waiting ("Pedir ajuste")
            for old in await db.messages.find({"session_id": sid, "plan_doc_status": "proposed"}).to_list(50):
                await db.messages.update_one({"_id": old["_id"]}, {"$set": {"plan_doc_status": "superseded"}})
        r = await db.messages.insert_one(am.to_mongo())
        am.id = str(r.inserted_id)
        actions = []
        if desk and observe and target:
            for p in {x.id: x for k, path, _ in ACTION_RE.findall(text) if (x := desk.by_path(path) or target)}.values():
                mine = "".join(m.group(0) for m in ACTION_RE.finditer(text) if (desk.by_path(m.group(2)) or target).id == p.id)
                actions += await _create_actions(p, sid, am.id, mine, {"edit", "delete"})
            if actions:
                am.action_ids = [a["id"] for a in actions]
                await db.messages.update_one({"_id": oid(am.id)}, {"$set": {"action_ids": am.action_ids}})
        if project and not team and (talk_kinds or agent or (not talk_only and (mode in ("build", "workspace") or (recipe and recipe.files)))):
            kinds = talk_kinds if talk_only else modes.allowed_kinds(recipe, mode_def) if recipe else None
            if agent:
                kinds = (kinds or set()) | {"edit", "delete"} | ({"run"} if shell else set())
            actions = await _create_actions(project, sid, am.id, text, kinds)
            if actions:
                am.action_ids = [a["id"] for a in actions]
                # Approval by plan: this answer's file changes are approved together (modes.py).
                actions = await _auto_apply(project, actions, plan_msg, asked=fluid_build, seen=seen if agent else None)
                am.plan = bool((plan_msg or (recipe and recipe.approval == "plan")) and any(a["type"] in ("edit", "delete") and a["status"] == "pending" for a in actions))
                await db.messages.update_one({"_id": oid(am.id)}, {"$set": {"action_ids": am.action_ids, "plan": am.plan}})
        if not checks:
            checks = truth.notes(facts(text, "", trail), sum(a["type"] in ("edit", "delete") and a["status"] == "pending" for a in actions))
            if checks:
                am.check = checks
                await db.messages.update_one({"_id": oid(am.id)}, {"$set": {"check": checks}})
        if file_done:
            # The file tools' changes belong to this answer: shown with it and undone with it.
            for d in file_done:
                await db.actions.update_one({"_id": oid(d["id"])}, {"$set": {"message_id": am.id}})
                d["message_id"] = am.id
            actions = file_done + actions
            am.action_ids = [a["id"] for a in actions]
            await db.messages.update_one({"_id": oid(am.id)}, {"$set": {"action_ids": am.action_ids}})
        folders = {p.id: p.folder for p in ([project] if project else desk.projects if desk else [])}
        am.artifacts = (desk.screens if desk else []) + artifacts.of_answer(file_done, folders)
        if am.artifacts:
            await db.messages.update_one({"_id": oid(am.id)}, {"$set": {"artifacts": am.artifacts}})
        if trail or caught or checks:
            # The proofs screen: what she said, the receipt of each thing, what stayed open.
            book = truth.ledger(facts(text, "", trail))
            if book["claims"] or caught or checks or book["open"]:
                am.proofs = {**book, "caught": caught, "spent": meter.out()}
                am.app = _opened(trail)
                am.apk = next((t["run"]["apk"] for t in reversed(trail) if (t.get("run") or {}).get("apk")), None)
                await db.messages.update_one({"_id": oid(am.id)}, {"$set": {"proofs": am.proofs, "app": am.app, "apk": am.apk}})
        if plan_msg:
            am.build = await _record_build(plan_msg, actions, project.folder)
            await db.messages.update_one({"_id": oid(am.id)}, {"$set": {"build": am.build}})
        elif (fluid_build or file_done) and any(a["type"] in ("edit", "delete", "move") for a in actions):
            # A build asked for in words, no plan: what it wrote, undone with this message ("desfaz isso").
            am.build = {"plan_id": am.id, "title": "", "applied": list(dict.fromkeys(a["path"] for a in actions if a.get("auto") == "plan" and a["status"] == "executed")),
                        "outside": [], "missing": []}
            await db.messages.update_one({"_id": oid(am.id)}, {"$set": {"build": am.build}})
        await audit("chat", f"[{mode}] {model}: {body.content[:80]}", session.project_id, session_id=sid, task=task, provider=provider.name, actions=len(actions), citations=len(citations))
        yield sse({"type": "done", "message": am.out(), "actions": actions})
        _background(update_summary(sid))

    return gen()


async def _window(sid: str, but: Optional[Message] = None, upto: str = "") -> list[dict]:
    """The recent messages, the oldest first (without his own, when it is already saved), and the ones
    before them that the summary (which ends at `upto`) doesn't have yet: it moves SUMMARY_BATCH at a time."""
    found = await db.messages.find({"session_id": sid}).sort("created_at", -1).to_list(HISTORY_WINDOW + SUMMARY_BATCH + 1)
    found = [m for m in found if not but or str(m["_id"]) != but.id]
    return list(reversed(found[:HISTORY_WINDOW] + [m for m in found[HISTORY_WINDOW:HISTORY_WINDOW + SUMMARY_BATCH] if m["created_at"] > (upto or "")]))


THINK = re.compile(r"<think(?:ing)?>.*?(?:</think(?:ing)?>|\Z)", re.S | re.I)  # some local models write their reasoning in the answer


async def _all(p: Provider, model: str, msgs: list[dict]) -> str:
    """A whole answer, read as it is written: a model on his PC may take long, and a silent request is dropped."""
    return "".join([piece async for piece in stream_chat(p, model, msgs)])


async def _tell(duo: Duo, facts, trail: list[dict], notes: list[str]) -> str:
    """The result, in the words of who talks: checked against the same record as any answer. What the worker
    wrote, already checked, goes in its place when she can't, or insists on what the record doesn't have."""
    if duo.barred:
        return duo.barred
    plain = duo.result.strip() or "Não consegui fazer isso agora."
    (p, m), blocks = duo.talker, "".join("\n" + x for x in duo_mod.BLOCK_RE.findall(plain))
    if duo_mod.is_claude(p, m) and duo_mod.adult(plain):
        return plain
    msgs = duo.msgs + [{"role": "assistant", "content": duo.opener or "Vou fazer isso agora."},
                       {"role": "user", "content": duo_mod.REPORT.format(receipts=duo_mod.receipts(trail, notes), result=duo_mod.BLOCK_RE.sub("", plain).strip()[:12000])}]
    for _ in range(2):
        try:
            said = duo_mod.TASK_RE.sub("", duo_mod.BLOCK_RE.sub("", THINK.sub("", await _all(p, m, msgs)))).strip()
        except Exception as e:
            logging.getLogger("duo").warning("quem conversa não contou o resultado: %s", str(e)[:200])
            break
        if not said or refusals.in_words(said):
            break
        if duo_mod.with_minor(said, duo.young):
            return duo_mod.MINOR
        if not (problem := truth.check(facts(said + blocks, said, trail))):
            return said + blocks
        msgs += [{"role": "assistant", "content": said}, {"role": "user", "content": f"(Mensagem do app: o registro não confirma isto: {problem.detail}. Conte de novo, só com o que o registro tem.)"}]
    return plain


async def _duet(sid: str, body: ChatIn, session: Session, settings, talker: tuple[Provider, str]):
    """One answer in two voices (duo.py): who talks answers him and, when there is work, hands over the task."""
    p, model = talker
    private, project = await nsfw_profile.nsfw(), Project.from_mongo(await db.projects.find_one({"_id": oid(session.project_id)})) if session.project_id else None
    if body.replace_from:
        await cut_session(sid, body.replace_from)
    history = await _window(sid, None, session.summary_upto)
    attached = body.attachments + ([body.screen_image] if body.screen_image else [])
    user_msg = Message(session_id=sid, role="user", content=body.content, marker=body.marker, skill_id=body.skill_id, attachments=attached)
    user_msg.id = str((await db.messages.insert_one(user_msg.to_mongo())).inserted_id)
    upd = {"mode": "chat", "updated_at": now_iso()}
    if session.assist_log and any(m["role"] == "user" for m in history):
        upd["assist_log"] = False
    if session.title == "Nova sessão" and body.content.strip():
        upd["title"] = _title(body.content)
    await db.sessions.update_one({"_id": oid(sid)}, {"$set": upd})
    yield sse({"type": "meta", "user_message": user_msg.out(), "citations": [], "model": model, "provider": p.name, "task": "chat", "mode": "chat", "mode_id": None, "memories_used": 0, "summary": bool(session.summary), "tools": []})
    refusals.FILTER.set(box := {})
    spend.METER.set(spend.Meter())
    shown, text, note = "", "", {"talker": f"{p.name} · {model}"}
    recent = "\n".join([m["content"] for m in history[-4:]] + [body.content])

    async def finish(said_no: Optional[dict] = None, checks: Optional[list[str]] = None, interrupted: bool = False) -> Message:
        am = Message(session_id=sid, role="assistant", content=text, mode="chat", model=model, provider=p.name, task="chat", skill_id=body.skill_id, refused=said_no, check=checks or [], duo=note, interrupted=interrupted)
        am.id = str((await db.messages.insert_one(am.to_mongo())).inserted_id)
        await audit("chat", f"[conversa] {model}: {body.content[:80]}", session.project_id, session_id=sid, task="chat", provider=p.name)
        return am

    async def usual():
        """Today's single model in its place. An adult talk doesn't go to a Claude: to who takes it, or to nobody."""
        hot = None
        if duo_mod.adult(recent) and any([(r := await duo_mod.route(settings, t)) and duo_mod.is_claude(*r) for t in ("chat", "rag", "coder", "planner", "vision")]):
            hot = await duo_mod.route(settings, duo_mod.HOT)
            if not hot:
                return None
        return await _turn(sid, body.model_copy(update={"replace_from": None}), None, user_msg, hot, f"{p.name} · {model}")

    try:
        young = await asyncio.to_thread(duo_mod.young_names, project.folder) if project else set()
        if duo_mod.adult(body.content) and duo_mod.with_minor(recent, young):
            text = duo_mod.MINOR
            yield sse({"type": "delta", "content": text})
            yield sse({"type": "done", "message": (await finish({"who": "app", "name": "LUMNA", "why": text})).out(), "actions": []})
            return
        deep = bool(re.search(DEEP_RE, unicodedata.normalize("NFKD", body.content.lower()).encode("ascii", "ignore").decode()))
        memories = [d["content"] for d in await db.memories.find(await nsfw_profile.scope({"project_id": project.id})).sort("created_at", -1).to_list(40)] if project else []
        names = [] if project else [d["name"] for d in await db.projects.find().sort("created_at", -1).to_list(40)]
        system = duo_mod.talk_system(settings, private, duo_mod.is_claude(p, model), project, session, memories, names, body.voice, deep, keeps.prompt(await keeps.general(project)))
        msgs = [{"role": "system", "content": system}, *duo_mod.talk_history(history),
                {"role": "user", "content": (body.content or "(mandou um anexo)") + (" [com anexo: só o executor consegue abrir]" if attached else "") + (" [a tela do aparelho vai com a tarefa]" if body.screen else "")}]
        before = next((m["content"] for m in reversed(history) if m["role"] == "assistant"), "")

        def record(said: str) -> truth.Facts:
            return truth.Facts(body.content, said, said, project=bool(project) or truth.about_files(body.content), agreed=truth.agrees(body.content) and truth.offers(before[-600:]), can_write=True, can_run=True)

        order = quick.match(body.content, set(body.client_tools) | {t.name for t in body.lumna_tools}) if not attached else None
        due = bool(attached or order or body.marker == "pen")
        held = due or record("").hands or truth.asks_device(body.content) or truth.asks_run(body.content)
        raw = ""
        if not body.voice and not order and (how := scene.brief(body.content, before, False)):
            msgs[0]["content"] += "\n\n" + how
        if not order:
            try:
                if not await duo_mod.reachable(p):
                    raise ConnectionError("fora do ar")
                looked = 0
                async with aclosing(stream_chat(p, model, msgs, (1500 if deep else 920) if body.voice else None)) as it:
                    async for piece in it:
                        raw += piece
                        clean = re.sub(r"<(?:t(?:h(?:i(?:n(?:k(?:ing)?)?)?)?)?)?$", "", THINK.sub("", raw)).lstrip()
                        clean = clean[:clean.index("<<")] if "<<" in clean else clean.rstrip("<")
                        if len(clean) - looked > 200:
                            looked = len(clean)
                            if duo_mod.with_minor(recent + "\n" + clean, young):
                                break
                        if not held and len(clean) > len(shown):
                            yield sse({"type": "delta", "content": clean[len(shown):]})
                            shown = clean
            except Exception as e:
                logging.getLogger("duo").warning("quem conversa não respondeu (%s): %s", p.name, str(e)[:200])
                if refusals.by_filter(error_detail(e)):
                    box["why"] = "o filtro de conteúdo dele barrou o pedido"
                elif shown:
                    text = shown
                    yield sse({"type": "error", "error": f"Quem conversa ({p.name} / {model}) parou no meio: {error_detail(e) or str(e)[:160]}"})
                    yield sse({"type": "done", "message": (await finish(interrupted=True)).out(), "actions": []})
                    return
                else:
                    if (events := await usual()) is None:
                        text = f"O modelo da conversa ({p.name}) não respondeu. Não passei esta conversa para o outro porque ela tem conteúdo adulto."
                        yield sse({"type": "delta", "content": text})
                        yield sse({"type": "done", "message": (await finish({"who": "app", "name": "LUMNA", "why": text})).out(), "actions": []})
                        return
                    async with aclosing(events) as it:
                        async for ev in it:
                            yield ev
                    return
        clean = THINK.sub("", raw)
        found = duo_mod.TASK_RE.search(clean)
        said = duo_mod.BLOCK_RE.sub("", clean[:found.start()] if found else clean).strip()
        if duo_mod.with_minor(recent + "\n" + clean, young) and duo_mod.adult(clean):
            text = duo_mod.MINOR
            yield sse({"type": "rewrite", "content": text})
            yield sse({"type": "done", "message": (await finish({"who": "app", "name": "LUMNA", "why": text})).out(), "actions": []})
            return
        problem = None if found or order else truth.check(record(said))
        if not found and not order and "why" not in box and (due or problem):
            # She told it as done, or let it go by: the task is asked for, and it is his own request if she has none.
            try:
                more = THINK.sub("", await _all(p, model, msgs + [{"role": "assistant", "content": said or "…"}, {"role": "user", "content": duo_mod.ASK_TASK}]))
                found = duo_mod.TASK_RE.search(more)
            except Exception as e:
                logging.getLogger("duo").warning("sem a tarefa: %s", str(e)[:200])
        task = found[2].strip() if found else body.content if order or due or (problem and (record(said).hands or held)) else ""
        if "why" in box or not task:
            text, checks = said, []
            if problem:
                text, checks = truth.strip(said, problem.lie) or "Não consegui fazer isso agora.", [problem.note]
            elif "why" not in box and not body.voice and (owes := scene.owes_here(said, body.content, before)):
                try:  # a scene told in a hurry: told again, and it takes the place of the first
                    again = duo_mod.TASK_RE.sub("", duo_mod.BLOCK_RE.sub("", THINK.sub("", await _all(p, model, msgs + [{"role": "assistant", "content": said}, {"role": "user", "content": owes}])))).strip()
                    if scene.prose(again) >= 0.8 * scene.prose(said) and not refusals.in_words(again) and not duo_mod.with_minor(recent + "\n" + again, young) and not truth.check(record(again)):
                        text = again
                except Exception as e:
                    logging.getLogger("duo").warning("a cena ficou como estava: %s", str(e)[:200])
            if "why" in box and not text:
                text = f"O {p.name} barrou esta resposta."
            if text != shown.strip():
                yield sse({"type": "rewrite", "content": text})
            yield sse({"type": "done", "message": (await finish(refusals.who(text, box, p.name, model), checks)).out(), "actions": []})
            _background(update_summary(sid))
            return
        opener = said if said and truth.only_plans(said) else ""
        adult = bool(found and (found[1] or "").lower().startswith("adult")) or duo_mod.adult(task)
        hot = await duo_mod.route(settings, duo_mod.HOT)
        why = duo_mod.MINOR if (adult and duo_mod.with_minor(task if duo_mod.adult(task) else f"conteudo sexual {task}", young)) else \
            duo_mod.NO_HOT if adult and not hot and duo_mod.is_claude(*await resolve("chat")) else ""
        if why:
            text, note["task"], note["adult"] = why, task, True
            yield sse({"type": "rewrite", "content": text})
            yield sse({"type": "done", "message": (await finish({"who": "app", "name": "LUMNA", "why": why})).out(), "actions": []})
            return
        if opener != shown:
            yield sse({"type": "rewrite", "content": opener})
        text = opener
        duo = Duo(user_msg, task, adult, talker, msgs, opener, hot, duo_mod.work_history(history), young)
        events = await _turn(sid, body.model_copy(update={"content": task, "replace_from": None}), duo, user_msg)
        text = ""  # from here on the answer saves itself
        async with aclosing(events) as it:
            async for ev in it:
                if ev.startswith('data: {"type": "meta"') or (not duo.told and ev.startswith(('data: {"type": "delta"', 'data: {"type": "rewrite"'))):
                    continue
                yield ev
    except (asyncio.CancelledError, GeneratorExit):
        if shown.strip() and not text:
            text = shown.strip()
            saving = asyncio.ensure_future(finish(interrupted=True))
            _tasks_of_stop.add(saving)
            saving.add_done_callback(_tasks_of_stop.discard)
        raise
    except HTTPException as e:  # no provider for the work, for one
        yield sse({"type": "error", "error": str(e.detail)})


@router.post("/sessions/{sid}/chat")
async def chat(sid: str, body: ChatIn):
    session = await _session(sid)
    settings = await get_settings()
    if session.parent:
        raise HTTPException(409, "Esta é uma parte do trabalho: fale comigo sobre ela pelo cartão.")
    if not body.content.strip() and not body.attachments:
        raise HTTPException(400, "Mensagem vazia")
    if _working(sid):
        if not (settings.agents and not settings.duo and session.project_id and body.fluid and body.keep and settings.sandbox_profile != "safe"):
            raise HTTPException(409, "Ainda estou trabalhando nesta conversa. Espere terminar ou toque em Parar.")
        await stop(sid)  # with agents she only talks here: she stops to listen, and answers both at once
    talker = await duo_mod.route(settings, duo_mod.TALKER) if settings.duo and (body.fluid or body.mode == "chat") and not body.approved_plan else None
    events = _duet(sid, body, session, settings, talker) if talker else await _turn(sid, body)
    if body.keep:
        job = jobs[sid] = Job(events)
        keep_awake()
        return _stream(job.follow())
    return _stream(events)


def _stream(events) -> StreamingResponse:
    return StreamingResponse(events, media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


class Job:
    """An answer being made on its own: the page only follows it, and can leave and come back."""

    def __init__(self, events):
        self.seen: list[str] = []
        self.news = asyncio.Event()
        self.done = False
        self.task = asyncio.ensure_future(self._run(events))

    async def _run(self, events):
        try:
            async with aclosing(events):
                async for e in events:
                    self._add(e)
        except Exception as e:  # the answer's own errors are told by it; this one would leave the page waiting
            logging.getLogger("chat").exception("resposta interrompida")
            self._add(sse({"type": "error", "error": f"A resposta parou: {e.__class__.__name__}"}))
        finally:
            self.done = True
            self.news.set()

    def _add(self, e: str):
        self.seen.append(e)
        self.news.set()
        self.news = asyncio.Event()

    async def follow(self, sid: str = ""):
        """From the start, whoever arrives and whenever. `sid`: a page that came back; what the phone already did is not done again."""
        i = 0
        while True:
            news = self.news
            while i < len(self.seen):
                e = self.seen[i]
                i += 1
                if sid and e.startswith('data: {"type": "tool_client"') and f"{sid}:{json.loads(e[6:])['tool']['id']}" not in _pending:
                    continue
                yield e
            if self.done:
                return
            if i == len(self.seen):
                try:
                    await asyncio.wait_for(news.wait(), 15)
                except asyncio.TimeoutError:
                    yield ": aguardando\n\n"


jobs: dict[str, Job] = {}  # the last answer of each conversation
WORKING = os.environ.get("HARNESS_WORKING", "")  # the phone keeps its processor on while this file is fresh (HarnessService.keepAwake)


def keep_awake():
    if WORKING and not any(t.get_name() == "stay-awake" for t in _tasks):
        _background(_stay_awake(), "stay-awake")


async def _stay_awake():
    """Touches the file while some answer is being made; one waiting for the user lets the phone sleep."""
    try:
        while any(not j.done for j in jobs.values()):
            if any(not j.done and not any(k.startswith(f"{sid}:") for k in _pending) for sid, j in jobs.items()):
                with open(WORKING, "w"):
                    os.utime(WORKING)
            await asyncio.sleep(3)
    finally:
        with suppress(OSError):
            os.unlink(WORKING)


def _working(sid: str) -> Optional[Job]:
    for k in [k for k, j in jobs.items() if j.done]:
        del jobs[k]
    return jobs.get(sid)


@router.get("/working")
async def working():
    """The conversations with an answer being made, the newest first (only this profile's)."""
    out = []
    for sid in reversed([k for k, j in jobs.items() if not j.done]):
        d = await db.sessions.find_one({"_id": oid(sid)})
        if d and await nsfw_profile.visible(d):
            sid = d.get("parent") or sid  # an agent's work is shown where it was asked
            if any(x["session_id"] == sid for x in out):
                continue
            out.append({"session_id": sid, "project_id": d.get("project_id")})
    return out


@router.get("/sessions/{sid}/live")
async def live(sid: str):
    """The answer being made right now in this conversation, from its start (204: none)."""
    await _session(sid)
    job = _working(sid)
    return _stream(job.follow(sid)) if job else Response(status_code=204)


@router.post("/sessions/{sid}/stop")
async def stop(sid: str):
    """"Parar": the model stops and so does the command that is running."""
    job = _working(sid)
    if job:
        job.task.cancel()
        await asyncio.wait([job.task], timeout=10)
        if _tasks_of_stop:
            await asyncio.wait(list(_tasks_of_stop), timeout=10)
    return {"stopped": bool(job)}


@router.post("/sessions/{sid}/extract-memory")
async def extract_memory(sid: str):
    session = await _session(sid)
    if not session.project_id:
        raise HTTPException(400, "Memória só existe dentro de um projeto")
    msgs = await db.messages.find({"session_id": sid}).sort("created_at", -1).to_list(16)
    if not msgs:
        return []
    convo = "\n\n".join(f"{m['role'].upper()}: {m['content'][:2000]}" for m in reversed(msgs))
    provider, model = await duo_mod.talk_route("planner", await get_settings())
    try:
        raw = await complete(provider, model, [{"role": "system", "content": MEMORY_EXTRACT}, {"role": "user", "content": convo}])
    except Exception as e:
        raise HTTPException(502, f"O modelo ({provider.name} / {model}) não respondeu: {error_detail(e) or str(e)[:200]}")
    match = re.search(r"\[.*\]", raw, re.S)
    try:
        items = json.loads(match.group(0)) if match else []
    except json.JSONDecodeError:
        items = []
    return [{"kind": i.get("kind") if i.get("kind") in ("preference", "decision", "fact") else "fact", "content": str(i.get("content", ""))[:500]} for i in items if isinstance(i, dict) and i.get("content")][:6]


# ---- Skills ----
class SkillIn(BaseModel):
    name: str
    description: str = ""
    mode: str = "chat"
    template: str
    icon: str = "Sparkles"
    tags: list[str] = []
    next_skill_id: Optional[str] = None


@router.get("/skills")
async def list_skills():
    docs = await db.skills.find().sort([("builtin", -1), ("name", 1)]).to_list(300)
    return [Skill.from_mongo(d).out() for d in docs]


@router.post("/skills")
async def create_skill(body: SkillIn):
    if body.mode not in MODES:
        raise HTTPException(400, "Modo inválido")
    s = Skill(**body.model_dump())
    res = await db.skills.insert_one(s.to_mongo())
    s.id = str(res.inserted_id)
    await audit("skill", f"Skill criada: {s.name}")
    return s.out()


@router.patch("/skills/{kid}")
async def update_skill(kid: str, body: SkillIn):
    await db.skills.update_one({"_id": oid(kid)}, {"$set": body.model_dump()})
    return Skill.from_mongo(await db.skills.find_one({"_id": oid(kid)})).out()


@router.delete("/skills/{kid}")
async def delete_skill(kid: str):
    await db.skills.delete_one({"_id": oid(kid)})
    return {"ok": True}
