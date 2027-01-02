"""The panel behind her photo: what she did and the receipt of it, what waits for him, what he can open.
Everything is read from what the app recorded (the tools of each answer, the actions, the files on the disk),
never from what she wrote. Only this profile's conversations."""
import json
import posixpath
from typing import Optional

from fastapi import APIRouter

import artifacts
import nsfw_profile
from core import Action, db
from file_tools import NAMES as WRITES
from project_tools import READ_TOOLS

router = APIRouter(prefix="/api/panel")
LOOK = 400  # answers looked at, the newest first
KEPT = 120  # lines shown
LOOKS = (*READ_TOOLS, "list_projects")


async def _talks(project_id: Optional[str], session_id: Optional[str]) -> dict[str, dict]:
    q: dict = {"project_id": project_id} if project_id else {}
    return {i: d for d in await db.sessions.find(await nsfw_profile.scope(q)).sort("updated_at", -1).to_list(2000) if (i := str(d["_id"])) and session_id in (None, "", i, d.get("parent") or None)}


async def _pushes(project_id: Optional[str], names: dict) -> list[dict]:
    """"Commit & push" from the Git screen: he asked for it himself, outside any conversation, and it waits for his yes."""
    q = {"type": "git_push", "origin": "user", **({"project_id": project_id} if project_id else {})}
    return [d for d in await db.actions.find(q).sort("created_at", -1).to_list(100) if d["project_id"] in names]


async def _names() -> dict[str, dict]:
    return {str(p["_id"]): p for p in await db.projects.find().to_list(500)}


async def _answers(talks: dict[str, dict]) -> list[dict]:
    talks = {k: d for k, d in talks.items() if not d.get("parent")}  # an agent's answer is told again in the conversation (agents.py)
    return [m for m in await db.messages.find({"role": "assistant", "session_id": {"$in": list(talks)}}).sort("created_at", -1).to_list(LOOK)] if talks else []


def _place(s: dict, names: dict, pid: str = "") -> dict:
    pid = pid or s.get("project_id") or s.get("work_project") or ""
    return {"session_id": str(s["_id"]), "session": s.get("title") or "Conversa", "talk_id": s.get("parent") or str(s["_id"]), "project_id": pid or None, "project": (names.get(pid) or {}).get("name", "")}


def _path(t: dict) -> str:
    a = t.get("args") or {}
    return str(a.get("caminho") or a.get("path") or a.get("para") or "")


def _many(n: int, one: str, many: str) -> str:
    return f"{n} {one if n == 1 else many}"


def steps(m: dict) -> list[dict]:
    """One answer, as he would tell it: the files together, each command by itself, what was held back."""
    out, tools = [], m.get("tools") or []

    def add(title: str, detail: str = "", state: str = "ok"):
        out.append({"title": title[:160], "detail": str(detail)[:2000], "state": state})
    looks = list(dict.fromkeys(_path(t) or t.get("summary", "") for t in tools if t["name"] in LOOKS and t["status"] == "ok"))
    wrote = {name: list(dict.fromkeys(_path(t) for t in tools if t["name"] in kinds and t["status"] == "ok" and _path(t)))
             for name, kinds in (("w", ("write_file", "edit_file", "copy_file", "move_file")), ("d", ("delete_file",)))}
    told = set()
    for t in tools:
        name, run = t["name"], t.get("run") or {}
        group = "r" if name in LOOKS else "d" if name == "delete_file" else "w" if name in WRITES else ""
        if t["status"] == "denied":
            add("Você não permitiu", asked(t), "no")
        elif t["status"] == "error" and not run:
            add(t.get("summary") or name, "", "bad")
        elif group and t["status"] == "ok":
            if group in told:
                continue
            told.add(group)
            paths = looks if group == "r" else wrote[group]
            verb = {"r": "Leu", "w": "Gravou", "d": "Apagou"}[group]
            add(f"{verb} {posixpath.basename(paths[0].rstrip('/')) or paths[0]}" if len(paths) == 1 else f"{verb} {_many(len(paths), 'arquivo', 'arquivos')}" if paths else t.get("summary", ""),
                "\n".join(paths[:40]) if group != "w" else "Conferido no disco:\n" + "\n".join(paths[:40]))
        elif run:
            last = (run.get("output") or "").strip().splitlines()[-12:]
            add(t.get("summary") or run.get("command", ""), "\n".join([f"$ {run.get('command', '')}", *last]), "ok" if run.get("ok") else "bad")
        elif t["status"] == "ok":
            add(t.get("summary") or name)
    for x in (m.get("proofs") or {}).get("caught") or []:
        add("Uma frase segurada", x[:1].upper() + x[1:] + ". Voltou para ela refazer antes de você ler.", "held")
    return out


def asked(t: dict) -> str:
    """What exactly she asked to do."""
    a = t.get("args") or {}
    return str((t.get("asked") or {}).get("shown") or a.get("comando") or _path(t) or a.get("nome") or json.dumps(a, ensure_ascii=False)[:300])


@router.get("/activity")
async def activity(project_id: Optional[str] = None, session_id: Optional[str] = None):
    talks, names, out = await _talks(project_id, session_id), await _names(), []
    for m in await _answers(talks):
        for n, s in enumerate(reversed(steps(m))):
            out.append({"id": f"{m['_id']}-{n}", "message_id": str(m["_id"]), "at": m["created_at"], **_place(talks[m["session_id"]], names), **s})
        if len(out) >= KEPT:
            break
    return out[:KEPT]


