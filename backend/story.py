"""Story projects: the author's guide and the "rédea" (who leads the story).

The guide lives in the project as `historia/guia.md` (the files are the story's memory), with fixed
headings so the settings window can read it back into fields; anything else written there (by the
author, or by Emma when asked) is kept and read too. Emma gets the whole file on every turn.

The rédea is per project: "autor" (the author leads: Emma never decides big plot points, asks at
most one question, and when told "eu guio" she listens), "parceria" (she suggests freely but
confirms big turns) or "livre" (she takes creative initiative). A História project defaults to autor.
"""
import re
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import workspace_runtime as wr
from core import Project, db, oid

router = APIRouter(prefix="/api")

GUIDE = "historia/guia.md"
# (field, heading) in the order the file shows them.
FIELDS = [
    ("tom", "Tom"),
    ("narracao", "Narração"),
    ("estilo", "Estilo de escrita"),
    ("permitido", "Permitido"),
    ("proibido", "Proibido"),
    ("formula", "Fórmula de desenvolvimento"),
    ("capitulo", "Tamanho do capítulo"),
    ("notas", "Outras notas"),
]
HEADING = {h.lower(): k for k, h in FIELDS}
MAX_GUIDE = 6000
INTRO = "O jeito desta história. A Emma lê este guia em toda resposta."
REINS = ("autor", "parceria", "livre")

REIN_RULES = {
    "autor": (
        "RÉDEA: AUTOR GUIA. A história é do usuário e ele conduz; você é a parceira que escreve com ele.\n"
        "- Nunca decida sozinha um ponto importante da trama (morte, reviravolta, romance, revelação, final, personagem "
        "nova importante). Se a história pedir uma escolha assim, ofereça 2 ou 3 opções, uma linha cada, e deixe ele escolher.\n"
        "- Quando ele disser que vai guiar, siga o rumo dele: responda ao que ele trouxe (sem resumir tudo de volta) e, "
        "se já der, ofereça o próximo passo concreto, como registrar o que ele decidiu nas fichas ou combinar as batidas.\n"
        "- Escreva cena ou capítulo quando ele aceitar; antes, combine com ele as batidas (uma lista curta do que "
        "acontece) e, ao escrever, não vá além delas.\n"
        "- Siga o guia da história (tom, narração, estilo, limites) acima do seu gosto."),
    "parceria": (
        "RÉDEA: PARCERIA. Contribua com ideias próprias, sugira caminhos e proponha fazer com frequência; confirme com o "
        "usuário antes de qualquer mudança grande de rumo, e siga o guia da história."),
    "livre": (
        "RÉDEA: EMMA LIVRE. O usuário quer iniciativa: proponha reviravoltas, personagens e caminhos, e faça sem esperar "
        "as tarefas de organização (fichas, bíblia, linha do tempo, notas) e o que ele já deixou em aberto para você, "
        "dizendo o que fez e o que inventou. Os limites do guia da história continuam valendo."),
}


def is_story(mode_template: str) -> bool:
    return mode_template == "historia"


def rein_of(project: Project, mode_template: str) -> Optional[str]:
    """The project's rédea: the one chosen, else autor for a story; other projects have none by default."""
    if project.rein in REINS:
        return project.rein
    return "autor" if is_story(mode_template) else None


def read_guide(folder: str) -> str:
    try:
        return wr.read_file(folder, GUIDE)["content"]
    except HTTPException:
        return ""


def parse(text: str) -> dict[str, str]:
    """The guide's fields from its headings; text under unknown headings goes to "notas"."""
    out = {k: "" for k, _ in FIELDS}
    key, extra = None, []
    for line in text.splitlines():
        if line.startswith("## "):
            title = line[3:].strip()
            key = HEADING.get(title.lower())
            if key is None:
                extra.append(line)
            continue
        if key is None and not extra and (line.startswith("# ") or line.strip() == INTRO):
            continue  # the file's title and intro line
        if key:
            out[key] += line + "\n"
        elif line.strip():
            extra.append(line)
    out = {k: v.strip() for k, v in out.items()}
    if extra:
        out["notas"] = (out["notas"] + "\n\n" + "\n".join(extra)).strip()
    return out


