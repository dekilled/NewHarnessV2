"""What Emma keeps about him by herself, and where it goes along.

A memory belongs to a project or to no one in particular (project_id ""). Every conversation gets the general
ones and its project's; those of the other projects go along too, unless the project is marked "não sai daqui"
(Project.keep_here): its memories stay in it, and what she learns there is kept there.
"""
import re
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import nsfw_profile
from core import Memory, Project, audit, db, oid
from tools import Ask, Outcome, Tool

router = APIRouter(prefix="/api")

NAMES = ("remember", "forget_memory")
KINDS = ("preference", "decision", "fact")
GENERAL, OTHERS = 60, 20  # how many go with each message
MOST = 400                # characters of one
SECRET = re.compile(r"\b(?:sk-|ghp_|gho_|github_pat_|AIza|xox[bap]-|AKIA)[\w-]{8,}|-----BEGIN|\b(?:senha|password|token|pin|cvv|api key|chave (?:de api|da api|pix))\b\s*(?:[ée]|=|:|do \w+ [ée]|da \w+ [ée])\s*\S+|\b(?:\d[ .-]?){13,19}\b|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b", re.I)


def _plain(s: str) -> str:
    return " ".join(re.findall(r"\w+", s.lower()))


async def general(project: Optional[Project]) -> list[tuple[str, str]]:
    """(where from, text) of what goes with every conversation, besides the open project's own."""
    docs = await db.memories.find(await nsfw_profile.scope({})).sort("created_at", -1).to_list(600)
    mine = [("", d["content"]) for d in docs if not d.get("project_id")][:GENERAL]
    if not any(d.get("project_id") for d in docs):
        return mine
    free = {str(p["_id"]): p["name"] for p in await db.projects.find().to_list(500) if not p.get("keep_here")}
    free.pop(project.id if project else "", None)
    return mine + [(free[d["project_id"]], d["content"]) for d in docs if d.get("project_id") in free][:OTHERS]


def prompt(known: list[tuple[str, str]]) -> str:
    return "O QUE VOCÊ LEMBRA DELE, de todas as conversas (use com naturalidade, sem recitar):\n" + "\n".join(f"- {f'[projeto {where}] ' if where else ''}{text}" for where, text in known) if known else ""


