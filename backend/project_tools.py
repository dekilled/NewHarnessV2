"""Emma's reading hands inside a project (contract, phase 1): list, read, search and Git, in every profile.

They only read, so they run without asking, also where the profile is Safe. Each result is the receipt
truth.py checks her words against: "li o app.py" stands only if read_file answered for app.py.
What comes out of a project may be somebody else's text (a cloned repository): it goes back untrusted.
"""
import asyncio
import contextvars
import fnmatch
import os
import re
import time

from fastapi import HTTPException

import workspace_runtime as wr
from core import db, oid
from terminal_log import CURRENT_PROJECT
from tools import REGISTRY, Outcome, Tool

READ_TOOLS = ("list_files", "read_file", "search_code", "git_status", "git_diff")
NAMES = READ_TOOLS + ("read_terminal",)  # offered in any profile, only inside a project
MAX_LIST = 400
PAGE, MAX_PAGE = 500, 2000    # lines per read
MAX_CHARS = 24_000            # per result: a search or a diff never floods the conversation
MAX_READ_CHARS = 60_000       # a file: she has to see it whole to write it whole (file_tools.write_file)
MAX_LINE = 400
MAX_HITS = 60
SEARCH_SECONDS = 10
# What holds keys never goes to the model's provider.
SECRETS = (".env", ".env.*", "*.pem", "*.key", "*.p12", "*.keystore", "*.jks", "id_rsa*", "id_ed25519*", ".npmrc", ".netrc", ".git-credentials")
NOT_SECRET = (".env.example", ".env.sample", ".env.template")
DEFINES = r"\b(?:def|class|function|func|fn|fun|interface|type|enum|struct|trait|const|let|var|val|object)\s+(?:\([^)]*\)\s*)?{0}\b|^\s*(?:export\s+)?{0}\s*[:=]\s*(?:async\s*)?(?:function\b|\()"


# What read_file showed in the current answer: path -> (hash, lines shown). Set by the chat loop.
SEEN: contextvars.ContextVar = contextvars.ContextVar("seen", default=None)


def is_secret(rel: str) -> bool:
    name = rel.rsplit("/", 1)[-1].lower()
    return name not in NOT_SECRET and any(fnmatch.fnmatch(name, p) for p in SECRETS)


def _error(text: str, summary: str) -> Outcome:
    return Outcome(f"Erro: {text}", summary, status="error")


async def _folder() -> str:
    pid = CURRENT_PROJECT.get()
    p = await db.projects.find_one({"_id": oid(pid)}) if pid else None
    if not p:
        raise HTTPException(400, "esta conversa não é de um projeto")
    return p["folder"]


def _rel(folder: str, raw) -> str:
    """The path as she wrote it, relative to the project ("./x", "/x" and "pasta-do-projeto/x" too)."""
    rel = re.sub(r"^(?:\./|/)+", "", str(raw or "").strip().strip("`\"'")).rstrip("/")
    if rel in ("", "."):
        return ""
    if rel.split("/")[0] == folder and not wr.safe_path(folder, rel).exists():
        rel = rel[len(folder):].lstrip("/")
    return rel


def _int(v, default: int, low: int, high: int) -> int:
    try:
        return max(low, min(high, int(v)))
    except (TypeError, ValueError):
        return default


def _files(folder: str, sub: str = ""):
    """Every readable file under sub, as (relative path, Path); links and ignored folders left out."""
    base = wr.project_root(folder)
    start = wr.safe_path(folder, sub)
    if start.is_file():
        yield str(start.relative_to(base)), start
        return
    for dirpath, dirnames, filenames in os.walk(start):
        dirnames[:] = sorted(d for d in dirnames if d not in wr.IGNORED_DIRS and not os.path.islink(os.path.join(dirpath, d)))
        for n in sorted(filenames):
            p = os.path.join(dirpath, n)
            if not os.path.islink(p):
                yield os.path.relpath(p, base).replace(os.sep, "/"), p


