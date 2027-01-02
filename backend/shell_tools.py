"""Emma runs the project's commands (contract, phase 3): the tool run_command, in the chat loop.

It is a receipt, not a promise: the exit code and the output come back to her in the same answer, so she reads the
error, fixes it and runs again; truth.py only accepts "testei" from a run that passed after the last change.

What runs by itself is decided here, by code (gate), command by command:
- only looks (ls, git status…): runs;
- the project's own test, lint, types and build: asks the first time of each command, then runs. The script behind it
  is remembered: if package.json or the Makefile changes what "npm test" does, it asks again;
- anything else (installing, the internet, a program of the project): asks, with "Permitir sempre";
- deletes, sends to Git or can't be undone: always asks.
On the phone a command has the same access as the app itself (docs/CONTRATO-EMMA.md): that is why the first time asks.
"""
import asyncio
import fnmatch
import hashlib
import json
import os
import re
import shlex
import time
from contextvars import ContextVar
from pathlib import Path
from typing import Callable, Optional

from fastapi import HTTPException

import git_shell
import isolated_shell
import terminal_log
import workspace_runtime as wr
from core import Action, Project, db, oid
from destructive import command_level
from file_tools import LAST
from project_tools import _files, _rel, is_secret
from tools import Ask, Outcome, Tool

NAMES = ("run_command",)
PROGRESS: ContextVar[Optional[Callable[[str], None]]] = ContextVar("progress", default=None)  # the chat loop shows it live
MAX_FOR_MODEL = 12_000
HEAD, TAIL, ERRORS = 25, 110, 50  # lines
MAX_FILES, MAX_BYTES, MAX_CHANGED = 2000, 20_000_000, 50

RULES = """COMANDOS: run_command roda um comando do projeto e devolve a saída e o código (0 = passou).
- Quando o pedido é consertar, criar ou mudar código e o projeto tem teste, lint ou build, feche o ciclo na mesma resposta: mude, rode, leia o erro, conserte e rode de novo até passar. Não pare no primeiro erro nem peça licença a cada passo: quando um comando precisa do OK dele, o app pergunta sozinho.
- Só diga que testou, que passou ou que funciona depois de o comando certo passar, e depois da última mudança. Lint não prova teste. Se não deu para rodar, diga isso e por quê.
- Um comando por vez, sem | ; > &. Para rodar numa subpasta use "pasta". Git também roda aqui (fetch, switch, stash, merge, revert…); para commit, ramo, pull e push prefira as ferramentas git_*. Se um comando for recusado, a mensagem diz o caminho: siga por ele. Servidor (npm run dev, http.server) não termina: para isso use run_app."""

# ---------- what a command proves ----------
KINDS = {  # in the command, in the script's name or in what the script runs
    "test": r"(?:^|[\s:/_.-])tests?(?=$|[\s:/_.-])|\b(?:pytest|jest|vitest|mocha|unittest|ava|jasmine|karma|cypress|playwright)\b",
    "lint": r"\b(?:eslint|lint|ruff|flake8|pylint|stylelint|biome|clippy|ktlint|shellcheck|oxlint)\b|\bprettier\b.*--check",
    "types": r"\b(?:tsc|vue-tsc|mypy|pyright|typecheck|type-check|check-types)\b",
    "build": r"\b(?:build|webpack|rollup|esbuild|compile|compileall|py_compile|assemble\w*)\b",
}
LABEL = {"test": "os testes", "lint": "o lint", "types": "a checagem de tipos", "build": "o build", "run": "o comando"}
NOTHING_RAN = re.compile(r"no tests? (?:found|ran|files? found|specified|to run)|collected 0 items|ran 0 tests|\b0 (?:tests|passing)\b|tests:?\s+0 total|nenhum teste", re.I)
ALWAYS_OK = re.compile(r"\|\|\s*(?:true|:|exit 0|echo)|;\s*(?:true|exit 0)\s*$|--passWithNoTests")
SERVER = re.compile(r"\bhttp\.server\b|\b(?:flask|django-admin|manage\.py)\s+run|\brunserver\b|\b(?:uvicorn|gunicorn|nodemon|live-server|http-server)\b|--watch\b|\bserve\b"
                    r"|\b(?:next|nuxt|astro|remix|craco|react-scripts)\s+(?:dev|start)\b|\bvite(?:\s+(?:dev|serve|preview)|\s*$|\s+--(?:host|port))|\bwebpack(?:-dev-server|\s+serve)\b")
