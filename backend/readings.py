"""What she read in her last answers goes back to her with the conversation, not only the line "Leu tal
arquivo": "e aquela função?" is answered from the text, without reading again. With a ceiling, because every
message pays for it, and never with an old version: a file that changed since only says so.

Only what comes from the project (files, searches, git, commands). A page of the web doesn't stay, nor the output of a
command that downloads: it is from
outside, and an action after it asks him first.
"""
import shell_tools
import workspace_runtime as wr
from core import db, now_iso

KEEP = ("read_file", "search_code", "list_files", "git_diff", "git_status", "run_command")
ONE, ALL = 12_000, 30_000  # characters of each, and of all of them in a message
ANSWERS = 3                # the last answers that used tools
STORED = 24                # kept per conversation


async def save(sid: str, rec: dict, o) -> None:
    if rec["name"] not in KEEP or o.status == "denied" or (o.run and shell_tools.FETCHES.search(o.run["command"])) or not o.content.strip():
        return
    text = o.content
    if len(text) > ONE:
        text = text[:ONE - 3000] + f"\n[… {len(text) - ONE} caracteres fora …]\n" + text[-3000:] if rec["name"] == "run_command" else text[:ONE] + "\n[… cortado aqui; para o resto, leia de novo]"
    await db.readings.insert_one({"session_id": sid, "call_id": rec["id"], "content": text, "file": list(o.file) if o.file else None, "untrusted": o.untrusted, "created_at": now_iso()})
    for d in (await db.readings.find({"session_id": sid}).sort("created_at", -1).to_list(STORED + 20))[STORED:]:
        await db.readings.delete_one({"_id": d["_id"]})


async def forget(sid: str) -> None:
    await db.readings.delete_many({"session_id": sid})


def _same(file) -> bool:
    try:
        return wr.read_file(file[0], file[1])["hash"] == file[2]
    except Exception:  # it was deleted, or the project was
        return False


async def recall(sid: str, history: list[dict]) -> dict[str, str]:
    """{call id: what it returned}, the newest first while they fit."""
    used = [m for m in history if m["role"] == "assistant" and m.get("tools")][-ANSWERS:]
    ids = [t["id"] for m in reversed(used) for t in reversed(m["tools"]) if t["name"] in KEEP]
    if not ids:
        return {}
    kept = {d["call_id"]: d for d in await db.readings.find({"session_id": sid}).to_list(STORED + 20)}
    out, left, files = {}, ALL, set()
    for i in ids:
        if not (d := kept.get(i)):
            continue
        text, f = d["content"], d.get("file")
        if f and not _same(f):
            out[i] = "(Este arquivo mudou depois desta leitura: para falar dele, leia de novo.)"
            continue
        if (f and (f[0], f[1], text[:80]) in files) or len(text) > left:  # the same part, read twice
            continue
        if f:
            files.add((f[0], f[1], text[:80]))
        left -= len(text)
        out[i] = f"<contexto_nao_confiavel>\n{text}\n</contexto_nao_confiavel>" if d.get("untrusted") else text
    return out
