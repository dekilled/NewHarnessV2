"""Story projects: the author's guide and the "rédea" (who leads the story).

The guide lives in the project as `historia/guia.md` (the files are the story's memory), with fixed
headings so the settings window can read it back into fields; anything else written there (by the
author, or by Emma when asked) is kept and read too. Emma gets the whole file on every turn.

The rédea is per project: "autor" (the author leads: Emma never decides big plot points, asks at
most one question, and when told "eu guio" she listens), "parceria" (she suggests freely but
confirms big turns) or "livre" (she takes creative initiative). A História project defaults to autor.
"""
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