async def list_files(args: dict) -> Outcome:
    folder = await _folder()
    sub = _rel(folder, args.get("pasta") or args.get("path"))
    where = f"{sub}/" if sub else "projeto"
    if not wr.safe_path(folder, sub).is_dir():
        return _error(f"a pasta {sub} não existe.", f"Não achou {where}")

    def run():
        out, more = [], False
        for rel, p in _files(folder, sub):
            if len(out) >= MAX_LIST:
                more = True
                break
            out.append(f"{rel} ({os.path.getsize(p)} bytes)")
        return out, more
    lines, more = await asyncio.to_thread(run)
    if not lines:
        return Outcome("Não há nenhum arquivo aqui.", f"Olhou {where}: vazio")
    note = f"\n(lista cortada em {MAX_LIST} arquivos: peça uma pasta)" if more else ""
    return Outcome("\n".join(lines) + note, f"Olhou {where} · {len(lines)}{'+' if more else ''} arquivos", untrusted=True)


def _similar(folder: str, rel: str) -> list[str]:
    name = rel.rsplit("/", 1)[-1].lower()
    out = []
    for r, _ in _files(folder):
        if r.rsplit("/", 1)[-1].lower() == name:
            out.append(r)
            if len(out) == 5:
                break
    return out


async def read_file(args: dict) -> Outcome:
    folder = await _folder()
    rel = _rel(folder, args.get("caminho") or args.get("path"))
    if not rel:
        return _error("informe o caminho do arquivo.", "Leitura sem caminho")
    if is_secret(rel):
        return _error(f"{rel} guarda chaves e senhas, então o app não envia o conteúdo para o modelo.", f"Não abriu {rel}: guarda segredos")
    try:
        f = await asyncio.to_thread(wr.read_file, folder, rel)
    except HTTPException as e:
        found = await asyncio.to_thread(_similar, folder, rel) if e.status_code == 404 else []
        hint = f" Com esse nome existe: {', '.join(found)}." if found else ""
        return _error(f"{e.detail} ({rel}).{hint}", f"Não achou {rel}")
    if f["binary"] or f["too_large"]:
        return _error(f"{rel} {'não é texto' if f['binary'] else 'é grande demais; use search_code para achar o trecho'}.", f"Não deu para ler {rel}")
    lines = f["content"].splitlines()
    start = _int(args.get("inicio"), 1, 1, max(1, len(lines)))
    want = _int(args.get("linhas"), PAGE, 1, MAX_PAGE)
    out, size, end = [], 0, start - 1
    for n in range(start, min(len(lines), start + want - 1) + 1):
        text = lines[n - 1]
        row = f"{n}: {text}"
        size += len(row) + 1
        if size > MAX_READ_CHARS:
            if not out:
                return _error(f"a linha {n} de {rel} é grande demais para ler.", f"Não deu para ler {rel}: linha enorme")
            break
        out.append(row)
        end = n
    if not lines:
        return Outcome(f"{rel} está vazio.", f"Leu {rel} · vazio")
    if (seen := SEEN.get()) is not None:
        before = seen.get(rel, ("", set()))
        seen[rel] = (f["hash"], (before[1] if before[0] == f["hash"] else set()) | set(range(start, end + 1)))
    rest = f"\n(tem mais: o arquivo vai até a linha {len(lines)}; continue com inicio={end + 1})" if end < len(lines) else ""
    part = "" if start == 1 and end == len(lines) else f" {start} a {end}"
    return Outcome(f"{rel}, linhas {start} a {end} de {len(lines)}:\n" + "\n".join(out) + rest,
                   f"Leu {rel} · {'linhas' + part if part else str(len(lines)) + ' linhas'}", untrusted=True, file=(folder, rel, f["hash"]))


