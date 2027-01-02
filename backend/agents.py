"""Several agents at once inside a project, with the conversation free (the other Lumna's "start_work").
In the conversation Emma only talks, reads and hands out: each agent does its part in a conversation of its own
(a Session with `parent`), through the same _turn as always, so its receipts, approvals and truth checks are the same.
What he says in the middle goes to the agent while it works: it stops what it was writing, reads the note and goes on.
An agent can be paused, resumed, stopped and started over, by her or by his own hand. When it ends, its own checked
report goes to the conversation; when a job was split, one last agent puts the parts together and opens the result."""
import asyncio
import json
import logging
import posixpath
import uuid
from collections import deque
from contextlib import aclosing
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import readings
from core import Message, Project, Session, db, now_iso, oid
from tools import Outcome, Tool

router = APIRouter(prefix="/api")
AT_ONCE = 3   # working at the same time: what a phone and an API key take
OPEN = 8      # not finished yet, in one conversation
NAMES = ("start_agents", "tell_agent", "control_agent")
LIVE = ("running", "paused", "waiting")
log = logging.getLogger("agents")


class Agent:
    """One that isn't finished: what it is doing now and how to reach it."""

    def __init__(self, sid: str, parent: str, project_id: str, info: dict):
        self.sid, self.parent, self.project_id, self.info = sid, parent, project_id, info
        self.notes: list[str] = []      # what he said that it hasn't read yet
        self.paused = self.poked = self.cut = self.again = False
        self.news = asyncio.Event()
        self.now, self.line, self.error = "", "", ""
        self.message: Optional[dict] = None
        self.meter = None
        self.task: Optional[asyncio.Task] = None
        self.about = ""                 # what goes in its instructions: the team and the conversation

    # ---- what _turn asks for while it works ----
    def poke(self):
        self.poked = True
        self.news.set()

    async def hold(self):
        """Stands still while it is paused."""
        while self.paused:
            self.news.clear()
            await self.news.wait()

    def read(self) -> str:
        """The notes that arrived, once."""
        self.poked = False
        got, self.notes = self.notes, []
        return "\n\n".join(got)

    async def watch(self, it):
        """The model's answer as it comes; a note or a pause in the middle ends it there (`cut`)."""
        got: deque = deque()
        self.cut = False

        async def pump():
            try:
                async with aclosing(it):
                    async for x in it:
                        got.append((x, None))
                        self.news.set()
                got.append((None, StopAsyncIteration()))
            except Exception as e:
                got.append((None, e))
            self.news.set()
        task = asyncio.ensure_future(pump())
        try:
            while True:
                while got:
                    x, end = got.popleft()
                    if isinstance(end, StopAsyncIteration):
                        return
                    if end:
                        raise end
                    yield x
                if self.poked:
                    self.cut = True
                    return
                self.news.clear()
                await self.news.wait()
        finally:
            if not task.done():
                task.cancel()
                await asyncio.wait([task], timeout=5)

    def hear(self, event: str):
        """What its own answer tells, for the panel."""
        if not event.startswith("data: "):
            return
        ev = json.loads(event[6:])
        kind, tool = ev["type"], ev.get("tool") or {}
        if kind in ("tool_start", "calling"):
            args = tool.get("args") or {}
            path = posixpath.basename(str(args.get("caminho") or args.get("path") or ev.get("path") or "").rstrip("/"))
            self.now, self.line = doing(tool.get("name") or ev.get("name") or "", path, str(args.get("comando") or "")), ""
        elif kind == "tool_progress":
            self.line = ev.get("line") or self.line
        elif kind == "tool_end":
            self.now, self.line = "Pensando no próximo passo", ""
        elif kind == "error":
            self.error = ev["error"]
        elif kind == "done":
            self.message = ev["message"]


