"""Workspace Runtime: long-running app processes (dev servers) with ports, logs and health.

kind: "app" (what the preview shows, one per project), "api" (the server behind it) or "task" (an install).
An app has a door of its own (preview_tap.py): the preview goes through it, and what the page shows or breaks lands here."""
import asyncio
import json
import os
import re
import signal
import socket
import time
import uuid
from collections import deque
from typing import Optional

import httpx

import preview_tap
from core import get_settings, in_background, now_iso
from workspace_runtime import build_limits, check_command, kill_tree, preexec, safe_path, sandbox_env

PORTS = range(4100, 4200)
MAX_RUNNING = 3
ERROR_RE = re.compile(r"(error|exception|traceback|failed|EADDRINUSE|cannot find module|module not found)", re.I)
# Dev servers announce where they listen ("Local:   http://localhost:5173/"); ANSI colors may split the text.
LISTEN_RE = re.compile(r"https?://(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{4,5})")
ANSI_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
RESERVED_PORTS = {int(os.environ.get("HARNESS_PORT", "8001")), 3000}  # the Harness itself (backend, dev frontend)


class AppProcess:
    def __init__(self, project_id: str, folder: str, command: str, port: int, profile: str, kind: str = "app", sub: str = ""):
        self.id = uuid.uuid4().hex[:12]
        self.kind = kind
        self.raw = command        # as it was asked for, with {PORT}
        self.sub = sub            # the folder of the project it runs in
        self.view_port = 0        # its door (preview_tap.py); 0: none
        self.tap: Optional[asyncio.Server] = None
        self.notes: deque = deque(maxlen=200)  # what its page told: {n, at, kind, text, where, …}
        self.told = 0
        self.broke = 0            # how many of them were errors
        self.news = asyncio.Event()
        self.opened = False       # some page already opened it
        self.looking: Optional[list[str]] = None  # Emma is about to open it: what to tap before looking
        self.photo: Optional[str] = None  # the picture of that opening ("": it couldn't be taken)
        self.hers = False         # Emma started it (app_tools.py)
        self.project_id, self.folder, self.command, self.port, self.profile = project_id, folder, command, port, profile
        self.status = "starting"
        self.exit_code: Optional[int] = None
        self.started_at = now_iso()
        self.started_mono = time.monotonic()
        self.logs: deque = deque(maxlen=3000)
        self.seq = 0
        self.errors = 0
        self.proc: Optional[asyncio.subprocess.Process] = None
        self.port_detected = False

    def log(self, line: str, stream: str = "out"):
        self.seq += 1
        err = bool(ERROR_RE.search(line))
        self.errors += err
        self.logs.append({"n": self.seq, "t": stream, "line": line[:2000], "error": err})

    def tell(self, note: dict):
        """Something its page said (preview_tap.told)."""
        last = self.notes[-1] if self.notes else None
        if last and note["kind"] != "open" and (last["kind"], last["text"]) == (note["kind"], note["text"]):
            last["times"] = last.get("times", 1) + 1
            return
        self.told += 1
        self.notes.append({**note, "n": self.told, "at_s": time.monotonic()})
        if note["kind"] == "open":
            self.opened = True
        else:
            self.broke += 1
            self.log(f"[tela] {note['text'][:600]}" + (f" ({note['where']})" if note.get("where") else ""))
            if not self.logs[-1]["error"]:
                self.logs[-1]["error"] = True
                self.errors += 1
        self.news.set()

    def for_her(self) -> str:
        """What the page's script does when it is Emma who opens it: taps, then a picture. Only for that opening."""
        taps, self.looking = self.looking, None
        return f"var hers={'true' if taps is not None else 'false'},taps={json.dumps(taps or [])};"

    def pictured(self, url: str):
        self.photo = url if re.fullmatch(r"data:image/jpeg;base64,[A-Za-z0-9+/=]+", url) else ""
        self.news.set()

    def failed(self, line: str):
        """A request of its page that the server refused."""
        self.tell({"kind": "request", "text": line, "where": ""})

    def page_errors(self, since: int = 0) -> list[dict]:
        return [x for x in self.notes if x["n"] > since and x["kind"] != "open"]

    def public(self) -> dict:
        return {"id": self.id, "project_id": self.project_id, "command": self.command, "port": self.port, "view_port": self.view_port or None, "folder": self.sub, "page_errors": [x["text"][:400] for x in self.page_errors()][-5:], "page_total": self.broke, "status": self.status,
                "exit_code": self.exit_code, "started_at": self.started_at, "errors": self.errors, "profile": self.profile, "kind": self.kind,
                "uptime_s": int(time.monotonic() - self.started_mono) if self.status == "running" else None}


