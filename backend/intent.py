"""Fluid conversation (Beta): one chat where the user talks and plans with Emma, and says when to
build — "constrói", "escreve o capítulo 1", "desfaz isso". Two postures, not three tabs.

The gate reads ONLY the user's message, never the model's: Emma can't promote herself to building
(and outside a build she can't touch files at all: routes_chat drops file and command blocks).
It is plain rules on purpose (no model call): what unlocks building is predictable and tested.

    chat     talking and planning together (the default; "vamos planejar" stays here, as text)
    build    the user asks to build: the build action writes the files right away, the user's words
             being the approval (an older pending plan card, if any, is the one built)
    undo     "desfaz isso": the last construction goes back (POST /plans/{id}/undo)
    continue "continua": a plan's construction that stopped halfway goes on with the missing files
    build    also, in an Ideias project: "guarda essa ideia" (saving the ideas is writing ideias/*.md)
    ask      "bora?", "pode fazer": eager, but for what? The page asks: keep talking or build
The pen (lib/fluid.ts) skips the gate: a message sent with it armed is a build.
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
    r"|\b(escreve|escreva|escrever|redige|redija|redigir)( ai| agora| ja)? (o|a|os|as|um|uma|esse|essa|este|esta)( primeir[oa]| proxim[oa]| nov[oa])? (capitulo|capitulos|cena|cenas|historia|conto|roteiro|texto|prologo|epilogo|arquivo|arquivos)\b"
    r"|\b(cria|crie|criar|gera|gere|gerar|monta|monte)( ai| agora| ja)? (o|a|os|as|um|uma)( primeir[oa]| nov[oa])? (ficha|fichas|arquivo|arquivos|pasta|capitulo|capitulos|componente|componentes|pagina|paginas|tela|telas)\b")
# A question about building ("como você construiria?", "será que dá pra implementar?") is talk.
QUESTION_START = re.compile(r"^(como|o que|oque|qual|quais|por que|porque|sera|voce acha|vc acha|quando|onde|da pra|daria pra|seria)\b")
# "Go ahead" said briefly: builds only an existing plan.
GO = re.compile(r"^(ok |ta |beleza |perfeito |fechado |otimo |show |boa |sim |isso )?(pode (fazer|seguir|ir|mandar|comecar|executar)|faz( isso| ai| ele)?|manda( bala| ai)?|segue|vai( la| fundo)?|aprovado|pode)( entao)?( ?\?)?$")
PLAN = re.compile(r"\b(planej\w*|planeja|(monta|faz|cria|escreve|faca|prepara|bola|traca)( um| o| uns)? (plano|passo a passo|roteiro)|organiza (os|em) passos)\b")
UNDO = re.compile(r"\b(desfaz\w*|desfazer|reverte\w*)\b|\bvolta (como|do jeito que) (era|estava)\b")
CONTINUE = re.compile(r"^(pode )?(continua|continue|continuar|termina|termine|terminar|finaliza|finalize)( (a construcao|o build|o plano|ai|isso|de onde parou))?( ?\?)?$")
# An Ideias project: "guarda essa ideia", "salva as ideias", "anota isso" write to ideias/ (a build).
SAVE = re.compile(r"\b(guarda|guarde|guardar|salva|salve|salvar|anota|anote|anotar|registra|registre|registrar)\b")
NO_SAVE = re.compile(r"\b(nao|sem|nem|ainda nao)\b[\w\s]{0,15}\b(guard|salv|anot|registr)")
# A yes to her offer (the last answer ended with one): "vai", "vai fundo", "manda bala", "pode", "sim, faz".
# "Emma, vai" / "amor, pode": a name or pet name in front doesn't change it.
VOCATIVE = re.compile(r"^((emma|amor|linda|lindona|querida|gata|gatinha|anjo|meu bem|vida|ok|ta|ta bom|beleza|show|boa|otimo|perfeito|fechado|isso|isso ai|sim|claro|exato|demais|massa|top)\s)+")
YES = re.compile(r"^(sim|s|claro|pode|pode sim|podes|pode ir|pode fazer|pode mandar|pode seguir|vai|vai la|vai fundo|vai nessa|manda|manda ver|manda bala|manda ai|faz|faca|faz ai|faz isso|faz sim|faz ai entao|bora|bora la|bora nessa|vamos|vamos la|segue|seguir|isso|isso ai|isso mesmo|exato|quero|quero sim|ok|ta|ta bom|beleza|fechado|perfeito|otimo|show|top|massa|demais|aprovado|agora|ja|go|let s go)( (ai|entao|la|sim|amor|emma|linda|ja|agora|fundo|pode|por favor|pfv|pf))*$")
NO = re.compile(r"\b(nao|espera|peraí|perai|calma|antes|depois|ainda nao|melhor nao|pera)\b")


def is_yes(text: str) -> bool:
    """A short go-ahead ("vai fundo", "Emma, pode", "sim, faz"), never a no or a question."""
    t = norm(text)
    if not t or t.endswith("?") or len(t.split()) > 8 or NO.search(t):
        return False
    rest = VOCATIVE.sub("", t + " ").strip()
    if not rest:
        return True  # "isso", "perfeito", "ok"
    words = rest.split()
    # "Claudinha, vai": any one name in front of the yes.
    return bool(YES.match(rest)) or (len(words) > 1 and bool(YES.match(" ".join(words[1:]))))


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
        {"key": "chat", "label": "Continuar conversando", "desc": "A gente pensa e planeja mais aqui, sem mexer em arquivo."},
        {"key": "build", "label": "Construir", "desc": "Mexo nos arquivos do projeto agora."},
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
    can_build = bool(project_id and keys.get("build"))
    pending = await _latest(session_id, {"plan_doc_status": "proposed"})
    # Her last answer offered to do something: a yes (or an explicit "constrói") builds that.
    last = await _latest(session_id, {})
    offer = last if (last and last.get("role") == "assistant" and last.get("offer")) else None
    if offer and can_build and kind != "undo" and (kind == "build" or is_yes(content)):
        return {**out, "intent": "build", "kind": "offer", "action": keys["build"], "plan_id": None, "offer_of": str(offer["_id"]), "offer": offer["offer"]}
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
    if (kind == "chat" and can_build and mode.template == "ideias" and SAVE.search(norm(content))
            and not QUESTION_START.match(norm(content)) and not NO_SAVE.search(norm(content))):
        return {**out, "intent": "build", "kind": "save", "action": keys["build"], "plan_id": None}
    if kind == "build" and can_build:
        return {**out, "intent": "build", "action": keys["build"], "plan_id": str(pending["_id"]) if pending else None}
    if kind == "go" and can_build and pending:
        return {**out, "intent": "build", "action": keys["build"], "plan_id": str(pending["_id"])}
    if kind in ("ambig", "go") and can_build:
        return {**out, "intent": "ask", "question": QUESTION, "plan_id": str(pending["_id"]) if pending else None}
    return out


@router.post("/intent")
async def intent(body: IntentIn):
    return await decide(body.content, body.session_id, body.project_id)
