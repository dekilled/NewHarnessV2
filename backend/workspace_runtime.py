"""Workspace Runtime: executes file ops and commands inside the sandboxed root. Never decides."""
import asyncio
import hashlib
import logging
import os
import shutil
import re
import shlex
import subprocess
import sys
import time
from pathlib import Path

from fastapi import HTTPException

IS_WIN = os.name == "nt"  # the PC app on Windows: no POSIX limits/sessions; commands still run in the project folder
if not IS_WIN:
    import resource

ROOT = Path(os.environ["WORKSPACE_ROOT"]).resolve()
ROOT.mkdir(parents=True, exist_ok=True)

IGNORED_DIRS = {"node_modules", ".git", "__pycache__", ".venv", "venv", "dist", "build", ".next", ".cache"}
MAX_READ = 1_000_000
MAX_OUTPUT = 64_000
FOLDER_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")

SANDBOX_UID = 65534
log = logging.getLogger("workspace_runtime")
INLINE_EVAL = {"-c", "-e", "--eval", "-p", "--print", "-i", "--interactive"}


def own(path: Path):
    if not DROP_PRIVILEGES:
        return
    try:
        os.chown(path, SANDBOX_UID, SANDBOX_UID)
    except OSError:
        pass


def own_tree(base: Path):
    if not DROP_PRIVILEGES:
        return
    own(base)
    for dirpath, dirnames, filenames in os.walk(base):
        for n in dirnames + filenames:
            try:
                os.lchown(os.path.join(dirpath, n), SANDBOX_UID, SANDBOX_UID)
            except OSError:
                pass


SAFE_COMMANDS = ["ls", "cat", "head", "tail", "grep", "find", "wc", "pwd", "echo", "tree", "du", "file", "stat", "git", "diff", "sort", "uniq"]
HOME_DIR = ROOT / ".harness" / "home"
HOME_DIR.mkdir(parents=True, exist_ok=True)
LOCAL_BIN = (".venv/bin/", "node_modules/.bin/")

PROFILES = {
    "safe": {
        "enabled": True,
        "label": "Observar",
        "description": "A Emma lê e procura sozinha, e só sugere mudanças: você aprova cada uma. Comandos só de leitura, sem rede nem instalação.",
        "network": False,
        "timeout": 15,
        "commands": SAFE_COMMANDS,
    },
    "build": {
        "enabled": True,
        "label": "Dupla",
        "description": "O normal. A Emma lê, cria e edita os arquivos do projeto sozinha; teste, lint e build pedem sua confirmação na primeira vez de cada comando e depois rodam sozinhos; apagar e os outros comandos sempre pedem. Git: commit, ramo e o que fica no aparelho, sozinha; trazer e enviar pedem. Terminal com node, npm, yarn, python e pip em .venv. Rede liberada para baixar pacotes; scripts de instalação desativados; pip só wheels.",
        "network": True,
        "timeout": 300,
        "commands": SAFE_COMMANDS + ["node", "npm", "yarn", "pnpm", "python3", "python", "pip", "pip3", "make", "tsc", "vite"],
    },
    "full": {
        "enabled": True,
        "label": "Full",
        "description": "Tudo da Dupla + a Lumna usa ferramentas por conta própria (web, celular, lembretes, lâmpadas, PC, terminal). "
                       "Ações com efeito pedem sua confirmação. Git: trazer do GitHub e trocar de ramo também vão sozinhos; enviar e o que pode apagar trabalho pedem. No computador com Docker ou bubblewrap, o terminal aceita qualquer comando, "
                       "isolado só com a pasta do projeto.",
        "network": True,
        "timeout": 300,
        "commands": SAFE_COMMANDS + ["node", "npm", "yarn", "pnpm", "python3", "python", "pip", "pip3", "make", "tsc", "vite"],
    },
}

DENYLIST = {"rm", "sudo", "su", "curl", "wget", "chmod", "chown", "mv", "dd", "ssh", "scp", "nc", "ncat", "bash", "sh", "zsh", "python", "python3", "node", "kill", "pkill", "mkfs", "mount", "eval", "exec"}
RUNTIMES = {"python", "python3", "node"}
GIT_READONLY = {"status", "log", "diff", "show", "branch", "ls-files", "blame"}
FIND_FORBIDDEN = {"-exec", "-execdir", "-delete", "-ok", "-okdir", "-fprint", "-fprintf", "-fls"}
META = re.compile(r"[;&|<>`$\\\n]")


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8", "replace")).hexdigest()


