import asyncio
import base64
import json
import logging
import re
from typing import Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

import workspace_runtime as wr
from core import Action, Memory, cut_session, Message, Project, Session, Skill, audit, db, get_settings, now_iso, oid
from llm import MODE_TASK, complete, resolve, stream_chat
from media import ATTACH_DIR, attachment_text, load_attachment
from prompts import ACTION_RE, MEMORY_EXTRACT, build_system
from rag import retrieve

router = APIRouter(prefix="/api")
MODES = ("chat", "plan", "build", "workspace")


# ---- Sessions ----
class SessionIn(BaseModel):
    project_id: Optional[str] = None
    title: str = "Nova sessão"
    mode: str = "chat"


class SessionPatch(BaseModel):
    title: Optional[str] = None
    mode: Optional[str] = None
    system_prompt: Optional[str] = None


async def _session(sid: str) -> Session:
    s = Session.from_mongo(await db.sessions.find_one({"_id": oid(sid)}))
    if not s:
        raise HTTPException(404, "Sessão não encontrada")
    return s


@router.get("/sessions")
async def list_sessions(project_id: Optional[str] = None):
    q = {"project_id": project_id if project_id and project_id != "none" else None}
    docs = await db.sessions.find(q).sort("updated_at", -1).to_list(200)
    return [Session.from_mongo(d).out() for d in docs]


@router.post("/sessions")
async def create_session(body: SessionIn):
    s = Session(**body.model_dump())
    res = await db.sessions.insert_one(s.to_mongo())
    s.id = str(res.inserted_id)
    return s.out()


@router.patch("/sessions/{sid}")
async def patch_session(sid: str, body: SessionPatch):
    await _session(sid)
    upd = {k: v for k, v in body.model_dump().items() if v is not None}
    await db.sessions.update_one({"_id": oid(sid)}, {"$set": upd})
    return (await _session(sid)).out()


@router.delete("/sessions/{sid}")
async def delete_session(sid: str):
    await db.sessions.delete_one({"_id": oid(sid)})
    await db.messages.delete_many({"session_id": sid})
    return {"ok": True}


@router.get("/sessions/{sid}/messages")
async def list_messages(sid: str):
    docs = await db.messages.find({"session_id": sid}).sort("created_at", 1).to_list(1000)
    return [Message.from_mongo(d).out() for d in docs]


# ---- Chat ----
class ChatIn(BaseModel):
    content: str = ""
    attachments: list[str] = Field(default=[], max_length=6)
    mode: str = "chat"
    use_rag: bool = True
    skill_id: Optional[str] = None
    active_file: Optional[str] = None
    replace_from: Optional[str] = None  # last user message to replace (edit / retry / regenerate)


MAX_FILE_CONTEXT = 120_000


def file_blocks(files: list[dict]) -> str:
    """Attached documents as delimited blocks after the message, within a total character budget."""
    out, left = [], MAX_FILE_CONTEXT
    for d in files:
        name = re.sub(r'["<>\n]', "", d.get("name", "arquivo"))[:100]
        text = attachment_text(d["_id"])
        cut = text[:max(left, 0)]
        note = "" if len(cut) == len(text) else f"\n[... cortado: {len(text) - len(cut)} caracteres não enviados]"
        out.append(f'\n\n<<<ARQUIVO nome="{name}">>>\n{cut}{note}\n<<<FIM>>>')
        left -= len(cut)
    return "".join(out)


HISTORY_WINDOW = 16   # recent messages sent verbatim
SUMMARY_BATCH = 10    # older messages that trigger a summary update
SUMMARY_PROMPT = """Você mantém o resumo de uma conversa longa entre um usuário e a assistente Lumna.
Atualize o resumo existente incorporando as mensagens novas abaixo. Guarde o que importa para continuar a
conversa: fatos e dados citados, decisões, nomes, preferências do usuário, tarefas e perguntas em aberto,
trechos de código ou valores que foram combinados. Descarte saudações e repetições. Escreva em português,
em tópicos curtos, no máximo ~300 palavras. Responda só com o resumo."""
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
        provider, model = await resolve("chat")
        text = await complete(provider, model, [
            {"role": "system", "content": SUMMARY_PROMPT},
            {"role": "user", "content": f"Resumo atual:\n{session.summary or '(vazio)'}\n\nMensagens novas:\n{convo}"},
        ])
        if text.strip():
            await db.sessions.update_one({"_id": oid(sid)}, {"$set": {"summary": text.strip()[:6000], "summary_upto": older[-1]["created_at"]}})
    except Exception as e:  # a failed summary just waits for the next answer
        logging.getLogger("summary").warning("resumo da sessão %s falhou: %s", sid, e)
    finally:
        _summarizing.discard(sid)


_tasks: set = set()


def _background(coro):
    """Runs coro on its own (kept referenced until done)."""
    t = asyncio.get_running_loop().create_task(coro)
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


def sse(obj: dict) -> str:
    return f"data: {json.dumps(obj, ensure_ascii=False)}\n\n"


async def _create_actions(project: Project, session_id: str, message_id: str, content: str) -> list[dict]:
    out = []
    for kind, path, body in ACTION_RE.findall(content):
        kind = kind.lower()
        a = Action(project_id=project.id, session_id=session_id, message_id=message_id, type=kind)
        try:
            if kind in ("edit", "delete"):
                a.path = path.strip().lstrip("/")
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