def doing(name: str, path: str, command: str) -> str:
    if name in ("write_file", "edit_file"):
        return f"Escrevendo {path or 'um arquivo'}"
    if name in ("read_file", "list_files", "search_code"):
        return f"Lendo {path}" if path else "Lendo o projeto"
    if name == "run_command":
        return f"Rodando {command[:60]}" if command else "Rodando um comando"
    return {"run_app": "Abrindo o app", "app_health": "Olhando o app", "delete_file": f"Apagando {path}", "move_file": "Movendo arquivos", "copy_file": "Copiando arquivos",
            "web_search": "Pesquisando", "github_build": "Acompanhando o build", "git_commit": "Fazendo o commit", "git_push": "Enviando ao GitHub"}.get(name, "Trabalhando")


CLOSE = asyncio.Lock()
open_: dict[str, Agent] = {}  # by the agent's conversation


# ---------- what it can touch ----------
def owner(project_id: str, path: str, sid: str) -> str:
    """Another agent working now whose part this file is: its name, or ""."""
    return next((a.info["title"] for a in open_.values() if a.sid != sid and a.project_id == project_id and a.info["status"] in ("running", "paused")
                 and path in {*a.info["files"], *a.info["changed"]} and sid not in a.info.get("lends", [])), "")


def titles(parent: str) -> list[str]:
    return [a.info["title"] for a in open_.values() if a.parent == parent]


def wrote(sid: str, path: str):
    a = open_.get(sid)
    if a and path not in a.info["changed"]:
        a.info["changed"].append(path)


# ---------- keeping ----------
async def _save(a: Agent):
    await db.sessions.update_one({"_id": oid(a.sid)}, {"$set": {"agent": a.info, "updated_at": now_iso()}})


async def _docs(parent: str) -> list[dict]:
    """The agents of a conversation, the first first. One the app left in the middle when it closed is told as stopped."""
    docs = await db.sessions.find({"parent": parent}).sort("created_at", 1).to_list(200)
    for d in docs:
        live = open_.get(str(d["_id"]))
        if live:
            d["agent"] = live.info
        elif d["agent"]["status"] in LIVE:
            d["agent"] = {**d["agent"], "status": "stopped", "why": "o LUMNA fechou no meio; dá para retomar"}
    return docs


async def view(parent: str) -> list[dict]:
    from routes_chat import ASKING
    out = []
    for d in await _docs(parent):
        sid, i, a = str(d["_id"]), d["agent"], open_.get(str(d["_id"]))
        ask = next((x["tool"] for k, x in ASKING.items() if k.startswith(f"{sid}:")), None)
        waits = [x["agent"]["title"] for x in await _docs(parent) if str(x["_id"]) in i["after"] and x["agent"]["status"] != "done"] if i["status"] == "waiting" else []
        out.append({"id": sid, "n": i["n"], "title": i["title"], "task": i["task"], "status": i["status"], "why": i.get("why", ""), "closing": i["closing"], "batch": i["batch"],
                    "files": i["files"], "changed": i["changed"], "told": i["told"], "unread": len(a.notes) if a else 0, "waits": waits,
                    "now": a.now if a and i["status"] == "running" else "", "line": a.line if a and i["status"] == "running" else "", "ask": ask,
                    "spent": a.meter.out() if a and a.meter else i.get("spent"), "started_at": i.get("started_at"), "ended_at": i.get("ended_at"), "message_id": i.get("message_id")})
    return out


# ---------- working ----------
SAID = {"running": "trabalhando", "paused": "pausado", "waiting": "esperando a vez", "done": "terminou", "failed": "falhou", "stopped": "parado"}