def project_root(folder: str) -> Path:
    if not FOLDER_RE.match(folder or ""):
        raise HTTPException(400, "Nome de pasta inválido")
    p = (ROOT / folder).resolve()
    if p.parent != ROOT:
        raise HTTPException(403, "Fora da pasta raiz")
    return p


def safe_path(folder: str, rel: str) -> Path:
    base = project_root(folder)
    rel = (rel or "").strip().lstrip("/")
    target = (base / rel).resolve()
    if target != base and base not in target.parents:
        raise HTTPException(403, "Acesso negado: caminho fora da pasta do projeto")
    return target


def is_binary(data: bytes) -> bool:
    return b"\x00" in data[:8192]


def tree(folder: str, max_entries: int = 3000) -> list[dict]:
    base = project_root(folder)
    count = 0

    def walk(d: Path, depth: int) -> list[dict]:
        nonlocal count
        items = []
        try:
            entries = sorted(d.iterdir(), key=lambda e: (not e.is_dir(), e.name.lower()))
        except OSError:
            return items
        for e in entries:
            if count >= max_entries or e.is_symlink():
                continue
            count += 1
            rel = str(e.relative_to(base))
            if e.is_dir():
                node = {"name": e.name, "path": rel, "type": "dir", "ignored": e.name in IGNORED_DIRS}
                node["children"] = [] if (e.name in IGNORED_DIRS or depth > 8) else walk(e, depth + 1)
                items.append(node)
            else:
                try:
                    items.append({"name": e.name, "path": rel, "type": "file", "size": e.stat().st_size})
                except OSError:  # gone in the meantime (a build, an install)
                    continue
        return items

    return walk(base, 0)


def read_file(folder: str, rel: str) -> dict:
    p = safe_path(folder, rel)
    if not p.is_file():
        raise HTTPException(404, "Arquivo não encontrado")
    size = p.stat().st_size
    if size > MAX_READ:
        return {"path": rel, "binary": False, "too_large": True, "size": size, "content": "", "hash": ""}
    data = p.read_bytes()
    if is_binary(data):
        return {"path": rel, "binary": True, "too_large": False, "size": size, "content": "", "hash": ""}
    text = data.decode("utf-8", "replace")
    return {"path": rel, "binary": False, "too_large": False, "size": size, "content": text, "hash": sha(text)}


def current_hash(folder: str, rel: str) -> str:
    p = safe_path(folder, rel)
    if not p.is_file():
        return ""
    return sha(p.read_bytes().decode("utf-8", "replace"))


def write_file(folder: str, rel: str, content: str):
    write_bytes(folder, rel, content.encode("utf-8"))


def write_bytes(folder: str, rel: str, data: bytes):
    p = safe_path(folder, rel)
    if p == project_root(folder) or p.is_dir():
        raise HTTPException(400, "Caminho inválido")
    base = project_root(folder)
    missing = [d for d in [p.parent, *p.parent.parents] if base in d.parents and not d.exists()]
    p.parent.mkdir(parents=True, exist_ok=True)
    for d in missing:
        own(d)
    p.write_bytes(data)
    own(p)


def delete_file(folder: str, rel: str):
    p = safe_path(folder, rel)
    if not p.is_file():
        raise HTTPException(404, "Arquivo não encontrado")
    p.unlink()


def local_program(folder: str, prog: str, sub: str = "") -> bool:
    """Is it a program the project itself brought (node_modules/.bin, .venv/bin)? "eslint" then works by its name."""
    if not re.fullmatch(r"[\w.@-]+", prog):
        return False
    base = project_root(folder)
    return any((d / b / prog).is_file() for d in {base, safe_path(folder, sub)} for b in LOCAL_BIN)