FETCHES = re.compile(r"^(?:curl|wget|http|git\s+(?:clone|ls-remote|submodule))\b")  # (fetch and pull print names; what came is read as the project's files)
MANAGERS = ("npm", "yarn", "pnpm", "bun")
ERROR_LINE = re.compile(r"error|erro\b|fail|falh|exception|traceback|assert|expected|✕|✖|×|\bE\s{2,}|:\d+:\d+", re.I)
GENERATED = re.compile(r"(?:^|/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|poetry\.lock|uv\.lock|Cargo\.lock|\.coverage|[^/]*\.(?:tsbuildinfo|log|pyc|snap\.new)|(?:coverage|out|target|\.pytest_cache|\.ruff_cache|\.mypy_cache|\.turbo)/.*)$")


def _scripts(d: Path) -> dict:
    try:
        v = json.loads((d / "package.json").read_text("utf-8", "replace")).get("scripts") or {}
        return {k: str(x) for k, x in v.items()} if isinstance(v, dict) else {}
    except (OSError, ValueError, AttributeError):
        return {}


def _text(p: Path) -> str:
    try:
        return p.read_text("utf-8", "replace")[:200_000]
    except OSError:
        return ""


def script_of(d: Path, command: str) -> tuple[str, str]:
    """(name, what it runs) of "npm run lint" or "make test"; ("", "") for a command that is no script."""
    words = command.split()
    if words and words[0] in MANAGERS:
        rest = [w for w in words[1:] if not w.startswith("-")]
        name = (rest[1] if len(rest) > 1 else "") if rest and rest[0] in ("run", "run-script") else "test" if rest and rest[0] in ("t", "tst") else rest[0] if rest else ""
        body = _scripts(d)
        if name in body:
            return name, " && ".join(body[k] for k in (f"pre{name}", name, f"post{name}") if k in body)
    if words and words[0] == "make":
        target = next((w for w in words[1:] if not w.startswith("-") and "=" not in w), "")
        try:
            text = next((d / n).read_text("utf-8", "replace") for n in ("Makefile", "makefile", "GNUmakefile") if (d / n).is_file())
        except (StopIteration, OSError):
            return target, ""
        m = re.search(rf"^{re.escape(target)}\s*:[^\n]*\n((?:\t[^\n]*\n?)*)", text, re.M) if target else None
        return target, m.group(1) if m else ""
    return "", ""


def kinds_of(d: Path, command: str) -> list[str]:
    """What this command proves when it passes: test, lint, types, build; else just that it ran."""
    name, body = script_of(d, command)
    if name and body:
        real = [x for x in re.split(r"&&|;|\n|\|\|", body) if x.strip() and not re.match(r"\s*@?(?:echo|true|exit|:)\b", x)]
        if not real or ALWAYS_OK.search(body):
            return ["run"]  # a script that always passes proves nothing
    line = f"{command}\n{body}"
    if re.search(r"^(?:npm|yarn|pnpm|bun|pip3?|python3? -m pip)\s+(?:i|install|ci|add|remove|uninstall|init)\b|^yarn\s*$", command) or command_level(command)[0] == "free" or ALWAYS_OK.search(command):
        return ["run"]
    return [k for k, rx in KINDS.items() if re.search(rx, line, re.M)] or ["run"]


