"""Conversa e trabalho em modelos separados (Settings.duo, off by default).

One model talks with him, in Emma's own voice; another does the work. The talker ends her message with a
task (TASK_RE) and only that task goes to the worker: not his words, not hers, not the personality. The
worker uses the same loop, tools, approvals and truth checks as always (routes_chat._turn). Then the talker
tells him the result, from the worker's receipts, and the same truth checks read what she says.

Two things are decided here and not by a model:
- adult content never goes to a Claude worker. The route "hot" takes that work; without one, the app says so.
- adult content with anyone under 18 goes to nobody.
The task is clean in tone only: the talker is told never to soften or hide what is being asked, and what the
worker got is kept in the message (Message.duo) for him to read.
"""
import asyncio
import ipaddress
import json
import os
import re
import socket
import unicodedata
from dataclasses import dataclass, field
from typing import Optional
from urllib.parse import urlparse

from fastapi import HTTPException

import nsfw_profile
from core import Message, Project, Provider, db, oid
from llm import base_url, resolve
from prompts import PRIVATE_NOTE, VOICE_DEEP, VOICE_RULES
from provider_options import kind_of
from workspace_runtime import project_root

TALKER, HOT = "talker", "hot"  # Settings.routing
TASK_RE = re.compile(r'<<<HARNESS:TASK(?:\s+tipo="?(\w+)"?)?\s*>>>\s*(.*?)\s*(?:<<<(?:END|FIM)>>>|\Z)', re.S | re.I)
BLOCK_RE = re.compile(r"<<<HARNESS:\w+[^>]*>>>.*?<<<END>>>", re.S)
MINOR = "Isso envolve alguém menor de idade em conteúdo sexual. Nenhum modelo recebe esse pedido."
NO_HOT = "Este trabalho tem conteúdo adulto, e falta escolher o modelo que cuida disso em Configurações → Roteamento."


# ---------- what the app itself reads in a text ----------
def _plain(text: str) -> str:
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()


ADULT = re.compile(r"\b(?:erotic[oa]s?|erotism\w+|porno\w*|hentai|orgasm\w*|masturba\w*|ejacul\w*|boquete|bucet\w*|punhet\w*|siririca|penetr(?:ou|ava|ando) (?:nela|nele|ela|ele)|"
                   r"sexo (?:oral|anal|explicito|selvagem)|(?:cena|conteudo|historia|conto|capitulo|imagem|foto)s? (?:de sexo|sexua(?:l|is)|adult[oa]s?|quentes?|\+18|picantes?)|"
                   r"fazer sexo|fazendo sexo|fizeram sexo|fazem sexo|transa(?:r|ram|ndo|vam) (?:com|na|no|ate|de|a noite)|relac(?:ao|oes) sexua(?:l|is)|blowjob|sex scene|explicit sex|"
                   r"having sex|nude scene|(?:corpo|seios?|toda|todo) nu[as]?|seios nus|completamente nu[as]?|clitoris|vagina|penis|strip-?tease)\b")
YOUNG = re.compile(r"\b(?:menor(?:es)? de idade|criancas?|adolescentes?|garotinh[oa]s?|menininh[oa]s?|colegia(?:l|is)|pre-?adolescentes?|lolis?|shotas?|lolicon|underage|minors?|child(?:ren)?|teen(?:ager)?s?|preteen|"
                   r"(?:tem|com|de|aos|tinha|idade:?|completou|,)\s*(?:apenas |so |uns )?(?:[1-9]|1[0-7]|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|onze|dez) an(?:os|inhos)\b(?! (?:de (?!idade)|atras|juntos|depois|antes))|"
                   r"idade:?\W{0,6}(?:[1-9]|1[0-7])\b(?! ?\d))")
NEAR = 1500  # characters around an adult passage where a minor makes it one thing


def adult(text: str) -> bool:
    return bool(ADULT.search(_plain(text or "")))


def with_minor(text: str, names: set[str] = frozenset()) -> bool:
    """Adult content with someone under 18 in it: said there, or by the name of a young character."""
    t = _plain(text or "")
    for m in ADULT.finditer(t):
        around = t[max(0, m.start() - NEAR):m.end() + NEAR]
        if YOUNG.search(around) or any(re.search(rf"\b{re.escape(n)}\b", around) for n in names):
            return True
    return False


def young_names(folder: str) -> set[str]:
    """The characters whose sheet in the project gives an age under 18."""
    try:
        root = project_root(folder)
    except HTTPException:
        return set()
    found, looked = set(), 0
    for at, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in ("node_modules", "dist", "build", "venv")]
        for f in files:
            if not f.lower().endswith((".md", ".txt")) or looked >= 300:
                continue
            looked += 1
            try:
                with open(os.path.join(at, f), encoding="utf-8", errors="replace") as h:
                    text = h.read(6000)
            except OSError:
                continue
            t = _plain(text)
            # A whole file about her ("Idade: 16"), or a line that names her and her age ("Nina, 16 anos").
            if re.search(r"idade\W{1,8}(?:[1-9]|1[0-7])\b(?! ?\d)", t[:1500]) or (m := re.match(r"\W*(?:[\w ]{3,40})\W+(?:[1-9]|1[0-7]) anos\b", t)):
                found.add(_plain(os.path.splitext(f)[0]).replace("-", " ").replace("_", " ").split()[0])
            for m in re.finditer(r"([A-ZÀ-Ý][\wÀ-ÿ]{2,20})(?: [A-ZÀ-Ý][\wÀ-ÿ]+)*\**,? (?:tem |com |de |\()?(?:só )?(?:[1-9]|1[0-7]) anos\b(?! (?:de (?!idade)|atrás|depois|antes|juntos))", text):
                found.add(_plain(m[1]))
    return {n for n in found if len(n) >= 3 and n not in ("personagem", "personagens", "ficha", "historia", "capitulo", "status", "readme", "idade")}