@router.get("/approvals")
async def approvals(project_id: Optional[str] = None, session_id: Optional[str] = None):
    """waiting: what he has to answer now. done: what he already answered, by his own hand (not what ran by itself)."""
    from routes_chat import ASKING
    talks, names = await _talks(project_id, session_id), await _names()
    waiting = [{"kind": "tool", "at": None, "tool": x["tool"], **_place(talks[sid], names)} for key, x in list(ASKING.items()) if (sid := key.split(":")[0]) in talks]
    done = []
    for m in await _answers(talks):
        for t in m.get("tools") or []:
            if t.get("asked"):
                done.append({"kind": "tool", "at": m["created_at"], "allowed": t["status"] != "denied", "tool": {k: t.get(k) for k in ("id", "name", "args", "status", "summary", "asked")}, **_place(talks[m["session_id"]], names)})
    acts = await db.actions.find({"session_id": {"$in": list(talks)}}).sort("created_at", -1).to_list(600) if talks else []
    for d in acts:
        if d.get("auto") or d.get("origin", "ai") != "ai" or d["status"] not in ("pending", "executed", "rejected", "failed"):
            continue
        if d["status"] != "pending" and not d.get("resolved_at"):
            continue
        a = Action.from_mongo(d).out()
        item = {"kind": "action", "action": a if d["status"] == "pending" else {k: v for k, v in a.items() if k not in ("old_content", "new_content")}, **_place(talks[d["session_id"]], names, d["project_id"])}
        waiting.append({**item, "at": d["created_at"]}) if d["status"] == "pending" else done.append({**item, "at": d["resolved_at"], "allowed": d["status"] != "rejected"})
    for d in [] if session_id else await _pushes(project_id, names):
        a = Action.from_mongo(d).out()
        item = {"kind": "action", "action": {k: v for k, v in a.items() if k != "old_content"}, "session_id": "", "session": "", "project_id": d["project_id"], "project": names[d["project_id"]]["name"]}
        if d["status"] == "pending":
            waiting.append({**item, "at": d["created_at"]})
        elif d.get("resolved_at"):
            done.append({**item, "at": d["resolved_at"], "allowed": d["status"] != "rejected"})
    return {"waiting": waiting, "done": sorted(done, key=lambda x: x["at"], reverse=True)[:60]}


@router.get("/artifacts")
async def list_artifacts(project_id: Optional[str] = None, session_id: Optional[str] = None):
    """Screens, documents and pictures she made, the newest first: only what is still there."""
    talks, names, out, seen = await _talks(project_id, session_id), await _names(), [], set()
    acts = await db.actions.find({"session_id": {"$in": list(talks)}, "status": "executed"}).sort("created_at", -1).to_list(2000) if talks else []
    for d in acts:
        key = (d["project_id"], d["path"])
        if d["type"] not in ("edit", "move") or key in seen or d["project_id"] not in names or (project_id and d["project_id"] != project_id):
            continue
        seen.add(key)
        if (a := artifacts.of_file(names[d["project_id"]]["folder"], d["path"])):
            out.append({**a, "at": d["created_at"], **_place(talks[d["session_id"]], names, d["project_id"])})
        if len(out) >= 80:
            break
    out = artifacts.own(out)
    for m in await _answers(talks):
        mine = [{k: a.get(k) for k in ("attachment_id", "title", "about", "kind")} for a in m.get("artifacts") or [] if a.get("attachment_id")]
        mine += [{"attachment_id": x, "title": "Imagem", "about": "", "kind": "image"} for x in m.get("attachments") or []]
        out += [{**a, "at": m["created_at"], **_place(talks[m["session_id"]], names)} for a in mine]
    return sorted(out, key=lambda x: x["at"], reverse=True)[:80]


@router.get("/home")
async def home():
    """Projetos and the Chat's first screen: each project's last conversation, and the last one of all."""
    talks, out, last = await _talks(None, None), {}, None
    for i, d in talks.items():  # newest first
        if d.get("assist_log") or d.get("parent"):
            continue
        one = {"id": i, "title": d.get("title") or "Conversa", "updated_at": d["updated_at"], "project_id": d.get("project_id")}
        last = last or one
        if (pid := d.get("project_id")):
            out.setdefault(pid, {"last": one, "count": 0})["count"] += 1
    return {"projects": out, "last": last}


@router.get("/pulse")
async def pulse():
    """What she is doing anywhere: for her photo and the badges, whatever screen he is on."""
    from routes_chat import ASKING, jobs
    talks = await _talks(None, None)
    where = lambda sid: {"session_id": talks[sid].get("parent") or sid, "project_id": talks[sid].get("project_id")}  # noqa: E731
    asking = {k.split(":")[0] for k in list(ASKING)}
    acts = await db.actions.find({"status": "pending"}).to_list(300)
    asking |= {a["session_id"] for a in acts if a.get("session_id") and a.get("origin", "ai") == "ai"}
    mine = [{"session_id": "", "project_id": d["project_id"]} for d in await _pushes(None, await _names()) if d["status"] == "pending"]
    return {"waiting": [where(s) for s in asking if s in talks] + mine, "working": [where(s) for s, j in list(jobs.items()) if not j.done and s in talks]}


@router.get("/memories")
async def memories(project_id: Optional[str] = None):
    """What she keeps about him, from every project (or one), the newest first."""
    names = await _names()
    docs = await db.memories.find(await nsfw_profile.scope({"project_id": project_id} if project_id else {})).sort("created_at", -1).to_list(300)
    return [{"id": str(d["_id"]), "content": d["content"], "kind": d.get("kind", "fact"), "project": names[d["project_id"]]["name"] if d.get("project_id") else "Em todas as conversas"} for d in docs if not d.get("project_id") or d["project_id"] in names]