def checks_of(folder: str) -> list[str]:
    """The project's own checks, to name in the prompt: she doesn't have to guess."""
    base = wr.project_root(folder)
    out = []
    dirs = [base] + sorted(x for x in base.iterdir() if x.is_dir() and x.name not in wr.IGNORED_DIRS and not x.name.startswith("."))[:12] if base.is_dir() else []
    for d in dirs:
        where = "" if d == base else f' (pasta "{d.name}")'
        manager = "yarn" if (d / "yarn.lock").exists() else "pnpm" if (d / "pnpm-lock.yaml").exists() else "npm"
        kinds: set = set()
        for name in _scripts(d):
            cmd = "npm test" if (manager, name) == ("npm", "test") else f"{manager} run {name}"
            if (found := set(kinds_of(d, cmd)) & set(KINDS)) and not SERVER.search(script_of(d, cmd)[1]):
                out.append(cmd + where)
                kinds |= found
        sub = "" if d == base else d.name
        toml = _text(d / "pyproject.toml") + _text(d / "setup.cfg")
        if any((d / x).exists() for x in ("pytest.ini", "conftest.py")) or any(d.glob("test_*.py")) or any((d / "tests").glob("*test*.py")) or "[tool.pytest" in toml:
            out.append("pytest" + where)
        # Set up, but with no script of its own: the program by its name, when the project brought it.
        for kind, cmd, there in (("lint", "eslint .", any(d.glob(".eslintrc*")) or any(d.glob("eslint.config.*"))), ("types", "tsc --noEmit", (d / "tsconfig.json").exists()),
                                 ("lint", "ruff check .", "[tool.ruff" in toml or (d / "ruff.toml").exists()), ("types", "mypy .", "[tool.mypy" in toml or (d / "mypy.ini").exists())):
            if kind not in kinds and there and wr.local_program(folder, cmd.split()[0], sub):
                out.append(cmd + where)
        for name in re.findall(r"^([\w.-]+)\s*:(?!=)", _text(d / "Makefile"), re.M):
            if set(kinds_of(d, f"make {name}")) & set(KINDS):
                out.append(f"make {name}{where}")
    return out[:12]


def proofs_of(folder: str) -> list[dict]:
    """The same checks with what each one proves (truth.Facts.checks)."""
    out = []
    for line in checks_of(folder):
        cmd, _, sub = line.partition(' (pasta "')
        out.append({"command": line, "kinds": kinds_of(wr.safe_path(folder, sub.rstrip('")')), cmd)})
    return out


# ---------- the command as it will run ----------
def normal(folder: str, raw: str, sub: str, free_shell: bool) -> tuple[str, str]:
    """(command, folder) from what she wrote: "cd x && y" becomes y in x; npx of something installed, its own name."""
    cmd = re.sub(r"^\$\s+", "", str(raw or "").strip().strip("`").strip())
    if (m := re.match(r"cd\s+([\"']?)([^\"'&;|]+)\1\s*(?:&&|;)\s*(.+)$", cmd, re.S)) and not sub:
        sub, cmd = _rel(folder, m.group(2).strip()), m.group(3).strip()
    if free_shell or re.search(r"[;&|<>`$\\\n]", cmd):
        return cmd, sub
    words = cmd.split(maxsplit=1)
    rest = f" {words[1]}" if len(words) > 1 else ""
    if words and words[0] in ("npx", "bunx") and rest:
        tail = re.sub(r"^\s*(?:(?:--no-install|--yes|-y|--no)\s+)*", "", rest)
        if wr.local_program(folder, tail.split()[0], sub):
            return tail, sub
    if words and words[0] in ("pytest", "py.test") and not wr.local_program(folder, "pytest", sub):
        return f"python3 -m pytest{rest}", sub
    return cmd, sub


def _secret_args(command: str) -> str:
    try:
        words = shlex.split(command)
    except ValueError:
        words = command.split()
    for w in words[1:]:
        w = w.split("=", 1)[-1]
        if w and (is_secret(w) or (re.search(r"[*?\[]", w) and any(fnmatch.fnmatch(x, w.rsplit("/", 1)[-1]) for x in (".env", ".env.local", ".npmrc")))):
            return w
    return ""


PART = re.compile(r"\s(?:-k|-t|-m|--grep|--testNamePattern|--testPathPattern|--filter)(?:[\s=]|$)|::|\.(?:test|spec)\.|\s\S*\.(?:py|jsx?|tsx?|mjs)(?=\s|$)")