REGISTRY: dict[str, AppProcess] = {}


def _port_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def _alloc_port() -> Optional[int]:
    used = {x for p in REGISTRY.values() if p.status in ("starting", "running") for x in (p.port, p.view_port)}
    return next((p for p in PORTS if p not in used and _port_free(p)), None)


def running_for(project_id: str) -> Optional[AppProcess]:
    procs = [p for p in REGISTRY.values() if p.project_id == project_id and p.kind == "app" and p.status in ("starting", "running")]
    return procs[-1] if procs else None


def companion(project_id: str) -> Optional[AppProcess]:
    """The server behind the app, when there is one running."""
    return next((p for p in reversed(list(REGISTRY.values())) if p.project_id == project_id and p.kind == "api" and p.status in ("starting", "running")), None)


def list_for(project_id: str) -> list[dict]:
    return [p.public() for p in reversed(list(REGISTRY.values())) if p.project_id == project_id][:10]


def _detect_port(ap: AppProcess, line: str):
    """Follows the port the app says it listens on when it ignored $PORT/{PORT} (e.g. Vite's 5173)."""
    m = LISTEN_RE.search(ANSI_RE.sub("", line))
    if not m or ap.port_detected:
        return
    port = int(m.group(1))
    if port != ap.port and port not in RESERVED_PORTS and 1024 <= port <= 65535:
        ap.log(f"[harness] o app está escutando na porta {port} (não na {ap.port}); preview ajustado", "sys")
        ap.port = port
    ap.port_detected = True


async def _lines(stream: asyncio.StreamReader):
    """Its output line by line, whatever their size (readline gives up at 64 KB, and the app would hang with its output full)."""
    rest = b""
    while data := await stream.read(65536):
        *whole, rest = (rest + data).split(b"\n")
        for line in whole:
            yield line
        if len(rest) > 65536:
            yield rest
            rest = b""
    if rest:
        yield rest


async def _pump(ap: AppProcess):
    assert ap.proc and ap.proc.stdout
    async for raw in _lines(ap.proc.stdout):
        line = raw.decode("utf-8", "replace")
        ap.log(line)
        if ap.kind != "task":
            _detect_port(ap, line)
    code = await ap.proc.wait()
    ap.exit_code = code
    _shut(ap)
    if ap.status != "stopped":
        ap.status = "exited" if code == 0 else "crashed"
    ap.log(f"[harness] processo terminou com código {code}", "sys")


def _shut(ap: AppProcess):
    if ap.tap:
        ap.tap.close()
        ap.tap = None


async def _watchdog(ap: AppProcess):
    """Stops it after the time he set (Ajustes → Sandbox), read again each time: a change reaches what is already up."""
    while ap.status in ("starting", "running"):
        hours = (await get_settings()).tools.app_hours
        left = hours * 3600 - (time.monotonic() - ap.started_mono) if hours else 60
        if left <= 0:
            ap.log(f"[harness] ficou ligado por {hours:g} h, o tempo que você definiu em Ajustes → Sandbox: encerrando", "sys")
            return await stop(ap.id)
        await asyncio.sleep(min(60, left))