RULES = """AGENTES (modo equipe): aqui você conversa, lê e coordena; quem mexe nos arquivos, roda comandos, abre o app e usa o Git são os seus agentes, no fundo, enquanto a conversa segue livre. Você não tem ferramenta para mudar arquivos: todo trabalho passa por um agente.
- PEDIU TRABALHO: diga numa ou duas frases o que entendeu e como vai dividir, e chame start_agents na mesma resposta. Use o MENOR número de agentes que resolve: um para pedido pequeno ou de um arquivo só; dois ou mais (até 4) só quando as partes são separadas de verdade e podem andar ao mesmo tempo. Cada arquivo é de um agente só. Quando uma parte precisa da outra pronta, use depois_de.
- A tarefa de cada agente é tudo o que ele sabe: escreva completa, com o que foi combinado, os nomes e caminhos exatos, o visual, e o que as partes têm em comum (nomes de funções, formatos, cores), para elas encaixarem.
- ELE MUDOU OU COMPLETOU ALGO enquanto trabalham: tell_agent na hora, para cada agente que a mudança atinge. Não abra agente novo para o que já tem dono. Terminou e ele quer ajuste: tell_agent também, o agente lembra do que fez.
- PAUSAR, RETOMAR, PARAR, REINICIAR: control_agent, na hora.
- PERGUNTOU COMO ESTÁ: responda pela lista abaixo, só o que está nela.
- NÃO DIGA QUE FEZ. O trabalho acabou de começar: fale no futuro ("o agente da tela já começou"). Cada agente avisa aqui quando termina, e a conferência final é automática: não prometa avisar nem repita o que eles contaram.
- Pergunta, ideia ou conversa: responda direto, sem agente. Para ler o projeto, use as ferramentas de leitura."""

WORKER = """VOCÊ É UM DOS AGENTES DA EQUIPE ("{title}"). Você faz a sua parte sozinha, no fundo; ele está conversando em outro lugar e pode mandar recados no meio, que valem mais do que a tarefa.
- Faça a tarefa inteira agora, com as ferramentas, sem perguntar: decida o que faltar e conte o que decidiu.
- Mexa só no que é da sua parte. Os outros agentes trabalham na mesma pasta ao mesmo tempo: se algo fora da sua parte precisa mudar, diga no fim. Não faça commit nem envio, a não ser que a tarefa peça.
- No fim, conte em poucas frases, para ele, o que ficou pronto e o que ficou em aberto. Só a sua parte, sem se apresentar."""

CLOSING = """Junte e confira o trabalho que os agentes acabaram de fazer neste projeto.

O pedido dele:
{asked}

As partes:
{parts}

Leia os arquivos que eles fizeram e veja se as partes encaixam (nomes, importações, caminhos, formatos, visual). Conserte o que não encaixar. Se for um programa e você tiver run_command, rode o que o projeto tem de teste ou build e abra o app para ver funcionando. Se for texto, confira só a coerência entre os arquivos. Depois conte a ele, numa resposta curta, o que o projeto faz agora e o que ficou em aberto."""


CLOSING_END = CLOSING[-40:]


async def state(parent: str) -> str:
    """What she knows of them, in her instructions."""
    rows = []
    for a in (await view(parent))[-12:]:
        more = [f"agora: {a['now']}" if a["now"] else "", "esperando o OK dele para: " + (a["ask"]["args"].get("comando") or a["ask"]["name"]) if a["ask"] else "", a["why"],
                f"espera: {', '.join(a['waits'])}" if a["waits"] else "", f"já gravou: {', '.join(a['changed'][-6:])}" if a["changed"] else "nada gravado ainda" if a["status"] in LIVE else "",
                f"recados: {' | '.join(x[:120] for x in a['told'][-3:])}" if a["told"] else ""]
        rows.append(f"{a['n']}. {a['title']} [{SAID[a['status']]}] " + "; ".join(x for x in more if x) + f"\n   tarefa: {a['task'][:300]}")
    return RULES + "\n\nOS AGENTES DESTA CONVERSA AGORA:\n" + ("\n".join(rows) or "(nenhum)")


TALK, TALK_CHARS = 20, 14_000  # of the conversation, what goes to each agent