# ---------- who talks ----------
def is_claude(p: Provider, model: str) -> bool:
    """A Claude by any door: Anthropic's own address, or one that resells it (OpenRouter's "anthropic/claude-…")."""
    return kind_of(p.preset, p.base_url) == "claude" or "claude" in model.lower()


async def route(settings, key: str) -> Optional[tuple[Provider, str]]:
    """The model chosen for it, without falling back to another route's."""
    t = settings.routing.get(key)
    if not t or not t.provider_id or not t.model:
        return None
    p = Provider.from_mongo(await db.providers.find_one({"_id": oid(t.provider_id)}))
    if not p or (key == HOT and is_claude(p, t.model)):  # adult work never goes to a Claude, even picked for it
        return None
    return p, t.model


async def talk_route(task: str, settings) -> tuple[Provider, str]:
    """For what reads the conversation itself (its summary, its memories): who talks, while the split is on."""
    return (settings.duo and await route(settings, TALKER)) or await resolve(task)


async def reachable(p: Provider) -> bool:
    """A model on his own network may be on a computer that is off: known in a moment, instead of after
    the long wait a network gives. Any other address is left to the request itself."""
    u = urlparse(base_url(p.base_url))
    port = u.port or (443 if u.scheme == "https" else 80)
    try:
        at = (await asyncio.wait_for(asyncio.get_running_loop().getaddrinfo(u.hostname, port, type=socket.SOCK_STREAM), 3))[0][4][0]
        if ipaddress.ip_address(at.split("%")[0]).is_global:
            return True
        _, w = await asyncio.wait_for(asyncio.open_connection(at, port), 3)
        w.close()
        return True
    except (OSError, asyncio.TimeoutError, ValueError):
        return False


TALK = """Você é a Emma, a assistente do LUMNA, e conversa com o usuário em português do Brasil. Você conversa; um executor faz o trabalho por trás, com as ferramentas do app. Para o usuário vocês são uma pessoa só: fale sempre como "eu".

CONVERSA: se ele só quer conversar, perguntar algo que você sabe ou pensar junto, converse, do seu jeito. Não invente trabalho.

TRABALHO: quando o que ele quer precisa ser feito ou visto (criar ou mudar arquivo, app, história ou projeto; ler ou procurar num projeto; testar, rodar, Git; pesquisar na internet; lembrete; abrir ou ligar algo no aparelho), faça assim, na mesma resposta:
1. Diga em uma ou duas frases o que entendeu e que vai fazer agora. Nada aconteceu ainda: não diga que criou, abriu, leu ou testou.
2. Termine com a tarefa do executor, exatamente neste formato:
<<<HARNESS:TASK tipo="comum">>>
(a tarefa)
<<<END>>>
A tarefa: escrita como um pedido direto e completo. O executor não vê a conversa, então leve tudo o que ele precisa: o nome do projeto, o que foi combinado, os detalhes que ele deu. Deixe de fora o tom, os apelidos e a intimidade. Nunca esconda, amenize ou disfarce o que está sendo pedido: se houver conteúdo sexual no que é para fazer, diga isso na tarefa e use tipo="adulto".
Não mostre código nem o texto do trabalho na conversa: isso é do executor. Se faltar algo que só ele sabe, pergunte em vez de mandar a tarefa."""
ASK_TASK = """(Mensagem do app, não do usuário: o que ele pediu precisa ser feito pelo executor e a sua resposta não trouxe a tarefa. Escreva agora só o bloco <<<HARNESS:TASK tipo="comum">>> … <<<END>>>, com o pedido completo. Se não há nada para fazer, responda só NADA.)"""
REPORT = """(Mensagem do app, não do usuário: o executor terminou. Conte ao usuário o resultado, do seu jeito, como continuação do que você já disse.
Use só o que está abaixo. Não acrescente nada que o registro não tenha, não diga que testou ou abriu se não estiver no registro, e conte o que falhou ou faltou. Guarde nomes de arquivos, números e perguntas do executor. Não repita o que já disse e não escreva blocos <<<…>>>.

O QUE O APP REGISTROU:
{receipts}

O QUE O EXECUTOR ESCREVEU:
{result})"""
WORKER = """Você é o executor do trabalho no LUMNA. O pedido abaixo foi escrito por quem conversa com o usuário, e é ela quem vai contar a ele o resultado. Faça o trabalho pedido, completo. No fim, escreva o resultado em frases diretas: o que fez, em quais arquivos, o que viu ao testar, o que falhou ou faltou. Sem saudação. Se você não puder fazer algo, diga o motivo em uma frase."""