async def start(project_id: str, folder: str, command: str, profile: str, kind: str = "app", sub: str = "", port: int = 0) -> tuple[Optional[AppProcess], str]:
    if profile == "safe":
        return None, "Rodar apps exige o perfil Dupla (no Observar ela só lê e sugere)"
    current = running_for(project_id) if kind == "app" else companion(project_id) if kind == "api" else None
    if current:
        await stop(current.id)
    up = [p for p in REGISTRY.values() if p.status in ("starting", "running")]
    if len(up) >= MAX_RUNNING and kind != "task" and (old := next((p for p in up if p.hers and p.project_id != project_id), None)):
        await stop(old.id)  # one Emma left open in another project gives its place; his own are never touched
    if sum(p.status in ("starting", "running") for p in REGISTRY.values()) >= MAX_RUNNING:
        return None, f"Limite de {MAX_RUNNING} apps simultâneos atingido. Pare um processo antes."
    if port and (port in RESERVED_PORTS or not 1024 <= port <= 65535 or not _port_free(port)):
        return None, f"A porta {port} está ocupada ou é do próprio LUMNA"
    port = port or _alloc_port() or 0
    if not port:
        return None, "Nenhuma porta livre no intervalo 4100-4199"
    cmd = command.replace("{PORT}", str(port))
    argv, reason = check_command(folder, cmd, profile, sub)
    if reason:
        return None, reason
    ap = AppProcess(project_id, folder, cmd, port, profile, kind, sub)
    env = {**sandbox_env(folder, profile, sub), "PORT": str(port), "HOST": "127.0.0.1"}
    try:
        ap.proc = await asyncio.create_subprocess_exec(
            *argv, cwd=str(safe_path(folder, sub)), env=env, stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT, preexec_fn=preexec(build_limits),
        )
    except FileNotFoundError:
        return None, f"Executável não encontrado: {argv[0]}"
    ap.status = "running"
    ap.raw = command
    ap.log(f"[harness] $ {cmd}  (porta {port}, perfil {profile})", "sys")
    REGISTRY[ap.id] = ap
    if kind == "app" and (door := _alloc_port()):
        try:
            ap.tap, ap.view_port = await preview_tap.serve(ap, door), door
        except OSError:
            pass  # without it the preview goes straight to the app, as before
    in_background(_pump(ap))
    in_background(_watchdog(ap))
    return ap, ""


async def stop(pid: str) -> Optional[AppProcess]:
    ap = REGISTRY.get(pid)
    if not ap or not ap.proc or ap.status not in ("starting", "running"):
        return ap
    ap.status = "stopped"
    _shut(ap)
    for sig, wait in ((signal.SIGTERM, 5), (getattr(signal, "SIGKILL", 9), 2)):
        try:
            kill_tree(ap.proc.pid, sig)
        except ProcessLookupError:
            break
        try:
            await asyncio.wait_for(ap.proc.wait(), timeout=wait)
            break
        except asyncio.TimeoutError:
            continue
    ap.log("[harness] processo parado pelo usuário", "sys")
    return ap


async def health(ap: AppProcess) -> dict:
    if ap.status != "running":
        return {"ok": False, "status": ap.status, "detail": f"Processo {ap.status}", "port": ap.port, "view_port": ap.view_port or None}
    try:
        async with httpx.AsyncClient(timeout=3) as c:
            try:
                r = await c.get(f"http://127.0.0.1:{ap.port}/")
            except httpx.ConnectError:
                r = await c.get(f"http://[::1]:{ap.port}/")  # "localhost" may be only the IPv6 one
        ok = r.status_code < 500
        detail = "Respondendo" if ok else f"Servidor respondeu {r.status_code} — app provavelmente mal configurado"
        return {"ok": ok, "status": r.status_code, "detail": detail, "port": ap.port, "view_port": ap.view_port or None}
    except httpx.HTTPError:
        return {"ok": False, "status": None, "port": ap.port, "view_port": ap.view_port or None,
                "detail": f"Sem resposta na porta {ap.port} — o comando rodou mas o app não está escutando (verifique se usa $PORT / {{PORT}})"}


async def stop_all():
    for pid in list(REGISTRY):
        await stop(pid)