def check_command(folder: str, command: str, profile: str, sub: str = "") -> tuple[list[str], str]:
    prof = PROFILES.get(profile)
    if not prof or not prof["enabled"]:
        return [], f"Perfil '{profile}' indisponível no V1"
    if not command.strip():
        return [], "Comando vazio"
    if META.search(command):
        return [], "Operadores de shell (; | & > < $ `) não funcionam aqui: rode um comando por vez (no computador, com Docker ou bubblewrap, o Full aceita)"
    try:
        argv = shlex.split(command)
    except ValueError as e:
        return [], f"Comando inválido: {e}"
    prog = argv[0]
    local = profile != "safe" and prog.startswith(LOCAL_BIN) and ".." not in prog
    name = prog.rsplit("/", 1)[-1]
    denied = DENYLIST - RUNTIMES if profile != "safe" else DENYLIST
    if ("/" in prog and not local) or prog in denied:
        return [], f"'{prog}' não roda direto daqui: apagar, mover e criar arquivo é pelo Workspace ou pela Emma, e instalar é com npm ou pip"
    local = local or (profile != "safe" and prog not in prof["commands"] and local_program(folder, prog, sub))
    if not local and prog not in prof["commands"]:
        return [], f"'{prog}' não está entre os comandos do perfil {prof['label']}. Dá para usar: " + ", ".join(prof["commands"])
    # (Only what runs code given in the line: "tsc -p ." and "eslint -c x" are ordinary options.)
    if (prog in RUNTIMES or re.match(r"python|node|ts-node|tsx|deno|bun|babel-node|ipython", name)) and any(a in INLINE_EVAL or a.startswith("--eval=") or a.startswith("--print=") for a in argv[1:]):
        return [], "Execução inline de código (-c/-e/--eval) não é permitida. Crie um arquivo via proposta aprovada e execute-o."
    if prog in ("npm", "yarn", "pnpm") and len(argv) > 1 and argv[1] in ("exec", "dlx", "x", "create"):
        return [], f"'{prog} {argv[1]}' baixa e executa pacotes arbitrários — não permitido"
    if prog == "git" and (len(argv) < 2 or argv[1] not in GIT_READONLY):
        if profile == "safe":
            return [], "No perfil Observar o Git só olha (" + ", ".join(sorted(GIT_READONLY)) + "). Para fazer mudanças, troque para Dupla ou Full em Ajustes → Sandbox"
        return [], "Aqui o Git só olha (" + ", ".join(sorted(GIT_READONLY)) + "). O resto roda na linha de comando do projeto"
    if prog == "find" and FIND_FORBIDDEN.intersection(argv):
        return [], "find com ações de execução/escrita não é permitido"
    base, here = project_root(folder), safe_path(folder, sub)
    for a in argv[1:]:
        if a.startswith("-"):
            a = a.partition("=")[2]  # --config=../outro/arquivo
        if a.startswith("/") or ".." in a or a.startswith("~"):
            t = (here / a).resolve() if not a.startswith("/") else Path(a).resolve()
            if t != base and base not in t.parents:
                return [], f"Argumento fora da pasta do projeto: {a}"
    return argv, ""


def _switch_user():
    os.setgroups([])
    os.setgid(SANDBOX_UID)
    os.setuid(SANDBOX_UID)