@router.post("/sessions/{sid}/chat")
async def chat(sid: str, body: ChatIn):
    session = await _session(sid)
    if not body.content.strip() and not body.attachments:
        raise HTTPException(400, "Mensagem vazia")
    mode = body.mode if body.mode in MODES else "chat"
    project = Project.from_mongo(await db.projects.find_one({"_id": oid(session.project_id)})) if session.project_id else None
    settings = await get_settings()
    task = "rag" if (mode == "chat" and body.use_rag and project) else MODE_TASK[mode]
    docs = [await load_attachment(a) for a in body.attachments]
    images = [((ATTACH_DIR / d["_id"]).read_bytes(), d) for d in docs if d.get("type", "image") == "image"]
    files = [d for d in docs if d.get("type", "image") != "image"]
    # Turns with images go to the "vision" route when one is configured (the chat model may not see).
    vision = settings.routing.get("vision")
    if images and vision and vision.provider_id:
        task = "vision"
    provider, model = await resolve(task)

    if body.replace_from:
        await cut_session(sid, body.replace_from)
    history = await db.messages.find({"session_id": sid}).sort("created_at", -1).to_list(HISTORY_WINDOW)
    history.reverse()
    user_msg = Message(session_id=sid, role="user", content=body.content, mode=mode, skill_id=body.skill_id, attachments=body.attachments)
    res = await db.messages.insert_one(user_msg.to_mongo())
    user_msg.id = str(res.inserted_id)

    memories, citations, active = [], [], None
    if project:
        memories = [Memory.from_mongo(d) for d in await db.memories.find({"project_id": project.id}).sort("created_at", -1).to_list(40)]
        if body.use_rag and body.content.strip():
            citations = await retrieve(project.id, body.content, 6)
        if body.active_file and mode == "workspace":
            try:
                active = wr.read_file(project.folder, body.active_file)
            except HTTPException:
                active = None
    system = build_system(settings, project, session, mode, memories, citations, active, {"key": settings.sandbox_profile, **wr.PROFILES[settings.sandbox_profile]})
    # Only this turn's images go to the model; earlier ones are mentioned, not resent.
    past = [{"role": m["role"], "content": m["content"]} for m in history]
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
    msgs = [{"role": "system", "content": system}]
    if session.summary:
        msgs.append({"role": "system", "content": "Resumo do começo desta conversa (mensagens antigas que não estão mais no histórico abaixo):\n" + session.summary})
    msgs += past + [{"role": "user", "content": current}]

    upd = {"mode": mode, "updated_at": now_iso()}
    if session.title == "Nova sessão":
        upd["title"] = re.sub(r"\s+", " ", body.content)[:60] or (docs[0].get("name") if docs else "") or "Anexo"
    await db.sessions.update_one({"_id": oid(sid)}, {"$set": upd})

    async def gen():
        yield sse({"type": "meta", "user_message": user_msg.out(), "citations": citations, "model": model, "provider": provider.name, "task": task, "mode": mode, "memories_used": len(memories), "summary": bool(session.summary)})
        text = ""
        try:
            async for piece in stream_chat(provider, model, msgs):
                text += piece
                yield sse({"type": "delta", "content": piece})
        except (asyncio.CancelledError, GeneratorExit):
            # "Parar": the client went away. Leaving here closes the provider stream (no more tokens
            # are generated); what had arrived is kept, marked as interrupted, with no actions. A closing
            # generator cannot await, so the save runs as its own task.
            part = Message(session_id=sid, role="assistant", content=text, mode=mode, model=model, provider=provider.name, task=task,
                           skill_id=body.skill_id, interrupted=True)

            async def keep():
                if text.strip():
                    await db.messages.insert_one(part.to_mongo())
                await audit("chat", f"[{mode}] {model}: interrompida pelo usuário", session.project_id, session_id=sid, task=task)
            _background(keep())
            raise
        except Exception as e:
            err = str(e)[:400]
            await audit("chat_error", f"Falha no modelo {model}", session.project_id, error=err)
            yield sse({"type": "error", "error": f"Erro do provider ({provider.name} / {model}): {err}"})
            if not text:
                return
        am = Message(session_id=sid, role="assistant", content=text, mode=mode, model=model, provider=provider.name, task=task, skill_id=body.skill_id,
                     citations=[{k: v for k, v in c.items() if k != "text"} | {"snippet": c["text"][:280]} for c in citations])
        r = await db.messages.insert_one(am.to_mongo())
        am.id = str(r.inserted_id)
        actions = []
        if project and mode in ("build", "workspace"):
            actions = await _create_actions(project, sid, am.id, text)
            if actions:
                am.action_ids = [a["id"] for a in actions]
                await db.messages.update_one({"_id": oid(am.id)}, {"$set": {"action_ids": am.action_ids}})
        await audit("chat", f"[{mode}] {model}: {body.content[:80]}", session.project_id, session_id=sid, task=task, provider=provider.name, actions=len(actions), citations=len(citations))
        yield sse({"type": "done", "message": am.out(), "actions": actions})
        _background(update_summary(sid))

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/sessions/{sid}/extract-memory")
async def extract_memory(sid: str):
    session = await _session(sid)
    if not session.project_id:
        raise HTTPException(400, "Memória só existe dentro de um projeto")
    msgs = await db.messages.find({"session_id": sid}).sort("created_at", -1).to_list(16)
    if not msgs:
        return []
    convo = "\n\n".join(f"{m['role'].upper()}: {m['content'][:2000]}" for m in reversed(msgs))
    provider, model = await resolve("planner")
    raw = await complete(provider, model, [{"role": "system", "content": MEMORY_EXTRACT}, {"role": "user", "content": convo}])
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
