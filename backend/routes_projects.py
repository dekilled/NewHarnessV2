import re
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

import workspace_runtime as wr
from core import Action, Memory, Project, audit, db, get_project, get_settings, now_iso, oid
from rag import index_project, ingest_url, retrieve

router = APIRouter(prefix="/api")


class ProjectIn(BaseModel):
    name: str
    folder: Optional[str] = None
    description: str = ""


class ProjectPatch(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    system_prompt: Optional[str] = None
    personality: Optional[str] = None


def slug(s: str) -> str:
    return re.sub(r"[^a-zA-Z0-9._-]+", "-", s.strip().lower()).strip("-")[:60] or "projeto"


@router.get("/projects")
async def list_projects():
    docs = await db.projects.find().sort("created_at", 1).to_list(200)
    return [Project.from_mongo(d).out() for d in docs]


@router.get("/projects/folders")
async def available_folders():
    used = {d["folder"] for d in await db.projects.find({}, {"folder": 1}).to_list(500)}
    return {"root": str(wr.ROOT), "folders": sorted(p.name for p in wr.ROOT.iterdir() if p.is_dir() and not p.name.startswith(".") and p.name not in used)}


@router.post("/projects")
async def create_project(body: ProjectIn, bg: BackgroundTasks):
    folder = body.folder or slug(body.name)
    path = wr.project_root(folder)
    if await db.projects.find_one({"folder": folder}):
        raise HTTPException(409, "Pasta já conectada a outro projeto")
    path.mkdir(exist_ok=True)
    p = Project(name=body.name, folder=folder, description=body.description)
    res = await db.projects.insert_one(p.to_mongo())
    p.id = str(res.inserted_id)
    await audit("project", f"Projeto conectado: {p.name} ({folder})", p.id)
    bg.add_task(index_project, p)
    return p.out()


@router.get("/projects/{pid}")
async def read_project(pid: str):
    return (await get_project(pid)).out()


@router.patch("/projects/{pid}")
async def patch_project(pid: str, body: ProjectPatch):
    await get_project(pid)
    upd = {k: v for k, v in body.model_dump().items() if v is not None}
    if upd:
        await db.projects.update_one({"_id": oid(pid)}, {"$set": upd})
    return (await get_project(pid)).out()


@router.delete("/projects/{pid}")
async def delete_project(pid: str):
    p = await get_project(pid)
    await db.projects.delete_one({"_id": oid(pid)})
    for col in ("rag_chunks", "memories", "actions"):
        await db[col].delete_many({"project_id": pid})
    await audit("project", f"Projeto desconectado (arquivos preservados): {p.name}", pid)
    return {"ok": True}


# ---- RAG ----
@router.post("/projects/{pid}/index")
async def reindex(pid: str, bg: BackgroundTasks):
    p = await get_project(pid)
    bg.add_task(index_project, p)
    await audit("rag", "Reindexação solicitada", pid)
    return {"ok": True, "status": "indexing"}


class UrlIn(BaseModel):
    url: str


@router.post("/projects/{pid}/ingest-url")
async def ingest(pid: str, body: UrlIn):
    p = await get_project(pid)
    if not body.url.startswith(("http://", "https://")):
        raise HTTPException(400, "URL inválida")
    try:
        n = await ingest_url(p, body.url)
    except Exception as e:
        raise HTTPException(400, f"Falha ao ingerir URL: {str(e)[:200]}")
    await audit("rag", f"URL ingerida: {body.url} ({n} chunks)", pid)
    return {"ok": True, "chunks": n}


@router.get("/projects/{pid}/sources")
async def sources(pid: str):
    rows = await db.rag_chunks.aggregate([
        {"$match": {"project_id": pid}},
        {"$group": {"_id": {"source": "$source", "type": "$source_type"}, "chunks": {"$sum": 1}, "suspicious": {"$max": "$suspicious"}}},
        {"$sort": {"_id.source": 1}},
    ]).to_list(2000)
    return [{"source": r["_id"]["source"], "source_type": r["_id"]["type"], "chunks": r["chunks"], "suspicious": bool(r["suspicious"])} for r in rows]


class QueryIn(BaseModel):
    query: str
    k: int = 6


@router.post("/projects/{pid}/rag/search")
async def rag_search(pid: str, body: QueryIn):
    await get_project(pid)
    return await retrieve(pid, body.query, body.k)


# ---- Memory ----
class MemoryIn(BaseModel):
    kind: str = "fact"
    content: str
    source: str = "manual"


@router.get("/projects/{pid}/memories")
async def list_memories(pid: str):
    docs = await db.memories.find({"project_id": pid}).sort("created_at", -1).to_list(500)
    return [Memory.from_mongo(d).out() for d in docs]


@router.post("/projects/{pid}/memories")
async def add_memory(pid: str, body: MemoryIn):
    await get_project(pid)
    if body.kind not in ("preference", "decision", "fact"):
        raise HTTPException(400, "Tipo inválido")
    m = Memory(project_id=pid, **body.model_dump())
    res = await db.memories.insert_one(m.to_mongo())
    m.id = str(res.inserted_id)
    await audit("memory", f"Memória adicionada [{m.kind}]", pid, content=m.content)
    return m.out()


@router.patch("/memories/{mid}")
async def patch_memory(mid: str, body: MemoryIn):
    await db.memories.update_one({"_id": oid(mid)}, {"$set": {"kind": body.kind, "content": body.content}})
    return Memory.from_mongo(await db.memories.find_one({"_id": oid(mid)})).out()


@router.delete("/memories/{mid}")
async def delete_memory(mid: str):
    await db.memories.delete_one({"_id": oid(mid)})
    return {"ok": True}


# ---- Workspace files ----
@router.get("/projects/{pid}/tree")
async def file_tree(pid: str):
    p = await get_project(pid)
    return wr.tree(p.folder)


@router.get("/projects/{pid}/file")
async def file_read(pid: str, path: str):
    p = await get_project(pid)
    return wr.read_file(p.folder, path)


class SaveIn(BaseModel):
    path: str
    content: str
    base_hash: str = ""


@router.put("/projects/{pid}/file")
async def file_save(pid: str, body: SaveIn):
    p = await get_project(pid)
    cur = wr.current_hash(p.folder, body.path)
    if cur and body.base_hash and cur != body.base_hash:
        raise HTTPException(409, "Conflito: o arquivo mudou desde que foi aberto. Recarregue antes de salvar.")
    wr.write_file(p.folder, body.path, body.content)
    await audit("file", f"Edição manual aprovada: {body.path}", pid, origin="user")
    return {"ok": True, "hash": wr.sha(body.content)}


@router.get("/projects/{pid}/preview/{path:path}")
async def preview(pid: str, path: str = ""):
    p = await get_project(pid)
    target = wr.safe_path(p.folder, path or "index.html")
    if target.is_dir():
        target = target / "index.html"
    if not target.is_file():
        raise HTTPException(404, "Arquivo de preview não encontrado (esperado index.html)")
    return FileResponse(target)


# ---- Terminal (user-initiated, still policy-checked) ----
class CmdIn(BaseModel):
    command: str


@router.post("/projects/{pid}/terminal")
async def terminal(pid: str, body: CmdIn):
    p = await get_project(pid)
    s = await get_settings()
    res = await wr.run_command(p.folder, body.command, s.sandbox_profile)
    await audit("command", f"$ {body.command}", pid, origin="user", profile=s.sandbox_profile, exit_code=res["exit_code"], denied=res["denied"], reason=res["reason"])
    return {"command": body.command, "profile": s.sandbox_profile, **res}


# ---- Approval queue ----
@router.get("/projects/{pid}/actions")
async def list_actions(pid: str, status: Optional[str] = None):
    q = {"project_id": pid}
    if status:
        q["status"] = status
    docs = await db.actions.find(q).sort("created_at", -1).to_list(300)
    return [Action.from_mongo(d).out() for d in docs]


@router.get("/actions")
async def actions_by_ids(ids: str):
    docs = await db.actions.find({"_id": {"$in": [oid(i) for i in ids.split(",") if i]}}).to_list(100)
    return [Action.from_mongo(d).out() for d in docs]


class ApproveIn(BaseModel):
    remember: bool = False
    note: str = ""


async def _pending(aid: str) -> Action:
    a = Action.from_mongo(await db.actions.find_one({"_id": oid(aid)}))
    if not a:
        raise HTTPException(404, "Ação não encontrada")
    if a.status != "pending":
        raise HTTPException(409, f"Ação já está '{a.status}'")
    return a


async def _finish(a: Action, status: str, result: str):
    await db.actions.update_one({"_id": oid(a.id)}, {"$set": {"status": status, "result": result, "resolved_at": now_iso()}})
    a.status, a.result = status, result


@router.post("/actions/{aid}/approve")
async def approve(aid: str, body: ApproveIn):
    a = await _pending(aid)
    p = await get_project(a.project_id)
    try:
        if a.type == "edit":
            cur = wr.current_hash(p.folder, a.path)
            if cur != a.base_hash:
                await _finish(a, "conflict", "O arquivo mudou após a proposta. Peça uma nova proposta.")
                await audit("action", f"Conflito em {a.path}", p.id, action_id=a.id)
                return a.out()
            wr.write_file(p.folder, a.path, a.new_content or "")
            await _finish(a, "executed", "Arquivo gravado")
        elif a.type == "delete":
            wr.delete_file(p.folder, a.path)
            await _finish(a, "executed", "Arquivo removido")
        elif a.type == "command":
            s = await get_settings()
            res = await wr.run_command(p.folder, a.command, s.sandbox_profile)
            out = res["reason"] or (res["stdout"] + ("\n" + res["stderr"] if res["stderr"] else ""))
            await _finish(a, "executed" if res["ok"] else "failed", out[:20000])
    except HTTPException as e:
        await _finish(a, "failed", str(e.detail))
    await audit("action", f"Aprovado: {a.type} {a.path or a.command}", p.id, action_id=a.id, status=a.status)
    if body.remember and a.status == "executed":
        text = body.note or f"Mudança aprovada ({a.type}): {a.path or a.command}"
        await db.memories.insert_one(Memory(project_id=p.id, kind="decision", content=text, source="approval").to_mongo())
    return a.out()


@router.post("/actions/{aid}/reject")
async def reject(aid: str):
    a = await _pending(aid)
    await _finish(a, "rejected", "Descartado pelo usuário")
    await audit("action", f"Rejeitado: {a.type} {a.path or a.command}", a.project_id, action_id=a.id)
    return a.out()
