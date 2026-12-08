"""Fluid conversation (Beta): one chat where the user just talks — "vamos planejar", "pode construir",
"desfaz isso" — and the turn goes to the right action of the project's mode (modes.py) by itself.

The gate reads ONLY the user's message, never the model's: Emma can't promote herself to building.
It is plain rules on purpose (no model call): what unlocks building is predictable and tested.

    chat   talking (the default; anything not clearly asking for more)
    plan   the user asks for a plan
    build  the user asks to build: the pending plan is approved and built; without one, the Planner
           plans first and the page builds it right after (the user already asked to build)
    undo   "desfaz isso": the last construction goes back (POST /plans/{id}/undo)
    continue "continua": a construction that stopped halfway goes on with the files still missing
    ask    "bora?" with something to do: the page asks what they mean (plan, build or keep talking)
"""
import re
import unicodedata
from typing import Optional

from fastapi import APIRouter
from pydantic import BaseModel, Field

import modes
from core import db, oid

router = APIRouter(prefix="/api")


def norm(text: str) -> str:
    t = unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s?]", " ", t)).strip()


# "não constrói ainda", "sem mexer nos arquivos", "só planeja": never builds.
NEG = re.compile(r"\b(nao|sem|nem|antes de|evita)\b[\w\s]{0,25}\b(constr|implement|mex|aplic|alter|cod|program|escrev)|\bso (planej|convers|fala|pensa)")
# Asks to build: an imperative ("constrói", "implementa") or a go-ahead with the verb ("pode construir",
# "bora implementar"), or a set phrase. "construir" alone ("o que acha de construir…") is not an ask.
BUILD = re.compile(
    r"\b(constroi|constroe|construa|implementa|implemente|codifica|codifique)\b"
    r"|\b(pode|podes|bora|vamos|ja|agora|entao|quero que (voce )?)\s?(ja |agora |entao )?(construir|constroi|implementar|codar|codificar|programar|aplicar|executar)\b"
    r"|\b(maos a obra|manda ver|poe a mao na massa|aplica (o plano|isso|as mudancas|as alteracoes)|executa (o plano|isso))\b"
    # Writing projects: "escreve o capítulo 1", "pode escrever a cena" (the deliverable goes to the files).
    r"|\b(escreve|escreva|escrever|redige|redija|redigir)( ai| agora| ja)? (o|a|os|as|um|uma|esse|essa|este|esta)( primeir[oa]| proxim[oa]| nov[oa])? (capitulo|capitulos|cena|cenas|historia|conto|roteiro|texto|prologo|epilogo|arquivo|arquivos)\b")
# A question about building ("como você construiria?", "será que dá pra implementar?") is talk.
QUESTION_START = re.compile(r"^(como|o que|oque|qual|quais|por que|porque|sera|voce acha|vc acha|quando|onde|da pra|daria pra|seria)\b")
# "Go ahead" said briefly: builds only an existing plan.
GO = re.compile(r"^(ok |ta |beleza |perfeito |fechado |otimo |show |boa |sim |isso )?(pode (fazer|seguir|ir|mandar|comecar|executar)|faz( isso| ai| ele)?|manda( bala| ai)?|segue|vai( la| fundo)?|aprovado|pode)( entao)?( ?\?)?$")
PLAN = re.compile(r"\b(planej\w*|planeja|(monta|faz|cria|escreve|faca|prepara|bola|traca)( um| o| uns)? (plano|passo a passo|roteiro)|organiza (os|em) passos)\b")
UNDO = re.compile(r"\b(desfaz\w*|desfazer|reverte\w*)\b|\bvolta (como|do jeito que) (era|estava)\b")
CONTINUE = re.compile(r"^(pode )?(continua|continue|continuar|termina|termine|terminar|finaliza|finalize)( (a construcao|o build|o plano|ai|isso|de onde parou))?( ?\?)?$")
# "bora?", "vamos?", "partiu": eager, but for what?
AMBIG = re.compile(r"^(e )?(bora|vamos|partiu|simbora|bora la|vamos la|bora nessa|vamos nessa|e ai|entao)( entao)?( ?\?)?$")