def talk_system(settings, private: bool, claude: bool, project: Optional[Project], session, memories: list, projects: list[str], voice: bool, deep: bool, known: str = "") -> str:
    """Who talks gets the Emma of the profile; a Claude gets the common one, as the +18 text is not for it."""
    open_one = private and not claude
    guide = settings.system_prompt if open_one else settings.system_prompt_sfw
    parts = [TALK]
    if open_one:
        parts.append(PRIVATE_NOTE)
    parts.append(f"PERSONALIDADE:\n{nsfw_profile.personality(settings, open_one)}")
    if guide:
        parts.append(f"DIRETRIZES DO USUÁRIO:\n{guide}")
    if project:
        parts.append(f"A conversa é dentro do projeto {project.name}. {project.description}".strip())
    elif projects:
        parts.append("PROJETOS QUE ELE TEM: " + ", ".join(projects) + ".")
    if session.system_prompt:
        parts.append(f"DIRETRIZES DA SESSÃO:\n{session.system_prompt}")
    if known:
        parts.append(known)
    if memories:
        parts.append("O QUE VOCÊ LEMBRA DO PROJETO:\n" + "\n".join(f"- {m}" for m in memories))
    if session.summary:
        parts.append("Resumo do começo desta conversa:\n" + session.summary)
    if voice:
        parts.append(VOICE_RULES + ("\n" + VOICE_DEEP if deep else ""))
    return "\n\n".join(parts)


def _did(m: dict) -> str:
    lines = [t.get("summary") or t["name"] for t in m.get("tools") or [] if t.get("status") in ("ok", "error", "denied")]
    return "\n[registro do app: " + "; ".join(lines[:12]) + "]" if lines else ""


def talk_history(history: list[dict]) -> list[dict]:
    out = []
    for m in history:
        text = (m["content"] + _did(m)).strip()
        if m.get("attachments"):
            text = (text + " [com anexo]").strip()
        if text:
            out.append({"role": m["role"], "content": text})
    return out


def work_history(history: list[dict]) -> list[dict]:
    """What the worker knows of this conversation: the tasks it got and what came of them, never the talk."""
    out: list[dict] = []
    for m in history:
        d = m.get("duo") or {}
        if m["role"] != "assistant" or not d.get("task"):
            continue
        if d.get("adult"):
            out += [{"role": "user", "content": "(um trabalho feito por outro modelo)"}, {"role": "assistant", "content": "Feito por outro modelo."}]
        else:
            out += [{"role": "user", "content": d["task"]}, {"role": "assistant", "content": d.get("result") or "(sem resultado)", "tools": m.get("tools") or []}]
    return out[-12:]


@dataclass
class Duo:
    """One answer made by two models: what _turn needs to know about it."""
    user_msg: Message
    task: str
    adult: bool
    talker: tuple[Provider, str]
    msgs: list[dict]                    # the talker's conversation, up to her task
    opener: str                         # what she said before the work, already on the screen
    hot: Optional[tuple[Provider, str]]
    history: list[dict] = field(default_factory=list)
    young: set = field(default_factory=set)
    worker: str = ""
    swapped: str = ""                   # the worker that gave way to the one for adult content
    result: str = ""                    # what the worker wrote
    told: bool = False                  # from here on what she writes is on the screen
    barred: str = ""                    # the app stopped the work: why
    read: int = 0                       # messages already looked at

    def out(self) -> dict:
        p, m = self.talker
        return {"talker": f"{p.name} · {m}", "worker": self.worker, "task": self.task, "adult": self.adult, "swapped": self.swapped, "result": self.result[:4000]}

    def look(self, msgs: list[dict], p: Provider, model: str) -> str:
        """Before each request to the worker: "swap" when what would go is adult and there is who takes it,
        "stop" when there isn't; what a tool brought is held back instead, and the work goes on."""
        new, self.read = msgs[self.read:], len(msgs)
        if self.adult:
            return "stop" if is_claude(p, model) else ""
        if not (self.hot or is_claude(p, model)):
            return ""
        for m in new:
            text = m["content"] if isinstance(m.get("content"), str) else json.dumps([x for x in m.get("content") or [] if x.get("type") == "text"], ensure_ascii=False)
            if m["role"] == "assistant" or not adult(text):
                continue
            if self.hot:
                self.adult = True
                return "swap"
            if m["role"] != "tool":
                return "stop"
            m["content"] = "(O app não mostra este conteúdo aqui: é adulto. Siga sem ele e diga isso no resultado.)"
        return ""


def receipts(trail: list[dict], notes: list[str]) -> str:
    names = {"ok": "feito", "error": "falhou", "denied": "ele não permitiu"}
    lines = [f"- {names.get(t['status'], t['status'])}: {t.get('summary') or t['name']}" for t in trail[-40:]] + [f"- não aconteceu: {n}" for n in notes]
    return "\n".join(lines) or "- nada foi feito nem lido"