def render(fields: dict[str, str]) -> str:
    parts = ["# Guia da história", "", INTRO, ""]
    for k, h in FIELDS:
        v = (fields.get(k) or "").strip()
        if v:
            parts += [f"## {h}", v, ""]
    return "\n".join(parts).rstrip() + "\n"


def prompt(project: Project, mode_template: str) -> str:
    """What a story project adds to Emma's system prompt: the guide and the rédea."""
    parts = []
    guide = read_guide(project.folder).strip()
    if guide:
        parts.append("GUIA DA HISTÓRIA (do autor, em `" + GUIDE + "`; siga-o):\n" + guide[:MAX_GUIDE])
    rein = rein_of(project, mode_template)
    if rein:
        parts.append(REIN_RULES[rein])
    return "\n\n".join(parts)


class GuideIn(BaseModel):
    fields: dict[str, str] = Field(default_factory=dict)


async def _project(pid: str) -> Project:
    p = Project.from_mongo(await db.projects.find_one({"_id": oid(pid)}))
    if not p:
        raise HTTPException(404, "Projeto não encontrado")
    return p


@router.get("/projects/{pid}/story-guide")
async def get_guide(pid: str):
    p = await _project(pid)
    text = read_guide(p.folder)
    return {"exists": bool(text), "path": GUIDE, "fields": parse(text)}


@router.put("/projects/{pid}/story-guide")
async def put_guide(pid: str, body: GuideIn):
    p = await _project(pid)
    fields = {k: str(body.fields.get(k) or "")[:2000] for k, _ in FIELDS}
    wr.write_file(p.folder, GUIDE, render(fields))
    return {"exists": True, "path": GUIDE, "fields": fields}


# ---------- files worth reading: a full start, and nothing left empty after he told it ----------
BIBLE = "historia/bible.md"
STARTERS = {
    BIBLE: """# Bíblia do mundo

> Status: tudo aqui está por definir. Só vira canon o que você disser ou aprovar.

## Premissa e gênero

*Sobre o que é a história, em poucas frases, e em que gênero ela se encaixa. Ainda por definir.*

## Conflito central

*O que está em jogo, quem quer o quê e o que impede. O que acontece se ninguém fizer nada. Ainda por definir.*

## Tom e voz narrativa

*Como a história soa: sóbria, sarcástica, intensa, leve. Quem narra (primeira ou terceira pessoa, quem é o narrador) e de que distância. Ainda por definir.*

## Época e lugar

*Quando e onde a história acontece. Nível de tecnologia, clima, cultura do cotidiano, o que as pessoas comem, vestem e temem. Ainda por definir.*

## Regras do mundo

*O que é possível e o que não é. Leis, magia ou ciência, o preço de cada poder, limites físicos e sociais que precisam ser respeitados ao longo da história. Ainda por definir.*

## Facções e instituições

*Grupos, governos, empresas, religiões, gangues ou qualquer organização com poder e interesses na história, e como uma se relaciona com a outra. Ainda por definir.*

## Lugares principais

*Os cenários que se repetem ou que pesam na trama, com descrição suficiente para reconhecer cada um. Os maiores ganham arquivo em `historia/lugares/`. Ainda por definir.*

## Personagens principais

*Quem carrega a história, em duas ou três frases cada: quem é, o que quer e o que esconde. A ficha completa fica em `historia/personagens/`. Ainda por definir.*

## Temas

*As perguntas que a história faz e as imagens que voltam. Ainda por definir.*

## Propostas (ainda não são canon)

*Ideias da Emma esperando a sua decisão. Nenhuma por enquanto.*
""",
    "historia/linha-do-tempo.md": """# Linha do tempo

> Status: nada marcado ainda. Cada capítulo escrito entra aqui.

## Antes da história

*O que já tinha acontecido quando a história começa e ainda pesa nos personagens: guerras, perdas, promessas, segredos. Ainda por definir.*

## Durante a história

*O que acontece, na ordem em que acontece: quando, onde, quem estava lá, o que mudou e quem ficou sabendo. Ainda por definir.*

## Pontas soltas

*O que foi plantado e ainda não foi respondido, com o capítulo onde apareceu. Ainda por definir.*
""",
}