def partial(command: str) -> bool:
    """Does it run only some of the tests? ("node test.js" is the whole of it)"""
    command = re.sub(r"^python3? -m (?=\S)", "", command)
    return not re.match(r"(?:node|python3?)\s+(?!-m)", command) and bool(PART.search(f" {command.split(' ', 1)[1]}" if " " in command else ""))


def signature(d: Path, command: str) -> str:
    _, body = script_of(d, command)
    return hashlib.sha256(body.encode()).hexdigest()[:16]


def check_key(folder: str, command: str, sub: str) -> str:
    """"eslint src/a.js" and "eslint src/b.js" are the same command: files of the project don't make another."""
    here = wr.safe_path(folder, sub)
    words = command.split()
    kept = words[:1] + [w for w in words[1:] if w.startswith("-") or not ("." in w or "/" in w) or not (here / w.split("::")[0]).exists()]
    interpreter = re.match(r"(?:python3?|node)$", words[0]) and "-m" not in words and "--test" not in words
    return f"{sub}$ {command if interpreter else ' '.join(kept)}"


# ---------- its output ----------
def _secret_values(folder: str) -> list[str]:
    out = []
    for rel, p in _files(folder):
        if is_secret(rel) and os.path.getsize(p) < 100_000:
            with open(p, encoding="utf-8", errors="replace") as f:
                text = f.read()
            out += [v for v in re.findall(r"[=:]\s*[\"']?([^\s\"'#]{8,})", text)]
            out += [x for x in text.splitlines() if len(x) > 30 and "=" not in x and not x.startswith("-----")]
    return sorted(set(out), key=len, reverse=True)[:200]


def clean(folder: str, text: str) -> str:
    text = terminal_log._clean(text)
    for v in _secret_values(folder):
        text = text.replace(v, "[segredo]")
    return text