async def _talk(parent: str) -> str:
    """The conversation, for who wasn't there: the summary of its beginning and its end, his words longer than hers."""
    found = [m for m in await db.messages.find({"session_id": parent}).sort("created_at", -1).to_list(TALK) if (m.get("content") or "").strip()]
    lines, left = [], TALK_CHARS
    for m in found:  # the newest first, while they fit: cut between messages, never in the middle of one
        size = 3000 if m["role"] == "user" else 1200
        line = f"{'Ele' if m['role'] == 'user' else 'Você'}: {m['content'][:size]}{'…' if len(m['content']) > size else ''}"
        if len(line) > left:
            break
        left -= len(line)
        lines.append(line)
    about = (await db.sessions.find_one({"_id": oid(parent)}) or {}).get("summary") or ""
    return (f"(O começo, em resumo)\n{about[:4000]}\n\n" if about else "") + "\n".join(reversed(lines))


def _busy() -> int:
    return sum(a.info["status"] == "running" for a in open_.values())


async def _go(a: Agent, content: str):
    """Starts (or starts again) its answer."""
    import routes_chat as chat
    a.info.update(status="running", why="", started_at=now_iso(), ended_at=None, next="")  # (from here on nobody else starts it)
    a.paused, a.error, a.message, a.now, a.line, a.again = False, "", None, "Começando", "", False
    others = [f"- {o.info['title']}: {', '.join(o.info['files']) or o.info['task'][:160]}" for o in open_.values() if o.sid != a.sid and o.parent == a.parent]
    a.about = WORKER.format(title=a.info["title"]) + ("\nOS OUTROS, AGORA:\n" + "\n".join(others) if others else "") + f"\n\nO FIM DA CONVERSA DELE COM VOCÊ:\n{await _talk(a.parent)}"
    if open_.get(a.sid) is not a:
        return  # stopped, or its conversation deleted, meanwhile
    job = chat.jobs[a.sid] = chat.Job(_work(a, chat.ChatIn(content=content, mode="chat", fluid=True, keep=True, use_rag=False)))
    a.task = job.task
    chat.keep_awake()
    await _save(a)


async def _work(a: Agent, body):
    import routes_chat as chat
    status, why = "failed", ""
    try:
        async with aclosing(await chat._turn(a.sid, body, ctl=a)) as it:
            async for ev in it:
                a.hear(ev)
                yield ev
        status, why = ("done", "") if a.message and not a.error else ("failed", a.error or "a resposta não terminou")
    except (asyncio.CancelledError, GeneratorExit):
        status = "stopped"
        raise
    except HTTPException as e:
        why = str(e.detail)
    except Exception as e:
        log.exception("agente interrompido")
        why = f"erro do app: {e.__class__.__name__}"
    finally:
        chat._background(_ended(a, status, why))


async def _ended(a: Agent, status: str, why: str):
    if a.again or open_.get(a.sid) is not a:
        return  # started over, or its conversation is gone
    a.task = None
    if a.meter:
        before = a.info.get("spent") or {"usd": 0, "tokens": 0, "guessed": False}
        now = a.meter.out()
        a.info["spent"] = {"usd": round(before["usd"] + now["usd"], 4), "tokens": before["tokens"] + now["tokens"], "guessed": before["guessed"] or now["guessed"]}
        a.meter = None
    if status == "done" and a.notes:  # a note that came as it was finishing: it goes on
        return await _go(a, a.read())
    a.info.update(status=status, why=why, ended_at=now_iso(), next=a.read())
    if status != "stopped":
        a.info["message_id"] = await _report(a)
    del open_[a.sid]
    await _save(a)
    async with CLOSE:  # two ending together: only one of them calls who joins the parts
        await _close(a)
    await _pump()


