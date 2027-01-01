"""What she makes that he can open and keep: a screen, an app page, a document. No extra tool inside a project:
a page she wrote there is one. In the Chat, where there is no folder, show_screen (desk.py) keeps it with the answer.

A page opens in an isolated frame (no access to the LUMNA), and leaves as ONE file: the styles, scripts and
pictures it uses go inside, so it also works when he sends it to somebody."""
import base64
import html
import mimetypes
import posixpath
import re
import unicodedata
import uuid
from pathlib import Path
from typing import Optional

import workspace_runtime as wr
from core import db, now_iso

PAGE = re.compile(r"\.html?$", re.I)
DOC = re.compile(r"\.(?:md|markdown)$", re.I)
SVG = re.compile(r"\.svg$", re.I)
MAX_PAGE = 3_000_000
MAX_INSIDE = 12_000_000  # styles, scripts and pictures put inside one file
# Needs something running to work (a template, a dev server's entry): it doesn't open by itself.
NEEDS_SERVER = re.compile(r"\{%|%PUBLIC_URL%|<script[^>]+src=[\"'](?:/src/|\./src/|src/)?[^\"']+\.(?:tsx?|jsx)[\"']", re.I)
TITLE = re.compile(r"<title[^>]*>(.*?)</title>", re.I | re.S)
ABOUT = re.compile(r"<meta[^>]+name=[\"']description[\"'][^>]+content=[\"']([^\"']{1,200})", re.I)
# In the isolated frame the browser refuses localStorage, and a page that uses it would stop right there.
MEMORY = ("<script>try{localStorage.length}catch(e){for(const k of['localStorage','sessionStorage']){const m=new Map;"
          "Object.defineProperty(window,k,{value:{getItem:x=>m.has(x=String(x))?m.get(x):null,setItem(x,v){m.set(String(x),String(v))},"
          "removeItem(x){m.delete(String(x))},clear(){m.clear()},key:i=>[...m.keys()][i]??null,get length(){return m.size}}})}}</script>")


def slug(name: str) -> str:
    s = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:60] or "tela"


def _text(rx: re.Pattern, page: str) -> str:
    m = rx.search(page)
    return " ".join(html.unescape(re.sub(r"<[^>]+>", "", m.group(1))).split())[:120] if m else ""


def with_memory(page: str) -> str:
    """Before anything the page runs, and never before its doctype (the look would change)."""
    m = re.search(r"<head[^>]*>|<html[^>]*>|<!doctype[^>]*>", page, re.I)
    i = m.end() if m else 0
    return page[:i] + MEMORY + page[i:]


def _read(folder: str, path: str) -> Optional[str]:
    try:
        f = wr.safe_path(folder, path)
        return f.read_text(encoding="utf-8", errors="replace") if f.is_file() and f.stat().st_size <= MAX_PAGE else None
    except Exception:  # outside the folder, unreadable: not something to show
        return None


def of_file(folder: str, path: str) -> Optional[dict]:
    """{path, title, about, kind} of a file that opens by itself, or None."""
    name = posixpath.basename(path)
    if SVG.search(path):
        return {"path": path, "title": name, "about": "Desenho em SVG", "kind": "image"} if _read(folder, path) is not None else None
    if DOC.search(path):
        text = _read(folder, path)
        if text is None:
            return None
        head = re.search(r"^#\s+(.+)$", text, re.M)
        return {"path": path, "title": (head.group(1).strip() if head else DOC.sub("", name))[:80], "about": "Documento", "kind": "doc", "text": re.sub(r"^---\n.*?\n---\n", "", text, flags=re.S).strip()[:420]}
    if not PAGE.search(path) or not (page := _read(folder, path)) or NEEDS_SERVER.search(page) or not re.search(r"<(?:!doctype|html|body|div|main|canvas|svg)\b", page, re.I):
        return None
    return {"path": path, "title": _text(TITLE, page) or PAGE.sub("", name), "about": _text(ABOUT, page), "kind": "page"}


def of_answer(done: list[dict], folders: dict[str, str], limit: int = 3) -> list[dict]:
    """The screens of one answer, from the files she really wrote: with an index.html, it stands for its folder's pages."""
    last: dict[tuple, dict] = {}
    for d in done:
        last.pop((d["project_id"], d["path"]), None)
        if d["type"] in ("edit", "move"):
            last[(d["project_id"], d["path"])] = d
    out, home = [], set()
    for pid, path in sorted(last, key=lambda k: posixpath.basename(k[1]).lower() != "index.html"):
        where = (pid, posixpath.dirname(path))
        if not (PAGE.search(path) or SVG.search(path)) or (where in home and PAGE.search(path)) or pid not in folders:
            continue
        if (a := of_file(folders[pid], path)):
            out.append({"project_id": pid, **a})
            if posixpath.basename(path).lower() == "index.html":
                home.add(where)
    return own(out)[:limit]