def _search(folder: str, sub: str, text: str, whole: bool) -> tuple[list[str], int, bool]:
    flags = 0 if any(c.isupper() for c in text) else re.I
    word = re.escape(text)
    rx = re.compile(rf"(?<!\w){word}(?!\w)" if whole else word, flags)
    defines = re.compile(DEFINES.format(word), flags) if re.fullmatch(r"[\w$]+", text) else None
    hits, files, until = [], 0, time.monotonic() + SEARCH_SECONDS
    cut = False
    for rel, p in _files(folder, sub):
        if time.monotonic() > until:
            cut = True
            break
        if is_secret(rel) or os.path.getsize(p) > wr.MAX_READ:
            continue
        with open(p, "rb") as f:
            data = f.read()
        if wr.is_binary(data):
            continue
        found = False
        for n, line in enumerate(data.decode("utf-8", "replace").splitlines(), 1):
            if (m := rx.search(line)):
                found = True
                begin = max(0, m.start() - MAX_LINE // 2)
                hits.append((0 if defines and defines.search(line) else 1, f"{rel}:{n}: {line[begin:begin + MAX_LINE].strip()}"))
        files += found
        if len(hits) > 5000:
            cut = True
            break
    hits.sort(key=lambda h: h[0])  # where it is defined comes first; the rest in the order of the files
    return [h[1] + ("   [definição]" if h[0] == 0 else "") for h in hits], files, cut


async def search_code(args: dict) -> Outcome:
    folder = await _folder()
    text = str(args.get("texto") or args.get("query") or "").strip()
    if len(text) < 2 or "\n" in text:
        return _error("informe em 'texto' o que procurar (uma linha, 2 letras ou mais).", "Busca vazia")
    sub = _rel(folder, args.get("pasta") or args.get("path"))
    if not wr.safe_path(folder, sub).exists():
        return _error(f"{sub} não existe.", f"Não achou {sub}")
    hits, files, cut = await asyncio.to_thread(_search, folder, sub, text[:200], args.get("palavra_inteira") is True)
    late = "\n(a busca parou antes de ver o projeto todo: procure numa pasta)" if cut else ""
    if not hits:
        return Outcome(f"Nada no projeto com \"{text}\".{late}", f'Procurou "{text}" · nada encontrado')
    out, size = [], 0
    for h in hits[:MAX_HITS]:
        size += len(h) + 1
        if size > MAX_CHARS:
            break
        out.append(h)
    more = f"\n(mostrando {len(out)} de {len(hits)}{'+' if cut else ''} resultados)" if len(out) < len(hits) else ""
    return Outcome("\n".join(out) + more + late, f'Procurou "{text}" · {len(hits)} em {files} arquivo{"s" if files != 1 else ""}', untrusted=True)


async def _git(folder: str, args: list[str], limit: int = MAX_CHARS) -> tuple[int, str]:
    from github import run_git
    # A repository's own configuration can name programs for Git to run while it "only reads": none here.
    return await run_git(["-c", "core.fsmonitor=false", "-c", "core.quotePath=false", *args], str(wr.project_root(folder)), timeout=30, limit=limit)


async def _repo(folder: str) -> bool:
    return (wr.project_root(folder) / ".git").is_dir()


async def git_status(args: dict) -> Outcome:
    folder = await _folder()
    if not await _repo(folder):
        return Outcome("Este projeto não usa Git.", "Projeto sem Git")
    code, out = await _git(folder, ["status", "--porcelain=v1", "--branch", "--untracked-files=all"])
    if code != 0:
        return _error(f"o Git falhou: {out[-400:]}", "Git falhou")
    head, *changes = [ln for ln in out.splitlines() if ln.strip()] or ["##"]
    _, last = await _git(folder, ["log", "-5", "--format=%h %ad %s", "--date=short"])
    body = "\n".join(changes[:MAX_LIST]) or "Nada mudou desde o último commit."
    return Outcome(f"Ramo: {head[2:].strip()}\nMudanças ainda sem commit:\n{body}\n\nÚltimos commits:\n{last.strip()}",
                   f"Olhou o Git · {len(changes)} mudança{'s' if len(changes) != 1 else ''}", untrusted=True)


async def git_diff(args: dict) -> Outcome:
    folder = await _folder()
    if not await _repo(folder):
        return Outcome("Este projeto não usa Git.", "Projeto sem Git")
    rel = _rel(folder, args.get("caminho") or args.get("path"))
    if rel and is_secret(rel):
        return _error(f"{rel} guarda chaves e senhas, então o app não envia o conteúdo para o modelo.", f"Não abriu {rel}: guarda segredos")
    wr.safe_path(folder, rel)
    has_head = (await _git(folder, ["rev-parse", "--verify", "-q", "HEAD"]))[0] == 0
    paths = [rel or ".", *(f":(exclude,glob)**/{p}" for p in SECRETS)]
    code, out = await _git(folder, ["diff", "--no-ext-diff", "--no-textconv", "--no-color", *(["HEAD"] if has_head else ["--cached"]), "--", *paths], limit=400_000)
    if code != 0:
        return _error(f"o Git falhou: {out[-400:]}", "Git falhou")
    if not out.strip():
        return Outcome("Nenhuma diferença nos arquivos que o Git acompanha (arquivo novo só aparece no git_status).", "Sem diferenças")
    cut = f"\n(cortado: peça um arquivo em 'caminho'; faltaram {len(out) - MAX_CHARS} caracteres)" if len(out) > MAX_CHARS else ""
    n = len(re.findall(r"^diff --git ", out, re.M))
    return Outcome(out[:MAX_CHARS] + cut, f"Olhou as diferenças{' de ' + rel if rel else ''} · {n} arquivo{'s' if n != 1 else ''}", untrusted=True)


def _guard(run):
    async def safe(args: dict) -> Outcome:
        try:
            return await run(args)
        except HTTPException as e:
            return _error(f"{e.detail}.", str(e.detail))
    return safe


def _add(name: str, label: str, description: str, props: dict, required: list[str], run):
    REGISTRY[name] = Tool(name, label, description, {"type": "object", "properties": props, "required": required}, _guard(run))


_FOLDER = {"type": "string", "description": "Só dentro desta pasta (opcional)"}
_add("list_files", "Ver os arquivos do projeto", "Lista os arquivos do projeto, com o tamanho. Não mostra o conteúdo.", {"pasta": _FOLDER}, [], list_files)
_add("read_file", "Ler arquivos do projeto", f"Lê um arquivo do projeto, com o número de cada linha. Traz {PAGE} linhas por vez; para outro trecho, use inicio e linhas.",
     {"caminho": {"type": "string", "description": "Caminho a partir da raiz do projeto, ex.: src/app.py"},
      "inicio": {"type": "integer", "description": "Primeira linha (padrão 1)"},
      "linhas": {"type": "integer", "description": f"Quantas linhas (padrão {PAGE}, até {MAX_PAGE})"}}, ["caminho"], read_file)
_add("search_code", "Procurar no projeto", "Procura um texto ou nome de função em todos os arquivos do projeto e devolve arquivo:linha. A linha onde o nome é definido vem primeiro, marcada [definição].",
     {"texto": {"type": "string", "description": "O texto exato a procurar"},
      "pasta": _FOLDER,
      "palavra_inteira": {"type": "boolean", "description": "true para achar só o nome inteiro"}}, ["texto"], search_code)
_add("git_status", "Estado do Git", "Mostra o ramo, os arquivos mudados e ainda sem commit, e os últimos commits do projeto.", {}, [], git_status)
_add("git_diff", "Diferenças do Git", "Mostra linha por linha o que mudou desde o último commit, no projeto todo ou num arquivo.",
     {"caminho": {"type": "string", "description": "Só deste arquivo ou pasta (opcional)"}}, [], git_diff)