async def _report(a: Agent) -> str:
    """Its report goes to the conversation: its own words, already checked, with the files and the proofs."""
    tag = {"id": a.sid, "n": a.info["n"], "title": a.info["title"], "status": a.info["status"], "closing": a.info["closing"]}
    src = a.message or {}
    keep = {k: src[k] for k in ("content", "model", "provider", "task", "tools", "proofs", "apk", "app", "artifacts", "action_ids", "check", "build", "refused") if src.get(k)}
    if a.info["status"] == "failed":
        keep["content"] = ((src.get("content") or "") + f"\n\nParei antes de terminar: {a.info['why']}").strip()
    m = Message(session_id=a.parent, role="assistant", mode="chat", agent=tag, **{"content": "", **keep})
    mid = str((await db.messages.insert_one(m.to_mongo())).inserted_id)
    if m.build:
        await db.messages.update_one({"_id": oid(mid)}, {"$set": {"build": {**m.build, "plan_id": mid}}})
    for x in m.action_ids:
        await db.actions.update_one({"_id": oid(x)}, {"$set": {"message_id": mid}})
    await db.sessions.update_one({"_id": oid(a.parent)}, {"$set": {"updated_at": now_iso()}})
    return mid


async def _close(a: Agent):
    """A job split in parts ended: one last agent puts them together, once."""
    docs = [d for d in await _docs(a.parent) if d["agent"]["batch"] == a.info["batch"]]
    parts = [d["agent"] for d in docs if d["agent"]["status"] == "done" and d["agent"]["changed"]]
    if len(parts) < 2 or any(d["agent"]["closing"] or d["agent"]["status"] in LIVE for d in docs):
        return
    asked = next((m["content"] for m in await db.messages.find({"session_id": a.parent, "role": "user", "created_at": {"$lt": docs[0]["created_at"]}}).sort("created_at", -1).to_list(1)), "")
    text = CLOSING.format(asked=asked[:3000] or "(na conversa)", parts="\n".join(f"- {p['title']}: {p['task'][:500]}\n  arquivos: {', '.join(p['changed'][:30])}" + "".join(f"\n  ele mudou no meio: {t[:300]}" for t in p["told"]) for p in parts))
    await _new(a.parent, a.project_id, [{"title": "Juntar e conferir", "task": text, "files": [], "after": []}], a.info["batch"], closing=True)


async def _new(parent: str, project_id: str, items: list[dict], batch: str, closing: bool = False) -> list[Agent]:
    talk = Session.from_mongo(await db.sessions.find_one({"_id": oid(parent)}))
    n, made, ids = len(await _docs(parent)), [], {}
    for i, x in enumerate(items, 1):
        info = {"n": n + i, "title": x["title"], "task": x["task"], "files": x["files"], "after": [ids.get(t, t) for t in x["after"]], "batch": batch, "closing": closing, "status": "waiting",
                "why": "", "changed": [], "told": [], "next": ""}
        s = Session(project_id=project_id, nsfw=talk.nsfw, title=x["title"], system_prompt=talk.system_prompt, parent=parent, agent=info)
        s.id = str((await db.sessions.insert_one(s.to_mongo())).inserted_id)
        ids[x["title"]] = s.id
        a = open_[s.id] = Agent(s.id, parent, project_id, info)
        made.append(a)
    await _pump()
    return made


async def _pump():
    """Whoever waits and can start, starts: the ones it depends on are done and there is room."""
    for a in list(open_.values()):
        if a.info["status"] != "waiting" or a.task or _busy() >= AT_ONCE:
            continue
        left = [d for d in await _docs(a.parent) if str(d["_id"]) in a.info["after"] and d["agent"]["status"] != "done"]
        if not left and a.info["status"] == "waiting" and not a.task and _busy() < AT_ONCE:
            await _go(a, a.info["next"] or a.info["task"])


# ---------- orders ----------
async def find(parent: str, who: str) -> Optional[dict]:
    """The agent she (or he) means: its number, its name or a piece of it."""
    docs, who = await _docs(parent), str(who).strip().lower().lstrip("#")
    return (next((d for d in docs if who in (str(d["agent"]["n"]), str(d["_id"]).lower())), None) or next((d for d in reversed(docs) if d["agent"]["title"].lower() == who), None)
            or next((d for d in reversed(docs) if who and (who in d["agent"]["title"].lower() or d["agent"]["title"].lower() in who)), None))


