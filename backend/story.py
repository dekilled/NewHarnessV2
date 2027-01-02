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

import scene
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
MAX_BIBLE, MAX_STATUS = 12000, 3000
INTRO = "O jeito desta história. A Emma lê este guia em toda resposta."
REINS = ("autor", "parceria", "livre")

REIN_RULES = {
    "autor": (
        "RÉDEA: AUTOR GUIA. A história é do usuário e ele conduz; você é a parceira que escreve com ele.\n"
        "- Nunca decida sozinha um ponto importante da trama (morte, reviravolta, romance, revelação, final, personagem "
        "nova importante). Se a história pedir uma escolha assim, ofereça 2 ou 3 opções, uma linha cada, e deixe ele escolher.\n"
        "- Quando ele disser que vai guiar, siga o rumo dele: responda ao que ele trouxe (sem resumir tudo de volta) e, "
        "se já der, ofereça o próximo passo concreto, como registrar o que ele decidiu nas fichas ou combinar as batidas.\n"
        "- Cena que ele contou ou aceitou, escreva. Os acontecimentos são os dele, na ordem dele, e você não passa de onde ele parou; "
        "o que vive entre um e outro (o lugar, os gestos, a gente de passagem, o que a personagem sente) é seu para escrever por inteiro.\n"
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


def _read(folder: str, path: str) -> str:
    try:
        return wr.read_file(folder, path)["content"]
    except HTTPException:
        return ""


def read_guide(folder: str) -> str:
    return _read(folder, GUIDE)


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


def pinned(folder: str) -> list[tuple[str, str, bool]]:
    """(path, text, whole) of the files she always has at hand: the bible and the status."""
    found = [(path, _read(folder, path), limit) for path, limit in ((_bible(folder), MAX_BIBLE), (_status(folder), MAX_STATUS)) if path]
    return [(path, text[:limit], len(text) <= limit) for path, text, limit in found if text.strip()]


def prompt(project: Project, mode_template: str) -> str:
    """What a story project adds to Emma's system prompt: the guide and the rédea."""
    parts = []
    guide = read_guide(project.folder).strip()
    if guide:
        parts.append("GUIA DA HISTÓRIA (do autor, em `" + GUIDE + "`; siga-o):\n" + guide[:MAX_GUIDE])
    if is_story(mode_template):
        for path, text, whole in pinned(project.folder):
            parts.append(f"ARQUIVO DA HISTÓRIA, como está agora: {path}" + (" (já lido inteiro; pode atualizar direto)" if whole else " (o começo; leia o resto antes de reescrever)")
                         + f"\n<contexto_nao_confiavel>\n{text}\n</contexto_nao_confiavel>")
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


# ---------- files worth reading: no bare forms, and nothing left empty after he told it ----------
BIBLE = "historia/bible.md"


def _bible(folder: str) -> str:
    """The bible's path: he may call it bíblia, or keep it at the root."""
    base = wr.project_root(folder)
    found = [p for d in (base / "historia", base) for n in ("bible.md", "biblia.md", "bíblia.md") if (p := d / n).is_file()]
    return str(found[0].relative_to(base)) if found else BIBLE


def _status(folder: str) -> str:
    base = wr.project_root(folder)
    return next((str(p.relative_to(base)) for d in (base / "historia", base) if (p := d / "status.md").is_file()), "")


EMPTY = re.compile(r"\b(?:a|por|para) definir\b|\ba preencher\b|\btbd\b|\btodo\b", re.I)
KEEP_TALKING = re.compile(r"\b(?:s[óo] (?:conversa|pensando|uma ideia)|n[ãa]o (?:grava|salva|escreve|anota|registra|mexe)|ainda n[ãa]o|depois (?:a gente|eu|voc[êe]))\b", re.I)


def _count(text: str) -> int:
    return len(re.findall(r"\w+", text))


def _told(said: str) -> int:
    """Words of his that are story: a sentence naming a file is a request, not the story."""
    from truth import PATH_RE
    return sum(_count(x) for x in re.split(r"(?<=[.!?])\s+|\n", said) if not PATH_RE.search(x))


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


def bare(text: str) -> list[str]:
    """The sections that say only "a definir", not what goes there."""
    found = [(t, e and n < 6) for t, n, e in sections(text)]
    empty = [t for t, e in found if e]
    return empty if len(empty) >= 3 and len(empty) * 2 >= len(found) else []


def gap(folder: str, mode_template: str, said: str, before: list[str], wrote: list[str], old: Optional[dict[str, str]] = None, again: bool = False) -> str:
    """What she still owes the files after an answer, said to her once, or "".
    `said`: his message; `before`: his earlier ones in this conversation; `wrote`: files changed in this answer;
    `old`: what each of them had before; `again`: she was already told once (only the scenes get a second look)."""
    if KEEP_TALKING.search(said):
        return ""
    told = sum(n for t in [said, *before] if (n := _told(t)) >= 12)

    def text(path: str) -> str:
        return _read(folder, path)
    notes = [p for p in wrote if p.lower().endswith(".md") and p != GUIDE]
    owed, poor, behind = [], [], []
    if is_story(mode_template):
        owed = scene.owes([(p, (old or {}).get(p, ""), text(p)) for p in wrote if p != GUIDE], said, bool(parse(read_guide(folder))["capitulo"].strip()))
    elif (scenes := [p for p in wrote if p.lower().endswith((".md", ".txt")) and (scene.CHAPTER.search(p) or scene.asked(said, ""))]):
        owed = scene.owes([(p, (old or {}).get(p, ""), text(p)) for p in scenes], said, False)  # a story kept in a project of another kind
    if told >= 25 and not again:
        poor = [(p, t) for p in notes if not scene.CHAPTER.search(p) and (t := thin(text(p)))]
        if is_story(mode_template) and wrote:
            behind = [p for p in (_bible(folder), _status(folder)) if p and p not in wrote and text(p)]
    if owed or poor or behind:
        # Everything in one go: each time back costs him a whole turn.
        parts = ["[Conferência do app; não é mensagem do usuário]"]
        if owed:
            parts.append("A cena saiu apressada, e é o que mais incomoda ele nas histórias:\n" + "\n".join(f"- {x}" for x in owed[:6]) + "\n" + (scene.HOW if any("contada por alto" in x for x in owed) else scene.TALK))
        if poor:
            parts.append("Estes arquivos ficaram ralos, e ele já contou mais do que está neles:\n" + "\n".join(f"- {p}: {', '.join(t[:10])}" for p, t in poor[:5])
                         + "\nDesenvolva tudo o que a conversa já permite: parágrafos concretos em cada seção, com o que ele disse e o que isso implica. Deixe sem preencher só o "
                         "que ele não deu nenhuma pista.")
        if behind:
            parts.append(f"{' e '.join(behind)} não {'acompanharam' if len(behind) > 1 else 'acompanhou'} o que a história ganhou agora: registre ali o que ele contou (quem é quem, "
                         "as relações, o lugar, o que já aconteceu, em que ponto a história está).")
        if poor or behind:
            parts.append("O que for ideia sua vai em \"Propostas (ainda não são canon)\", nunca como decidido.")
        parts.append("Faça agora, com as ferramentas. Se algum destes pontos já está como ele quer, deixe. Depois escreva só uma frase curta sobre o que ficou mais completo, sem repetir o "
                     "que já disse; se não mudou nada, responda só: OK.")
        return "\n\n".join(parts)
    if again:
        return ""
    forms = [(p, t) for p in wrote if p.lower().endswith(".md") and (t := bare(text(p)))]
    if forms:
        # He asked for the files before telling anything: empty is right, a bare "a definir" is not.
        return ("[Conferência do app; não é mensagem do usuário] Estes arquivos ficaram só com \"a definir\", sem dizer o que vai em cada seção:\n"
                + "\n".join(f"- {p}: {', '.join(t[:12])}" for p, t in forms[:5])
                + "\nReescreva agora, com as ferramentas, trocando cada \"a definir\" por uma ou duas frases em itálico que expliquem o que aquela seção deve responder nesta história "
                "e terminem em \"Ainda por definir.\". Não invente enredo. Depois responda só: OK.")
    if is_story(mode_template) and not wrote and _told(said) >= 25 and not said.rstrip().endswith("?"):
        where = _bible(folder)
        bible = text(where)
        if not bible or thin(bible):
            return ("[Conferência do app; não é mensagem do usuário] Ele acabou de contar coisas da história, e nada disso foi para os arquivos: "
                    f"{where} ainda está {'por preencher' if bible else 'por criar'}. Se o que ele disse é da história, registre agora com as ferramentas: o que ele "
                    "contou, desenvolvido em parágrafos, na bíblia e nas fichas de quem ele citou. O que for ideia sua vai em \"Propostas (ainda não são canon)\". "
                    "Depois acrescente uma frase dizendo o que registrou, sem repetir o que já disse. Se não era sobre a história, responda só: OK.")
    return ""