def make(sid: str, project: Optional[Project]) -> list[Tool]:
    """The tools of one answer."""
    locked = bool(project and project.keep_here)

    async def gate(args: dict, outside: bool):
        # What a web page or the screen says must not become a memory of hers by itself.
        return Ask("conteúdo de fora entrou na conversa", shown=str(args.get("texto") or "")[:MOST]) if outside else None

    async def remember(args: dict) -> Outcome:
        text = " ".join(str(args.get("texto") or "").split())[:MOST]
        if len(text) < 4:
            return Outcome("Erro: diga em 'texto' o que guardar.", "Nada para guardar", status="error")
        if SECRET.search(text):
            return Outcome("Erro: isso parece senha, chave ou documento, e a memória não guarda isso.", "Não guardou: parece um segredo", status="error")
        pid = project.id if project and (locked or args.get("onde") == "projeto") else ""
        kind = args.get("tipo") if args.get("tipo") in KINDS else "fact"
        for d in await db.memories.find(await nsfw_profile.scope({"project_id": pid})).to_list(2000):
            if _plain(d["content"]) == _plain(text):
                return Outcome("Você já tinha isso guardado.", "Já estava guardado")
        m = Memory(project_id=pid, kind=kind, content=text, source="emma", session_id=sid, nsfw=await nsfw_profile.nsfw())
        mid = str((await db.memories.insert_one(m.to_mongo())).inserted_id)
        await audit("memory", f"A Emma guardou [{kind}]", pid or None, content=text)
        return Outcome(f"OK: guardado{' só neste projeto' if pid else ', vale para todas as conversas'}. Ele vê isso na tela, com um botão de apagar.", f"Guardou: {text[:120]}",
                       memory={"id": mid, "text": text, "project": project.name if pid else ""})

    async def _find(args: dict) -> Optional[dict]:
        want = set(_plain(str(args.get("texto") or "")).split())
        docs = [d for d in await db.memories.find(await nsfw_profile.scope({})).to_list(2000) if not d.get("project_id") or (project and d["project_id"] == project.id)]
        best = max(docs, key=lambda d: len(want & set(_plain(d["content"]).split())), default=None)
        return best if best and want and len(want & set(_plain(best["content"]).split())) * 2 >= len(want) else None

    async def forget_gate(args: dict, outside: bool):
        d = await _find(args)
        return Ask("ela deixa de lembrar disso", shown=d["content"]) if d else Outcome("Não há memória parecida com isso.", "Não achou essa memória", status="error")

    async def forget(args: dict) -> Outcome:
        d = await _find(args)
        if not d:
            return Outcome("Não há memória parecida com isso.", "Não achou essa memória", status="error")
        await db.memories.delete_one({"_id": d["_id"]})
        await audit("memory", "Memória apagada", d.get("project_id") or None, content=d["content"])
        return Outcome("OK: apagado da memória.", f"Esqueceu: {d['content'][:120]}")

    where = {} if not project or locked else {"onde": {"type": "string", "enum": ["geral", "projeto"], "description": "geral: sobre ele ou que serve em qualquer conversa; projeto: só interessa a este projeto"}}
    return [
        Tool("remember", "Guardar na memória",
             "Guarda algo que vale para as próximas conversas: um gosto, uma decisão, uma pessoa, uma data, um jeito de trabalhar. Chame por conta própria, na hora em que ele contar, uma vez por "
             "fato, e siga a conversa sem anunciar: o app mostra. Uma frase que se entende sozinha, com as palavras dele. Não guarde o que só vale hoje, suposição sua, nem senha, chave ou documento.",
             {"type": "object", "properties": {"texto": {"type": "string", "description": "Ex.: Prefere tema escuro em todos os apps"}, "tipo": {"type": "string", "enum": list(KINDS)}, **where}, "required": ["texto"]},
             remember, gate=gate),
        Tool("forget_memory", "Apagar da memória", "Apaga uma memória quando ele pede para esquecer, ou quando o que ele diz agora desmente uma (o app confirma com ele).",
             {"type": "object", "properties": {"texto": {"type": "string", "description": "A memória, como está escrita"}}, "required": ["texto"]}, forget, risk="act", gate=forget_gate),
    ]


async def gone(doc: dict) -> None:
    """He deleted it: the line "Guardei isto" of that answer says so from now on."""
    for m in await db.messages.find({"session_id": doc.get("session_id") or "-"}).to_list(5000):
        if any((t.get("memory") or {}).get("id") == str(doc["_id"]) for t in m.get("tools") or []):
            tools = [{**t, "memory": {**t["memory"], "gone": True}} if (t.get("memory") or {}).get("id") == str(doc["_id"]) else t for t in m["tools"]]
            await db.messages.update_one({"_id": m["_id"]}, {"$set": {"tools": tools}})


class GeneralIn(BaseModel):
    kind: str = Field(default="fact", pattern="^(preference|decision|fact)$")
    content: str = Field(min_length=1, max_length=2000)


@router.get("/general-memories")
async def list_general():
    return [Memory.from_mongo(d).out() for d in await db.memories.find(await nsfw_profile.scope({"project_id": ""})).sort("created_at", -1).to_list(500)]


@router.post("/general-memories")
async def add_general(body: GeneralIn):
    if not body.content.strip():
        raise HTTPException(400, "Escreva o que guardar")
    m = Memory(project_id="", kind=body.kind, content=body.content.strip(), nsfw=await nsfw_profile.nsfw())
    m.id = str((await db.memories.insert_one(m.to_mongo())).inserted_id)
    await audit("memory", f"Memória adicionada [{m.kind}]", content=m.content)
    return m.out()