def _wake(d: dict) -> Agent:
    """One that had ended, back among the open ones."""
    sid = str(d["_id"])
    return open_.setdefault(sid, Agent(sid, d["parent"], d["project_id"], {**d["agent"], "status": "waiting"}))


async def tell(d: dict, note: str) -> str:
    a, i = open_.get(str(d["_id"])), d["agent"]
    i["told"] = [*i["told"], note][-20:]
    if a and a.task:
        a.notes.append(f"RECADO DELE, AGORA (vale mais do que a tarefa; ajuste o que já fez e siga):\n{note}")
        if not a.paused:
            a.poke()
        await _save(a)
        return "recado entregue; ele lê quando for retomado" if a.paused else "recado entregue: parou o que escrevia para ler e já segue com a mudança"
    if a:
        i["task"] += f"\n\nDepois ele acrescentou: {note}"
        await _save(a)
        return "ainda não tinha começado: a mudança entrou na tarefa"
    a = _wake(d)
    a.info["next"] = "\n\n".join(x for x in (a.info.get("next"), note) if x)
    a.info["after"] = []
    await _save(a)
    await _pump()
    return "voltou ao trabalho com esse recado" if a.task else "volta ao trabalho com esse recado assim que houver vaga"


async def control(d: dict, action: str) -> str:
    """pause | resume | stop | restart; what happened, or HTTPException."""
    import routes_chat as chat
    a, i = open_.get(str(d["_id"])), d["agent"]
    if action == "pause":
        if not a or i["status"] == "paused":
            raise HTTPException(409, f"{i['title']} não está trabalhando ({SAID[i['status']]}).")
        a.paused = True
        i["status"] = "paused"
        a.poke()
        await _save(a)
        await _pump()
        return "pausado: o que já gravou fica"
    if action == "resume":
        if i["status"] in ("running", "done"):
            raise HTTPException(409, f"{i['title']} não está parado ({SAID[i['status']]}).")
        if a and a.task:
            a.paused, i["status"] = False, "running"
            a.news.set()
            await _save(a)
            return "retomado de onde parou"
        was = i["status"]
        a = a or _wake(d)
        began = bool(i.get("started_at"))
        more = a.info.get("next")
        await _go(a, more if was != "stopped" and more else ("Continue a sua parte de onde parou: veja o que já está no disco e termine o que falta." + (f"\n\n{more}" if more else "")) if began else a.info["task"])
        return "retomado de onde parou" if began else "começou agora"
    if action == "stop":
        if not a:
            raise HTTPException(409, f"{i['title']} não está trabalhando ({SAID[i['status']]}).")
        if a.task:
            await chat.stop(a.sid)
            for _ in range(50):
                if a.sid not in open_:
                    break
                await asyncio.sleep(0.02)
        else:
            i.update(status="stopped", why="", ended_at=now_iso())
            open_.pop(a.sid, None)
            await _save(a)
            await _pump()
        return "parado: o que já gravou fica, e dá para retomar"
    if action == "restart":
        if a and a.task:
            a.again = True
            await chat.stop(a.sid)
            a.task = None
        a = a or _wake(d)
        a.notes, a.poked, a.meter = [], False, None
        await db.messages.delete_many({"session_id": a.sid})
        await readings.forget(a.sid)
        again = a.info["task"] + ("\n\nMudanças que ele já pediu:\n" + "\n".join(f"- {t}" for t in a.info["told"]) if a.info["told"] else "")
        if a.info["changed"]:
            again += f"\n\n(Você está recomeçando do zero. Da outra vez ficou no disco: {', '.join(a.info['changed'][:30])}. Leia antes de refazer.)"
        await _go(a, again)
        return "recomeçou do zero"
    raise HTTPException(400, "Não conheço essa ordem.")


async def forget(parent: str):
    """Its conversation was deleted: they stop, and theirs go too."""
    import routes_chat as chat
    for d in await db.sessions.find({"parent": parent}).to_list(500):
        sid = str(d["_id"])
        open_.pop(sid, None)
        await chat.stop(sid)
        await db.messages.delete_many({"session_id": sid})
        await readings.forget(sid)
        await db.sessions.delete_one({"_id": d["_id"]})