def _probe_privilege_drop() -> bool:
    """Whether child processes can run as SANDBOX_UID. Needs real root; a normal user, Termux or
    PRoot without -0 cannot switch users, so commands run as the backend's own user instead.
    SANDBOX_DROP_PRIVILEGES=true|false overrides the probe."""
    mode = os.environ.get("SANDBOX_DROP_PRIVILEGES", "auto").strip().lower()
    if mode in ("1", "true", "yes", "on"):
        return True
    if IS_WIN or mode in ("0", "false", "no", "off") or os.geteuid() != 0:
        return False
    try:
        subprocess.run([sys.executable, "-c", ""], preexec_fn=_switch_user, check=True, timeout=15,
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True
    except (OSError, subprocess.SubprocessError):
        return False


DROP_PRIVILEGES = _probe_privilege_drop()
if not DROP_PRIVILEGES:
    log.warning("Sandbox: sem troca para o uid %s (backend não roda como root real); comandos rodam como o "
                "usuário atual, mantendo os limites de CPU/memória/escrita.", SANDBOX_UID)


def _drop_privileges():
    os.setsid()
    if DROP_PRIVILEGES:
        _switch_user()


def _safe_limits():
    resource.setrlimit(resource.RLIMIT_CPU, (10, 10))
    resource.setrlimit(resource.RLIMIT_AS, (512 * 1024 * 1024, 512 * 1024 * 1024))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    _drop_privileges()


def build_limits():
    resource.setrlimit(resource.RLIMIT_FSIZE, (500 * 1024 * 1024, 500 * 1024 * 1024))
    _drop_privileges()


def preexec(fn):
    """The POSIX limits to apply in the child (none on Windows, where preexec_fn doesn't exist)."""
    return None if IS_WIN else fn


def kill_tree(pid: int, sig: int = 9) -> None:
    """Stops a command and what it started (its process group; on Windows, its process tree)."""
    if IS_WIN:
        subprocess.run(["taskkill", "/pid", str(pid), "/t", "/f"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        os.killpg(pid, sig)


def sandbox_env(folder: str, profile: str, sub: str = "") -> dict:
    cwd = project_root(folder)
    env = {"LANG": "C.UTF-8", "GIT_PAGER": "cat", "PAGER": "cat", "CI": "1", "BROWSER": "none"}
    if IS_WIN:  # keep Windows' own PATH and system variables, or nothing would start
        return {**os.environ, **env, "HOME": str(cwd if profile == "safe" else HOME_DIR)}
    if profile == "safe":
        return {**env, "PATH": "/usr/bin:/bin", "HOME": str(cwd)}
    return {
        **env,
        "PATH": (f"{here}/.venv/bin:{here}/node_modules/.bin:" if (here := safe_path(folder, sub)) != cwd else "") + f"{cwd}/.venv/bin:{cwd}/node_modules/.bin:/usr/local/bin:/usr/bin:/bin",
        "HOME": str(HOME_DIR),
        "npm_config_ignore_scripts": "true",
        "YARN_IGNORE_SCRIPTS": "true",
        "npm_config_fund": "false",
        "npm_config_audit": "false",
        "PIP_ONLY_BINARY": ":all:",
        "PIP_REQUIRE_VIRTUALENV": "true",
        "PIP_DISABLE_PIP_VERSION_CHECK": "1",
    }


def work_dir(folder: str, sub: str = "") -> Path:
    """Where a command runs: the project's folder, or one inside it."""
    d = safe_path(folder, sub)
    if not d.is_dir():
        raise HTTPException(400, f"A pasta {sub} não existe")
    return d


class _Pipe:
    """A command's output as it comes: the start and the end are kept (the errors are at the end)."""

    def __init__(self):
        self.head, self.tail, self.lost = bytearray(), bytearray(), 0

    def add(self, data: bytes):
        room = MAX_OUTPUT // 4 - len(self.head)
        if room > 0:
            self.head += data[:room]
            data = data[room:]
        self.tail += data
        if (extra := len(self.tail) - MAX_OUTPUT * 3 // 4) > 0:
            del self.tail[:extra]
            self.lost += extra

    def text(self) -> str:
        cut = f"\n[... {self.lost} bytes cortados no meio ...]\n".encode() if self.lost else b""
        return bytes(self.head + cut + self.tail).decode("utf-8", "replace")


async def collect(proc, timeout: float, stop, on_output=None) -> tuple[str, str, bool]:
    """Waits for the command: (stdout, stderr, timed out). Cancelled ("Parar") or out of time, stop() takes it
    down with everything it started; on_output gets each piece of text as it comes."""
    pipes = [_Pipe(), _Pipe()]

    async def read(stream, pipe):
        while data := await stream.read(65536):
            pipe.add(data)
            if on_output:
                on_output(data.decode("utf-8", "replace"))

    async def finish():
        readers = [asyncio.ensure_future(read(s, p)) for s, p in zip((proc.stdout, proc.stderr), pipes)]
        try:
            await proc.wait()
            # Something it left running in the background may hold the output open: it goes down with the command.
            if (await asyncio.wait(readers, timeout=2))[1]:
                stop()
                await asyncio.wait(readers, timeout=2)
        finally:
            for r in readers:
                r.cancel()

    timed_out = False
    try:
        await asyncio.wait_for(finish(), timeout)
    except asyncio.TimeoutError:
        timed_out = True
        stop()
        await proc.wait()
    except asyncio.CancelledError:
        stop()
        raise
    return pipes[0].text(), pipes[1].text(), timed_out


def refused(reason: str) -> dict:
    return {"ok": False, "denied": True, "reason": reason, "exit_code": None, "stdout": "", "stderr": "", "duration_ms": 0}


async def run_command(folder: str, command: str, profile: str, sub: str = "", on_output=None) -> dict:
    cwd = work_dir(folder, sub)
    if profile == "full":
        import isolated_shell  # noqa: PLC0415 (it imports build_limits from here)
        if await isolated_shell.detect():
            # Full on a computer with a sandbox: any command, isolated with only the project's folder.
            return await isolated_shell.run(project_root(folder), command, PROFILES["full"]["timeout"], str(cwd.relative_to(project_root(folder))), on_output)
    argv, reason = check_command(folder, command, profile, sub)
    if reason:
        return refused(reason)
    start = time.monotonic()
    try:
        proc = await asyncio.create_subprocess_exec(
            *argv, cwd=str(cwd), env=sandbox_env(folder, profile, sub), stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
            stdin=asyncio.subprocess.DEVNULL, preexec_fn=preexec(_safe_limits if profile == "safe" else build_limits),
        )
    except (FileNotFoundError, PermissionError):
        return refused(f"'{argv[0]}' não está instalado aqui")

    def stop():
        try:
            kill_tree(proc.pid, 9)
        except (ProcessLookupError, PermissionError):
            pass
    out, err, timed_out = await collect(proc, PROFILES[profile]["timeout"], stop, on_output)
    return {
        "ok": proc.returncode == 0 and not timed_out,
        "denied": False,
        "reason": "Timeout: processo encerrado" if timed_out else "",
        "exit_code": proc.returncode,
        "stdout": out,
        "stderr": err,
        "duration_ms": int((time.monotonic() - start) * 1000),
    }


def _entry(folder: str, rel: str) -> Path:
    """An existing file/folder inside the project, never the project root itself."""
    p = safe_path(folder, rel)
    if p == project_root(folder):
        raise HTTPException(400, "Operação não permitida na raiz do projeto")
    if not p.exists() and not p.is_symlink():
        raise HTTPException(404, "Arquivo ou pasta não encontrado")
    return p


def create_entry(folder: str, rel: str, is_dir: bool):
    p = safe_path(folder, rel)
    if p == project_root(folder) or not Path(rel.strip().strip("/")).name:
        raise HTTPException(400, "Nome inválido")
    if p.exists():
        raise HTTPException(409, "Já existe um arquivo ou pasta com esse nome")
    if is_dir:
        base = project_root(folder)
        missing = [d for d in [p, *p.parents] if base in d.parents and not d.exists()]
        p.mkdir(parents=True)
        for d in missing:
            own(d)
    else:
        write_bytes(folder, rel, b"")


def move_entry(folder: str, src: str, dst: str):
    a = _entry(folder, src)
    b = safe_path(folder, dst)
    if b == project_root(folder):
        raise HTTPException(400, "Destino inválido")
    if a.is_dir() and (b == a or a in b.parents):
        raise HTTPException(400, "Não dá para mover uma pasta para dentro dela mesma")
    if b.exists():
        raise HTTPException(409, "Já existe um arquivo ou pasta no destino")
    if not b.parent.is_dir():
        raise HTTPException(400, "A pasta de destino não existe")
    a.rename(b)


def remove_entry(folder: str, rel: str):
    p = _entry(folder, rel)
    if p.is_dir() and not p.is_symlink():
        shutil.rmtree(p)
    else:
        p.unlink()


def zip_dir(folder: str, rel: str, out: Path):
    """Zips a project folder (symlinks and ignored dirs like node_modules left out)."""
    import zipfile

    d = _entry(folder, rel) if rel else project_root(folder)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(d.rglob("*")):
            parts = f.relative_to(d).parts
            if f.is_symlink() or any(x in IGNORED_DIRS for x in parts) or not f.is_file():
                continue
            z.write(f, str(Path(d.name, *parts)))
