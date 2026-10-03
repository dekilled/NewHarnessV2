"""Search across conversations: message text and session titles, ignoring case and accents."""
import asyncio
import json
import re
import unicodedata
from typing import Optional

from fastapi import APIRouter, HTTPException, Query

from core import db

router = APIRouter(prefix="/api")

LIMIT = 50
SNIPPET = 160  # characters of context shown around the first hit


def _fold_char(c: str) -> str:
    return "".join(x for x in unicodedata.normalize("NFKD", c) if not unicodedata.combining(x)).casefold()


_MARKS = re.compile(r"[\u0300-\u036f]")


def quick_fold(text: str) -> str:
    """Accent- and case-free text, for matching only."""
    return _MARKS.sub("", unicodedata.normalize("NFKD", text)).casefold()


def fold(text: str) -> tuple[str, list[int]]:
    """Accent- and case-free text, plus the original index of every folded character (for snippets)."""
    out, index = [], []
    for i, c in enumerate(text):
        f = _fold_char(c)
        out.append(f)
        index.extend([i] * len(f))
    return "".join(out), index


def _snippet(text: str, terms: list[str]) -> tuple[str, list[list[int]]]:
    """A window of the text around the first hit, with [start, end) of every hit inside it."""
    # Light markdown cleanup (bold markers, code ticks, heading hashes) so snippets read as text.
    plain = re.sub(r"(?m)^\s{0,3}#{1,6}\s+", "", re.sub(r"\*\*|`+", "", text))
    flat = re.sub(r"\s+", " ", plain).strip()
    folded, index = fold(flat)
    first = min((p for p in (folded.find(t) for t in terms) if p >= 0), default=0)
    center = index[first] if index else 0
    start = max(0, center - SNIPPET // 3)
    end = min(len(flat), start + SNIPPET)
    start = max(0, end - SNIPPET)
    if start > 0 and " " in flat[start:start + 20]:
        start = flat.index(" ", start) + 1
    window = flat[start:end]
    prefix = "…" if start > 0 else ""
    suffix = "…" if end < len(flat) else ""
    wf, wi = fold(window)
    marks = []
    for t in terms:
        for m in re.finditer(re.escape(t), wf):
            s, e = wi[m.start()], wi[m.end() - 1] + 1
            marks.append([s + len(prefix), e + len(prefix)])
    marks.sort()
    merged: list[list[int]] = []
    for s, e in marks:
        if merged and s <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], e)
        else:
            merged.append([s, e])
    return prefix + window + suffix, merged


def _run(q: str, project_id: Optional[str]) -> list[dict]:
    terms = quick_fold(q).split()
    if not terms:
        return []
    store = db.sync
    projects = {}
    for key, raw in store.dump_rows("projects"):
        projects[key] = json.loads(raw).get("name", "")
    sessions = {}
    for key, raw in store.dump_rows("sessions"):
        s = json.loads(raw)
        pid = s.get("project_id")
        if project_id is not None and (pid or "none") != project_id:
            continue
        sessions[key] = {"title": s.get("title", ""), "project_id": pid, "project_name": projects.get(pid or "", ""), "updated_at": s.get("updated_at", "")}

    hits: list[dict] = []
    for sid, s in sessions.items():
        if all(t in quick_fold(s["title"]) for t in terms):
            text, marks = _snippet(s["title"], terms)
            hits.append({"kind": "session", "session_id": sid, "session_title": s["title"], "project_id": s["project_id"],
                         "project_name": s["project_name"], "message_id": None, "role": None, "snippet": text, "marks": marks,
                         "created_at": s["updated_at"]})

    rows = store._query(
        "SELECT id, json_extract(doc, '$.session_id'), json_extract(doc, '$.role'), json_extract(doc, '$.content'),"
        " json_extract(doc, '$.created_at') FROM \"c_messages\"")
    for mid, sid, role, content, created in rows:
        if sid not in sessions or role not in ("user", "assistant") or not content:
            continue
        folded = quick_fold(content)
        if not all(t in folded for t in terms):
            continue
        s = sessions[sid]
        text, marks = _snippet(content, terms)
        hits.append({"kind": "message", "session_id": sid, "session_title": s["title"], "project_id": s["project_id"],
                     "project_name": s["project_name"], "message_id": mid, "role": role, "snippet": text, "marks": marks,
                     "created_at": created or ""})

    hits.sort(key=lambda h: h["created_at"], reverse=True)
    return hits[:LIMIT]


@router.get("/search")
async def search(q: str = Query("", max_length=200), project_id: Optional[str] = None):
    """Newest first. `project_id` narrows to one project ("none" = chats outside projects)."""
    if len(q.strip()) < 2:
        raise HTTPException(422, "Digite pelo menos 2 caracteres")
    return await asyncio.to_thread(_run, q, project_id)