# ---------- her tools ----------
def _clean(path) -> str:
    return posixpath.normpath(str(path).strip().replace("\\", "/")).lstrip("/") if str(path).strip() else ""


def make(project: Project, sid: str) -> list[Tool]:
    async def start_agents(args: dict) -> Outcome:
        raw = args.get("agentes")
        if isinstance(raw, dict):
            raw = [raw]
        items = [{"title": str(x.get("nome") or "").strip()[:60], "task": str(x.get("tarefa") or "").strip(), "files": [p for f in x.get("arquivos") or [] if (p := _clean(f))],
                  "after": [str(t).strip()[:60] for t in x.get("depois_de") or []]} for x in raw or [] if isinstance(x, dict)]
        if not items or any(not x["title"] or not x["task"] for x in items):
            return Outcome("Erro: cada agente precisa de nome e tarefa.", "Agente sem nome ou tarefa", status="error")
        docs = await _docs(sid)
        if len({x["title"].lower() for x in items}) < len(items):
            return Outcome("Erro: dois agentes com o mesmo nome.", "Dois agentes com o mesmo nome", status="error")
        if len(items) > 4 or sum(d["agent"]["status"] in LIVE for d in docs) + len(items) > OPEN:
            return Outcome(f"Erro: são no máximo 4 por vez e {OPEN} em aberto. Junte partes ou espere.", "Agentes demais", status="error")
        for n, x in enumerate(items):
            known = [y["title"] for y in items[:n]]
            for k, t in enumerate(x["after"]):
                if t not in known:
                    other = await find(sid, t)
                    if not other:
                        return Outcome(f"Erro: depois_de \"{t}\": não há agente com esse nome antes deste. Ponha quem vem primeiro antes na lista.", f"Não achou o agente {t}", status="error")
                    x["after"][k] = str(other["_id"])
            for y in items[:n]:
                if (same := set(x["files"]) & set(y["files"])) and y["title"] not in x["after"]:
                    return Outcome(f"Erro: {', '.join(same)} está com {y['title']} e {x['title']}. Cada arquivo é de um agente só: junte os dois ou use depois_de.", "Dois agentes no mesmo arquivo", status="error")
            for d in docs:
                if d["agent"]["status"] in LIVE and str(d["_id"]) not in x["after"] and (same := set(x["files"]) & {*d["agent"]["files"], *d["agent"]["changed"]}):
                    return Outcome(f"Erro: {', '.join(same)} já está com o agente {d['agent']['n']} ({d['agent']['title']}), que ainda trabalha. Mande a mudança para ele com tell_agent.", "Esse arquivo já tem agente", status="error")
        made = await _new(sid, project.id, items, uuid.uuid4().hex[:8])
        rows = "\n".join(f"{a.info['n']}. {a.info['title']}: {'começou' if a.task else 'na vez, começa quando puder'}" for a in made)
        return Outcome(f"OK, no fundo:\n{rows}\nNada está pronto ainda. Diga a ele em uma frase quem começou (se ainda não disse) e pare: cada um avisa quando terminar.",
                       ("Começou: " if len(made) == 1 else f"{len(made)} agentes: ") + ", ".join(a.info["title"] for a in made))

    async def tell_agent(args: dict) -> Outcome:
        note, d = str(args.get("recado") or "").strip(), await find(sid, args.get("agente") or "")
        if not d or not note:
            return Outcome("Erro: " + ("diga o recado." if d else "não achei esse agente. Use o número da lista."), "Recado sem agente", status="error")
        return Outcome(f"OK, {d['agent']['title']}: {await tell(d, note)}.", f"Recado para {d['agent']['title']}")

    async def control_agent(args: dict) -> Outcome:
        what = {"pausar": "pause", "retomar": "resume", "parar": "stop", "reiniciar": "restart"}.get(str(args.get("acao") or "").strip().lower())
        who = str(args.get("agente") or "").strip().lower()
        if not what:
            return Outcome("Erro: acao é pausar, retomar, parar ou reiniciar.", "Ordem desconhecida", status="error")
        fits = {"pause": ("running", "waiting"), "resume": ("paused", "stopped", "failed"), "stop": LIVE, "restart": (*LIVE, "stopped", "failed", "done")}[what]
        todo = [d for d in await _docs(sid) if d["agent"]["status"] in fits and (what != "restart" or d["agent"]["status"] in LIVE)] if who in ("todos", "todas", "tudo") else [d for d in [await find(sid, who)] if d]
        if not todo:
            return Outcome("Erro: não há agente para isso. Veja a lista.", "Nenhum agente para isso", status="error")
        done = []
        for d in todo:
            try:
                done.append((d["agent"]["title"], await control(d, what)))
            except HTTPException as e:
                return Outcome(f"Erro: {e.detail}", str(e.detail), status="error")
        verb = {"pause": "Pausou", "resume": "Retomou", "stop": "Parou", "restart": "Reiniciou"}[what]
        return Outcome("OK. " + "; ".join(f"{t}: {x}" for t, x in done) + ".", f"{verb} {', '.join(t for t, _ in done)}")

    who = {"type": "string", "description": "O número ou o nome do agente, como está na lista"}
    return [
        Tool("start_agents", "Começar agentes", "Passa trabalho para um ou mais agentes, que trabalham ao mesmo tempo no fundo enquanto você segue conversando. É o único jeito de criar ou mudar arquivos, rodar comandos, abrir o app e usar o Git.",
             {"type": "object", "properties": {"agentes": {"type": "array", "items": {"type": "object", "properties": {
                 "nome": {"type": "string", "description": "Curto, pelo que ele faz: Tela inicial"},
                 "tarefa": {"type": "string", "description": "O pedido completo da parte dele, com tudo que foi combinado e o resultado esperado"},
                 "arquivos": {"type": "array", "items": {"type": "string"}, "description": "Os arquivos que são dele, quando já der para saber"},
                 "depois_de": {"type": "array", "items": {"type": "string"}, "description": "Nomes dos agentes que precisam terminar antes de este começar"}}, "required": ["nome", "tarefa"]}}}, "required": ["agentes"]}, start_agents),
        Tool("tell_agent", "Recado para um agente", "Manda na hora uma mudança ou informação nova para um agente: trabalhando, ele ajusta no meio; terminado, volta e faz.",
             {"type": "object", "properties": {"agente": who, "recado": {"type": "string", "description": "O que muda, completo"}}, "required": ["agente", "recado"]}, tell_agent),
        Tool("control_agent", "Controlar um agente", "Pausa, retoma, para ou reinicia (do zero) um agente, na hora. \"todos\" vale para todos.",
             {"type": "object", "properties": {"agente": who, "acao": {"type": "string", "enum": ["pausar", "retomar", "parar", "reiniciar"]}}, "required": ["agente", "acao"]}, control_agent)]


# ---------- his buttons ----------
class NoteIn(BaseModel):
    note: str = Field(min_length=1, max_length=8000)


async def _mine(aid: str) -> dict:
    import routes_chat as chat
    s = await chat._session(aid)
    d = next((x for x in await _docs(s.parent) if str(x["_id"]) == aid), None) if s.parent else None
    if not d:
        raise HTTPException(404, "Agente não encontrado")
    return d


@router.get("/sessions/{sid}/agents")
async def list_agents(sid: str):
    import routes_chat as chat
    await chat._session(sid)
    return await view(sid)


@router.post("/agents/{aid}/tell")
async def tell_it(aid: str, body: NoteIn):
    return {"said": await tell(await _mine(aid), body.note.strip())}


@router.post("/agents/{aid}/{action}")
async def control_it(aid: str, action: str):
    return {"said": await control(await _mine(aid), action)}