def condense(text: str) -> str:
    """What is worth reading: the start, the lines that look like errors, the end."""
    lines = [x[:400] for x in text.strip("\n").splitlines()]
    if len(lines) > HEAD + TAIL:
        middle = lines[HEAD:-TAIL]
        errors = [x for x in middle if ERROR_LINE.search(x)][:ERRORS]
        lines = lines[:HEAD] + [f"[... {len(middle)} linhas no meio{', destas as que parecem erro:' if errors else ''}]"] + errors + (["[...]"] if errors else []) + lines[-TAIL:]
    out = "\n".join(lines)
    return out if len(out) <= MAX_FOR_MODEL else out[:MAX_FOR_MODEL // 3] + "\n[... cortado ...]\n" + out[-MAX_FOR_MODEL * 2 // 3:]


def _same(text: str) -> str:
    """The failure without what changes on every run (times, addresses, temporary folders)."""
    text = re.sub(r"\d+(?:[.,]\d+)?\s*(?:ms|s|seg|seconds?)\b|0x[0-9a-f]+|/tmp/\S+|\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?|\d{4}-\d{2}-\d{2}\S*", "", text, flags=re.I)
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def seconds(ms: int) -> str:
    return f"{ms / 1000:.1f} s".replace(".", ",") if ms < 60_000 else f"{ms // 60_000} min {ms % 60_000 // 1000} s"


# ---------- what it changed in the project ----------
def _photo(folder: str) -> Optional[dict[str, tuple[int, int, str]]]:
    """The project's text files before the command, or None when there are too many to keep."""
    out, size = {}, 0
    for rel, p in _files(folder):
        st = os.stat(p)
        size += st.st_size
        if len(out) >= MAX_FILES or size > MAX_BYTES:
            return None
        if st.st_size > wr.MAX_READ or is_secret(rel):
            continue
        with open(p, "rb") as f:
            data = f.read()
        if not wr.is_binary(data):
            out[rel] = (st.st_mtime_ns, st.st_size, data.decode("utf-8", "replace"))
    return out


def _differences(folder: str, before: dict) -> list[tuple[str, Optional[str], Optional[str]]]:
    out, there = [], set()
    for rel, p in _files(folder):
        there.add(rel)
        st = os.stat(p)
        old = before.get(rel)
        if (old and old[:2] == (st.st_mtime_ns, st.st_size)) or is_secret(rel) or st.st_size > wr.MAX_READ:
            continue
        with open(p, "rb") as f:
            data = f.read()
        text = data.decode("utf-8", "replace")
        if not wr.is_binary(data) and (not old or old[2] != text):
            out.append((rel, old[2] if old else None, text))
    return out + [(rel, old[2], None) for rel, old in before.items() if rel not in there]


async def git_plan(folder: str, command: str, profile: str, sub: str = "") -> Optional[git_shell.Plan]:
    """What a git command is, when the app's own Git runs it. None: it isn't git, the profile only reads, or the isolated shell takes it."""
    if profile == "safe" or not git_shell.is_git(command):
        return None
    pl = git_shell.plan(command, wr.safe_path(folder, sub))
    return None if pl.no and profile == "full" and await isolated_shell.detect() else pl


async def run_any(p: Project, command: str, profile: str, sub: str = "", live=None) -> dict:
    """A command of the project, git included."""
    if (pl := await git_plan(p.folder, command, profile, sub)):
        return wr.refused(pl.no) if pl.no else await git_shell.run(p, pl, sub)
    return await wr.run_command(p.folder, command, profile, sub, live)


TURN: dict[str, asyncio.Lock] = {}  # the command running in each project


def make(project: Project, sid: str, done: list[dict], profile: str) -> list[Tool]:
    """run_command for this project and answer; files it changes go to `done`, undone with the rest of the answer."""
    folder = project.folder

    async def prepare(args: dict) -> tuple[str, str, str] | Outcome:
        """(command, folder inside the project, its isolation) or why it can't run."""
        box = await isolated_shell.detect() if profile == "full" else None
        sub = _rel(folder, args.get("pasta") or "")
        cmd, sub = normal(folder, args.get("comando") or args.get("command"), sub, bool(box))
        if not cmd:
            return Outcome("Erro: diga o comando.", "Comando vazio", status="error")
        try:
            here = wr.work_dir(folder, sub)
        except HTTPException as e:
            return Outcome(f"Erro: {e.detail}.", str(e.detail), status="error")
        if (secret := _secret_args(cmd)):
            return Outcome(f"Erro: {secret} guarda chaves e senhas; o conteúdo não vai para o modelo.", f"Não rodou {cmd[:80]}: mexe em segredos", status="error")
        if (pl := await git_plan(folder, cmd, profile, sub)):
            return Outcome(f"Erro: {pl.no}.", f"Não rodou {cmd[:80]}: {pl.no[:120]}", status="error") if pl.no else (cmd, sub, box or "")
        if SERVER.search(f"{cmd}\n{script_of(here, cmd)[1]}") and not set(kinds_of(here, cmd)) & {"test", "lint", "types"}:
            return Outcome("Erro: isso é um servidor, que fica rodando e não termina. "
                           "Suba com run_app, que também abre a tela e conta o que quebrou; aqui rode teste, lint ou build.",
                           f"Não rodou {cmd[:80]}: é um servidor", status="error")
        if not box and (reason := wr.check_command(folder, cmd, profile, sub)[1]):
            return Outcome(f"Erro: {reason}.", f"Não rodou {cmd[:80]}: {reason[:120]}", status="error")
        return cmd, sub, box or ""

    async def git_gate(pl: git_shell.Plan, cmd: str, shown: str, inside: bool, outside: bool) -> Ask | None:
        if pl.level == "look":
            return None
        if pl.level in ("send", "danger"):
            return Ask(pl.why or "envia para o GitHub", danger=True, shown=shown)
        if outside:
            return Ask("conteúdo de fora entrou na conversa", shown=shown)
        if pl.sub == "remote":
            return Ask("muda para onde este projeto envia", shown=shown)
        if pl.level == "bring" and profile != "full":
            p = Project.from_mongo(await db.projects.find_one({"_id": oid(project.id)}))
            return None if cmd in p.allowed_commands and not inside else Ask("traz mudanças do GitHub para o projeto", always=not inside, shown=shown)
        return None

    async def gate(args: dict, outside: bool) -> Outcome | Ask | None:
        got = await prepare(args)
        if isinstance(got, Outcome):
            return got
        cmd, sub, _ = got
        shown = cmd + (f"   (em {sub})" if sub else "")
        if (pl := await git_plan(folder, cmd, profile, sub)):
            return await git_gate(pl, cmd, shown, bool(sub), outside)
        level, why = command_level(cmd)
        if level == "danger":
            return Ask(f"{why}", danger=True, shown=shown)
        if level == "free":
            return None
        if re.search(r"\bgit\b.*\bpush\b|\bgh\b", cmd):
            return Ask("envia para o Git", danger=True, shown=shown)
        if outside:
            return Ask("conteúdo de fora entrou na conversa", shown=shown)
        p = Project.from_mongo(await db.projects.find_one({"_id": oid(project.id)}))
        if cmd in p.allowed_commands and not sub:
            return None
        here = wr.safe_path(folder, sub)
        if set(kinds_of(here, cmd)) & set(KINDS):
            known = p.checked_commands.get(check_key(folder, cmd, sub))
            if known == signature(here, cmd):
                return None
            return Ask("o script por trás deste comando mudou desde que você permitiu" if known else "é a primeira vez deste comando neste projeto; depois ele roda sozinho", shown=shown)
        return Ask("este comando instala, muda ou executa algo", always=not sub, shown=shown)

    async def allowed(args: dict, always: bool):
        got = await prepare(args)
        if isinstance(got, Outcome):
            return
        cmd, sub, _ = got
        here = wr.safe_path(folder, sub)
        if (pl := await git_plan(folder, cmd, profile, sub)) and pl.level != "bring":
            return
        p = Project.from_mongo(await db.projects.find_one({"_id": oid(project.id)}))
        if not pl and (command_level(cmd)[0] == "danger" or re.search(r"\bgit\b.*\bpush\b|\bgh\b", cmd)):
            return
        if set(kinds_of(here, cmd)) & set(KINDS):
            p.checked_commands[check_key(folder, cmd, sub)] = signature(here, cmd)
            await db.projects.update_one({"_id": oid(p.id)}, {"$set": {"checked_commands": dict(list(p.checked_commands.items())[-200:])}})
        elif always and not sub and cmd not in p.allowed_commands:
            await db.projects.update_one({"_id": oid(p.id)}, {"$set": {"allowed_commands": [*p.allowed_commands, cmd][-200:]}})

    async def keep_changes(before: Optional[dict], began: float) -> tuple[list[str], bool]:
        """The files the command changed, kept so that "desfaz isso" puts them back: (names, can be undone)."""
        if before is None:
            return [], False
        diff = await asyncio.to_thread(_differences, folder, before)
        # What another agent wrote meanwhile isn't this command's.
        diff = [x for x in diff if not ((w := LAST.get((project.id, x[0]))) and w[0] != sid and w[1] >= began)]
        if len(diff) > MAX_CHANGED:
            return [x[0] for x in diff], False
        for rel, old, new in diff:
            a = Action(project_id=project.id, session_id=sid, type="delete" if new is None else "edit", path=rel, status="executed", auto="plan",
                       old_content=old or "", new_content=new, base_hash=wr.sha(old) if old is not None else "", result="Mudado por um comando da Emma")
            a.id = str((await db.actions.insert_one(a.to_mongo())).inserted_id)
            done.append({**a.out(), "generated": bool(GENERATED.search(rel))})
        return [x[0] for x in diff], True

    async def _now() -> Project:
        doc = await db.projects.find_one({"_id": oid(project.id)})
        return Project.from_mongo(doc) if doc else project

    async def run_command(args: dict) -> Outcome:
        got = await prepare(args)
        if isinstance(got, Outcome) or command_level(got[0])[0] == "free":
            return await _run(got)
        # One at a time in each project: two installs together break each other, and who changed what would be a guess.
        async with TURN.setdefault(project.id, asyncio.Lock()):
            return await _run(got)

    async def _run(got) -> Outcome:
        if isinstance(got, Outcome):
            return got
        cmd, sub, _ = got
        here = wr.safe_path(folder, sub)
        pl = await git_plan(folder, cmd, profile, sub)
        kinds = ["git"] if pl else kinds_of(here, cmd)
        # Git takes back what is its own; only files it throws away are kept, for "desfaz isso".
        free = not (pl.level == "danger" and pl.sub in ("restore", "checkout", "reset", "clean", "rm")) if pl else command_level(cmd)[0] == "free"
        tell = PROGRESS.get()
        last = {"at": 0.0}

        def live(piece: str):
            line = next((x.strip() for x in reversed(terminal_log._clean(piece).splitlines()) if x.strip()), "")
            if tell and line and time.monotonic() - last["at"] > 0.7:
                last["at"] = time.monotonic()
                tell(line[:160])
        began = time.monotonic()
        before = None if free else await asyncio.to_thread(_photo, folder)
        try:
            res = await run_any(await _now(), cmd, profile, sub, live)  # (live goes to his screen only)
        except asyncio.CancelledError:
            if not free:
                await keep_changes(before, began)
            raise
        changed, can_undo = ([], True) if free else await keep_changes(before, began)
        text = await asyncio.to_thread(clean, folder, (res["stdout"] + ("\n" + res["stderr"] if res["stderr"].strip() else "")).strip("\n"))
        await terminal_log.record(project.id, cmd if not sub else f"cd {sub} && {cmd}", "emma", {**res, "stdout": text, "stderr": ""})
        if res["denied"]:
            return Outcome(f"Erro: {res['reason']}.", f"Não rodou {cmd[:80]}: {res['reason'][:120]}", status="error")
        if "test" in kinds and NOTHING_RAN.search(text):
            kinds = [k for k in kinds if k != "test"] or ["run"]
            note = "\nAtenção: nenhum teste rodou de verdade; isto não prova teste nenhum."
        else:
            note = ""
        ok, took = res["ok"], seconds(res["duration_ms"])
        end = "passou do tempo e foi encerrado" if res["reason"] else f"terminou com código {res['exit_code']} ({'passou' if ok else 'FALHOU'})"
        if changed:
            note += f"\nO comando mudou {len(changed)} arquivo(s): {', '.join(changed[:10])}{'…' if len(changed) > 10 else ''}." + ("" if can_undo else " São muitos: isto não dá para desfazer pelo chat.")
        where = f" (em {sub})" if sub else ""
        shown = condense(text) or "(sem saída)"
        run = {"command": cmd + where, "kinds": kinds, "ok": ok, "exit": res["exit_code"], "ms": res["duration_ms"], "changed": bool(res.get("moved")) or any(not GENERATED.search(x) for x in changed), "part": partial(cmd), "output": "\n".join(text.splitlines()[-40:])[-3000:]}
        return Outcome(f"$ {cmd}{where}\n{end}, em {took}.{note}\n\n{shown}", f"Rodou {cmd}{where} · {'passou' if ok else 'passou do tempo' if res['reason'] else 'falhou'} · {took}",
                       untrusted=True, status="ok" if ok else "error", run=run, same="" if ok else f"{cmd}{where}:{_same(text)}")

    return [Tool("run_command", "Rodar comando", "Roda UM comando na pasta do projeto, espera terminar e devolve a saída e o código (0 = passou): teste, lint, tipos, build, script, instalação. Não serve para servidor.",
                 {"type": "object", "properties": {"comando": {"type": "string", "description": "Ex.: npm test, npm run lint, pytest, python3 app.py"},
                                                   "pasta": {"type": "string", "description": "Subpasta do projeto onde rodar (sem ela: a raiz)"}}, "required": ["comando"]},
                 run_command, risk="act", gate=gate, allowed=allowed)]


def prompt(folder: str) -> str:
    have = checks_of(folder)
    lines = [RULES]
    lines.append(f"- As provas que este projeto já tem: {', '.join(have)}." if have else "- Este projeto ainda não tem teste, lint nem build configurado.")
    return "\n".join(lines)