def own(found: list[dict]) -> list[dict]:
    """Without the drawings a page of the same project uses: they are part of it."""
    pages = {a["project_id"] for a in found if a["kind"] == "page" and a.get("path")}
    return [a for a in found if not (a["kind"] == "image" and a.get("path") and a["project_id"] in pages)]


async def keep_screen(title: str, about: str, page: str) -> dict:
    """A screen sent in the Chat: kept with the attachments, opened and downloaded from the conversation."""
    from media import ATTACH_DIR
    ATTACH_DIR.mkdir(parents=True, exist_ok=True)
    aid, data = uuid.uuid4().hex, page.encode("utf-8")
    (ATTACH_DIR / aid).write_bytes(data)
    (ATTACH_DIR / f"{aid}.txt").write_text(page, encoding="utf-8")
    await db.attachments.insert_one({"_id": aid, "mime": "text/html", "type": "text", "name": f"{slug(title)}.html", "size": len(data), "kind": "screen", "chars": len(page), "created_at": now_iso()})
    return {"attachment_id": aid, "title": title, "about": about, "kind": "page"}


# ---------- one file to keep or send ----------
LINK = re.compile(r"<link\b[^>]*>", re.I)
SCRIPT = re.compile(r"<script\b([^>]*)\bsrc=[\"']([^\"']+)[\"']([^>]*)>\s*</script>", re.I)
SRC = re.compile(r"(<(?:img|source|audio|video|image)\b[^>]*?\b(?:src|href|poster)=[\"'])([^\"']+)([\"'])", re.I)
URL = re.compile(r"url\(\s*[\"']?([^\"')]+)[\"']?\s*\)", re.I)
LOOSE = re.compile(r"\bfetch\(\s*[`\"'](?!https?:|data:)|<script[^>]+type=[\"']module[\"'][^>]+src=[\"'](?!https?:)|\bimport\s*\(?\s*[^;\"']*[\"']\.{1,2}/", re.I)


def alone(folder: str, path: str) -> Optional[str]:
    """The page with everything it uses inside, or None when one file can't hold it (the folder goes, zipped)."""
    page = _read(folder, path)
    if page is None:
        return None
    base, room, missing = posixpath.dirname(path), [MAX_INSIDE], []

    def find(ref: str, at: str) -> Optional[Path]:
        ref = ref.split("?")[0].split("#")[0]
        if not ref or re.match(r"(?:[a-z][a-z0-9+.-]*:|//)", ref, re.I):
            return None  # from the internet, or already inside
        rel = posixpath.normpath(ref.lstrip("/") if ref.startswith("/") else posixpath.join(at, ref))
        try:
            f = wr.safe_path(folder, rel)
        except Exception:
            return None
        if not f.is_file():
            return None
        room[0] -= f.stat().st_size
        return f if room[0] > 0 else missing.append(rel)

    def data(ref: str, at: str) -> Optional[str]:
        f = find(ref, at)
        return f"data:{mimetypes.guess_type(f.name)[0] or 'application/octet-stream'};base64,{base64.b64encode(f.read_bytes()).decode()}" if f else None

    def style(m: re.Match) -> str:
        tag = m.group(0)
        href = re.search(r"href=[\"']([^\"']+)", tag, re.I)
        if not href:
            return tag
        if not re.search(r"rel=[\"']?[^\"'>]*stylesheet", tag, re.I):
            d = data(href.group(1), base) if re.search(r"rel=[\"']?[^\"'>]*icon", tag, re.I) else None
            return tag.replace(href.group(1), d) if d else tag
        f = find(href.group(1), base)
        if not f:
            return tag
        at = posixpath.dirname(posixpath.normpath(posixpath.join(base, href.group(1).split("?")[0])))
        css = URL.sub(lambda u: f'url("{d}")' if (d := data(u.group(1), at)) else u.group(0), f.read_text(encoding="utf-8", errors="replace"))
        return "<style>" + css.replace("</style", "<\\/style") + "</style>"

    def script(m: re.Match) -> str:
        f = find(m.group(2), base)
        if not f:
            return m.group(0)
        js = f.read_text(encoding="utf-8", errors="replace")
        if LOOSE.search(js):
            missing.append(m.group(2))
        # (an outside script with defer runs after the page; inside the page, the order does it: see below)
        late = re.search(r"\b(?:defer|async)\b", m.group(1) + m.group(3), re.I)
        code = "<script>" + js.replace("</script", "<\\/script") + "</script>"
        if late:
            tail.append(code)
            return ""
        return code
    tail: list[str] = []
    if LOOSE.search(page):
        return None
    page = LINK.sub(style, page)
    page = SCRIPT.sub(script, page)
    page = SRC.sub(lambda m: m.group(1) + (data(m.group(2), base) or m.group(2)) + m.group(3), page)
    if missing:
        return None
    if tail:
        i = page.lower().rfind("</body>")
        page = page[:i] + "".join(tail) + page[i:] if i >= 0 else page + "".join(tail)
    return page