def classify(text: str) -> str:
    """The user's wish as one word: build, go, plan, undo, ambig or chat (the gate decides the rest)."""
    t = norm(text)
    if not t:
        return "chat"
    if UNDO.search(t) and len(t.split()) <= 12:
        return "undo"
    if NEG.search(t):
        return "plan" if PLAN.search(t) else "chat"
    if BUILD.search(t) and not QUESTION_START.match(t):
        return "build"
    if PLAN.search(t):
        return "plan"
    if CONTINUE.match(t):
        return "continue"
    if GO.match(t):
        return "go"
    if AMBIG.match(t):
        return "ambig"
    return "chat"


class IntentIn(BaseModel):
    content: str = Field(default="", max_length=20000)
    session_id: Optional[str] = None
    project_id: Optional[str] = None


QUESTION = {
    "text": "Pra quê, amor?",
    "options": [
        {"key": "plan", "label": "Só fechar o plano", "desc": "Escrevo os passos aqui na conversa, sem mexer em arquivo."},
        {"key": "build", "label": "Já construir", "desc": "Mexo nos arquivos do projeto."},
        {"key": "chat", "label": "Continuar conversando", "desc": "Ainda tem coisa pra decidir antes."},
    ],
}


async def _latest(session_id: Optional[str], query: dict) -> Optional[dict]:
    if not session_id:
        return None
    docs = await db.messages.find({"session_id": session_id, **query}).sort("created_at", -1).to_list(1)
    return docs[0] if docs else None


async def decide(content: str, session_id: Optional[str], project_id: Optional[str]) -> dict:
    session = await db.sessions.find_one({"_id": oid(session_id)}) if session_id else None
    project_id = project_id or (session or {}).get("project_id")
    mode = await modes.mode_of(project_id) if project_id else None
    keys = {e: await modes.action_with(mode, e) for e in ("chat", "plan", "build")} if mode else {}
    out = {"intent": "chat", "action": keys.get("chat"), "kind": classify(content)}
    kind = out["kind"]
    # Planning and building happen inside a project whose mode has those actions; elsewhere, talk.
    can_plan, can_build = bool(project_id and keys.get("plan")), bool(project_id and keys.get("build"))
    pending = await _latest(session_id, {"plan_doc_status": "proposed"})
    if kind == "undo":
        last = await _latest(session_id, {"build": {"$ne": None}})
        if last and (last.get("build") or {}).get("applied"):
            return {**out, "intent": "undo", "build_id": str(last["_id"])}
        return out
    if kind == "continue" and can_build:
        last = await _latest(session_id, {"build": {"$ne": None}})
        b = (last or {}).get("build") or {}
        if b.get("missing") and b.get("plan_id"):
            return {**out, "intent": "continue", "action": keys["build"], "plan_id": b["plan_id"], "build_id": str(last["_id"]), "missing": b["missing"]}
        return out
    if kind == "build" and can_build:
        if pending:
            return {**out, "intent": "build", "action": keys["build"], "plan_id": str(pending["_id"])}
        if can_plan:
            return {**out, "intent": "plan_build", "action": keys["plan"]}
        return {**out, "intent": "build", "action": keys["build"]}
    if kind == "go" and can_build and pending:
        return {**out, "intent": "build", "action": keys["build"], "plan_id": str(pending["_id"])}
    if kind == "plan" and can_plan:
        return {**out, "intent": "plan", "action": keys["plan"]}
    if kind in ("ambig", "go") and can_build and (pending or kind == "ambig"):
        return {**out, "intent": "ask", "question": QUESTION, "plan_id": str(pending["_id"]) if pending else None}
    return out


@router.post("/intent")
async def intent(body: IntentIn):
    return await decide(body.content, body.session_id, body.project_id)