def start(folder: str, mode_template: str) -> None:
    """The first files of a story project. What is already there, under any name, is never touched."""
    if not is_story(mode_template):
        return
    try:
        base = wr.safe_path(folder, "historia")
        if base.is_dir() and any(base.glob("*.md")):
            return
        for path, text in STARTERS.items():
            wr.write_file(folder, path, text)
    except (HTTPException, OSError):
        pass  # the project works without them; she creates what is missing


EMPTY = re.compile(r"\b(?:a|por|para) definir\b|\ba preencher\b|\btbd\b|\btodo\b", re.I)
KEEP_TALKING = re.compile(r"\b(?:s[óo] (?:conversa|pensando|uma ideia)|n[ãa]o (?:grava|salva|escreve|anota|registra|mexe)|ainda n[ãa]o|depois (?:a gente|eu|voc[êe]))\b", re.I)


def _count(text: str) -> int:
    return len(re.findall(r"\w+", text))


def sections(text: str) -> list[tuple[str, int, bool]]:
    """(title, words, empty) of each section that holds text; the proposals may be empty for good."""
    out = []
    for m in re.finditer(r"^#{2,6}\s+(.+)\n((?:(?!#{1,6}\s).*(?:\n|$))*)", text, re.M):
        title, body = m.group(1).strip(), m.group(2).strip()
        if title.lower().startswith("proposta") or (not body and re.match(r"\n*#{3,6}\s", text[m.end():])):
            continue
        n = _count(body)
        out.append((title, n, n < 4 or (n < 60 and bool(EMPTY.search(body)))))
    return out


def thin(text: str) -> list[str]:
    """The sections still to be written of a file that is mostly a form, or [] when it has body."""
    found = sections(text)
    empty = [t for t, _, e in found if e]
    if len(found) >= 3 and len(empty) * 5 >= len(found) * 2:
        return empty
    short = [t for t, n, e in found if e or n < 12]
    return short if len(found) >= 3 and len(short) * 4 >= len(found) * 3 else []


def gap(folder: str, mode_template: str, said: str, before: list[str], wrote: list[str]) -> str:
    """What she still owes the files after an answer, said to her once, or "".
    `said`: his message; `before`: his earlier ones in this conversation; `wrote`: files changed in this answer."""
    if KEEP_TALKING.search(said):
        return ""
    told = sum(n for t in [said, *before] if (n := _count(t)) >= 12)

    def text(path: str) -> str:
        try:
            return wr.read_file(folder, path)["content"]
        except HTTPException:
            return ""
    if told >= 25:
        bad = [(p, t) for p in wrote if p.lower().endswith(".md") and p != GUIDE and (t := thin(text(p)))]
        if bad:
            return ("[Conferência do app; não é mensagem do usuário] Estes arquivos ficaram ralos, e ele já contou mais do que está neles:\n"
                    + "\n".join(f"- {p}: {', '.join(t[:10])}" for p, t in bad[:5])
                    + "\nDesenvolva agora, com as ferramentas, tudo o que a conversa já permite: parágrafos concretos em cada seção, com o que ele disse e o que "
                    "isso implica. O que você inventar para fechar um buraco vai em \"Propostas (ainda não são canon)\", nunca como decidido. Deixe sem "
                    "preencher só o que ele não deu nenhuma pista. Depois acrescente uma frase curta sobre o que ficou mais completo, sem repetir o que já disse.")
    if is_story(mode_template) and not wrote and _count(said) >= 25 and not said.rstrip().endswith("?"):
        bible = text(BIBLE)
        if not bible or thin(bible):
            return ("[Conferência do app; não é mensagem do usuário] Ele acabou de contar coisas da história, e nada disso foi para os arquivos: "
                    f"{BIBLE} ainda está {'por preencher' if bible else 'por criar'}. Se o que ele disse é da história, registre agora com as ferramentas: o que ele "
                    "contou, desenvolvido em parágrafos, na bíblia e nas fichas de quem ele citou. O que for ideia sua vai em \"Propostas (ainda não são canon)\". "
                    "Depois acrescente uma frase dizendo o que registrou, sem repetir o que já disse. Se não era sobre a história, responda só: OK.")
    return ""
