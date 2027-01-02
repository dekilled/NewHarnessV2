"""Emma's hands on Git and GitHub: commit, branch, pull, push, a new private repository, a repository secret,
and following a GitHub Actions build until it ends, with its error or its APK.

An Android app is built there and not on the phone: the tools Google publishes for that (aapt2) come for
Intel Linux, and a build wants more memory than the phone has to spare.

What only happens in the project (commit, a new branch) runs by itself; what goes out to GitHub, or brings
something in, always asks. The token never reaches her, a command or an address that isn't GitHub's; a secret's
value is drawn here and neither she nor the conversation sees it (he does, in Config → GitHub).
"""
import asyncio
import base64
import os
import re
import secrets as randomness
import time
from typing import Optional

import httpx
from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel, Field

import app_update
import shell_tools
import workspace_runtime as wr
from core import Project, audit, db, dec, enc, in_background, now_iso, oid
from github import GH, HOST, REPO_RE, _cfg, _repo_project, _token, branches_of, run_git
from project_tools import is_secret
from rag import index_project
from tools import Ask, Outcome, Tool

NAMES = ("git_commit", "git_branch", "git_pull", "git_push", "github_repo", "github_secret", "github_build")
POLL = float(os.environ.get("LUMNA_CI_POLL", "10"))
APPEAR, LONGEST = 6 * POLL, 180 * POLL  # a build takes a moment to show up; half an hour is enough for any
HEAVY = re.compile(r"(?:^|/)(?:node_modules|\.venv|venv|__pycache__|\.gradle|\.cache)(?:/|$)")
# Settings of a repository that could send the token elsewhere or run a program with it.
ODD = re.compile(r"^(?:url\..*|http\..*|include.*|core\.(?:sshcommand|gitproxy|askpass|worktree)|remote\..*\.(?:pushurl|proxy|vcs|receivepack|uploadpack)|credential\..*)$", re.I)
PERMISSIONS = {"contents": "Contents (read and write)", "administration": "Administration (read and write)", "secrets": "Secrets (read and write)",
               "workflows": "Workflows (read and write)", "actions": "Actions (read and write)", "metadata": "Metadata (read)"}
CONNECT = "O GitHub não está conectado, ou o token não serve: ele resolve em Configurações → GitHub, com o link que já abre o token certo."

RULES = """GIT E GITHUB: git_status e git_diff olham; git_commit guarda um ponto; git_branch cria ou troca de ramo, e traz do GitHub um que ainda não está aqui (ramos mostra quais existem lá); git_push envia; git_pull traz; github_repo cria um repositório privado (ou liga um que já existe); github_secret cria um segredo do repositório; github_build acompanha o build do GitHub Actions até o fim e devolve o erro ou o APK.
- O que envia ou cria no GitHub pergunta a ele sozinho: chame a ferramenta em vez de passar o passo a passo para ele fazer à mão.
- APK ou build de Android não sai neste aparelho (a ferramenta oficial que monta o APK não existe para este processador). O caminho: um workflow em .github/workflows que gera o APK e publica em Releases ou como artifact, github_repo, github_secret se o workflow usa uma chave, git_push e github_build. Se o build falhar, leia o erro, conserte, envie e acompanhe de novo, até o APK sair; o botão de instalar vai sozinho com a resposta.
- Assinatura do APK: sempre a mesma chave, senão a versão nova não instala por cima. Nunca escreva chave ou senha em arquivo do projeto."""


class Refused(Exception):
    """GitHub, or the app, said no: the reason for her and for him."""


def _why(r: httpx.Response) -> str:
    try:
        body = r.json()
        said = str(body.get("message") or "")
        said += "".join(f"; {e.get('message') or e.get('code') or ''}" if isinstance(e, dict) else f"; {e}" for e in body.get("errors") or [])
    except (ValueError, AttributeError):
        said = ""
    if r.status_code == 401:
        return f"o token do GitHub venceu ou foi trocado. {CONNECT}"
    if r.status_code in (403, 404) and "rate limit" not in said.lower():
        need = [PERMISSIONS.get(x.split("=")[0].strip(), x.strip()) for x in re.split(r"[;,]", r.headers.get("x-accepted-github-permissions", "")) if x.strip()]
        need = [x for x in dict.fromkeys(need) if x != PERMISSIONS["metadata"]]
        return f"o GitHub respondeu {r.status_code} ({said or 'sem acesso'}). " + (f"Falta ao token a permissão {' ou '.join(need)}, ou o acesso a este repositório. " if need else "Pode faltar permissão ou acesso a este repositório no token. ") + "Ele ajusta em Configurações → GitHub."
    return f"o GitHub respondeu {r.status_code}: {said[:300] or 'sem explicação'}"


async def _ask_github(method: str, path: str, **kw) -> httpx.Response:
    try:
        token, _ = await _token()
    except HTTPException:
        raise Refused(CONNECT)
    try:
        async with httpx.AsyncClient(timeout=30) as c:
            r = await c.request(method, GH + path, headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}, **kw)
    except httpx.HTTPError as e:
        raise Refused(f"o GitHub não respondeu ({e.__class__.__name__}): pode ser a internet")
    return r


async def _gh(method: str, path: str, **kw) -> dict:
    r = await _ask_github(method, path, **kw)
    if r.status_code >= 400:
        raise Refused(_why(r))
    return r.json() if r.content else {}


# ---------- the repository on the disk ----------
async def _git(p: Project, *args: str, token: str = "", timeout: int = 60, limit: int = 20_000) -> tuple[int, str]:
    return await run_git(["-c", "core.fsmonitor=false", "-c", "core.quotePath=false", *args], str(wr.project_root(p.folder)), token, timeout=timeout, limit=limit)


def _is_repo(p: Project) -> bool:
    return (wr.project_root(p.folder) / ".git").is_dir()


async def _need_repo(p: Project):
    if not _is_repo(p):
        raise Refused("este projeto ainda não usa Git. git_commit começa o Git nele; github_repo cria o repositório")


async def _ok(p: Project, *args: str, **kw) -> str:
    code, out = await _git(p, *args, **kw)
    if code != 0:
        raise Refused(f"o Git falhou: {out[-600:].strip()}")
    return out


async def _branch(p: Project) -> str:
    code, out = await _git(p, "symbolic-ref", "--short", "-q", "HEAD")
    if code != 0 or not out.strip():
        raise Refused("o projeto não está em um ramo; troque para um com git_branch")
    return out.strip()


async def _head(p: Project) -> str:
    code, out = await _git(p, "rev-parse", "--verify", "-q", "HEAD")
    return out.strip() if code == 0 else ""


async def _waiting(p: Project) -> tuple[list[str], list[str]]:
    """What a commit would take, and what it must leave out (keys, installed packages)."""
    out = await _ok(p, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames", limit=4_000_000)
    paths = [x[3:] for x in out.split("\0") if len(x) > 3]
    left = [x for x in paths if is_secret(x) or HEAVY.search(x)]
    return [x for x in paths if x not in set(left)], left


async def _repo_of(p: Project) -> str:
    """owner/name on GitHub, or ""."""
    if REPO_RE.match(p.git_repo or ""):
        return p.git_repo
    if not _is_repo(p):
        return ""
    _, url = await _git(p, "config", "--get", "remote.origin.url")
    m = re.match(r"(?:https://github\.com/|git@github\.com:)([\w.-]+/[\w.-]+?)(?:\.git)?/?$", url.strip())
    return m.group(1) if m else ""


async def _need_github(p: Project) -> str:
    repo = await _repo_of(p)
    if not repo:
        raise Refused("este projeto ainda não está no GitHub. Crie o repositório com github_repo")
    _, names = await _git(p, "config", "--local", "--name-only", "--list")
    if (odd := [x for x in names.split() if ODD.match(x)]):
        raise Refused(f"a configuração deste repositório desvia o endereço ou roda programas ({', '.join(odd[:4])}). Por segurança o token não vai com ela; conte a ele")
    return repo


def _url(repo: str) -> str:
    return f"{HOST}/{repo}.git"


async def _commit(p: Project, message: str) -> tuple[list[str], list[str]]:
    """Everything that changed, in one commit, signed with his name: (files, left out)."""
    if not _is_repo(p):
        await _ok(p, "init", "-q", "-b", "main")
    files, left = await _waiting(p)
    if not files:
        return [], left
    heavy = {HEAVY.search(x).group(0).strip("/") for x in left if HEAVY.search(x)}
    out = [f":(exclude,literal){x}" for x in left if not HEAVY.search(x)] + [f":(exclude,glob)**/{d}/**" for d in sorted(heavy)]
    await _ok(p, "add", "--all", "--", ".", *out)
    cfg = await _cfg() or {}
    await _ok(p, "-c", f"user.name={cfg.get('name') or 'LUMNA'}", "-c", f"user.email={cfg.get('email') or 'lumna@localhost'}", "-c", "commit.gpgsign=false", "commit", "-q", "-m", message)
    wr.own_tree(wr.project_root(p.folder) / ".git")
    return files, left


async def _here(p: Project, name: str) -> bool:
    return (await _git(p, "show-ref", "--verify", "-q", f"refs/heads/{name}"))[0] == 0


async def _there(p: Project, name: str) -> Optional[bool]:
    """Whether GitHub has this branch. None: couldn't see (no internet, no token), and the project is on GitHub."""
    if not await _repo_of(p):
        return False
    try:
        return name in (await branches_of(await _need_github(p), (await _token())[0]))[0]
    except (Refused, HTTPException):
        return True if (await _git(p, "show-ref", "--verify", "-q", f"refs/remotes/origin/{name}"))[0] == 0 else None


async def _named(p: Project, name) -> str:
    name = re.sub(r"^(?:refs/remotes/)?origin/", "", str(name or "").strip())
    if not name or name.startswith("-") or (await _git(p, "check-ref-format", "--branch", name))[0] != 0:
        raise Refused("diga um nome de ramo válido")
    return name


async def _clean(p: Project):
    """Leaving a branch never takes along, or loses, what isn't in a commit."""
    files, _ = await _waiting(p)
    if files:
        raise Refused(f"há mudanças sem commit ({_list(files, 5)}). Faça um commit antes de trocar de ramo")


async def _bring(p: Project, name: str):
    """A branch that is on GitHub and not here yet: it comes, and is the one in use."""
    repo = await _need_github(p)
    token, _ = await _token()
    await _ok(p, "fetch", "-q", "--no-tags", "--no-recurse-submodules", _url(repo), f"+refs/heads/{name}:refs/remotes/origin/{name}", token=token, timeout=600)
    await _ok(p, "checkout", "-q", "--no-track", "-b", name, f"refs/remotes/origin/{name}", "--", timeout=300)
    await _git(p, "config", f"branch.{name}.remote", "origin")
    await _git(p, "config", f"branch.{name}.merge", f"refs/heads/{name}")


def _list(files: list[str], n: int = 12) -> str:
    return ", ".join(files[:n]) + (f" e mais {len(files) - n}" if len(files) > n else "")


def _left(left: list[str]) -> str:
    keys = [x for x in left if is_secret(x)]
    return (f"\nFicou de fora, por guardar chaves: {_list(keys, 5)}." if keys else "") + ("\nPacotes instalados ficaram de fora; ponha a pasta no .gitignore." if len(keys) < len(left) else "")


# ---------- a build on GitHub ----------
async def _runs(repo: str, sha: str, workflow: str = "") -> list[dict]:
    got = await _gh("GET", f"/repos/{repo}/actions/runs", params={"head_sha": sha, "per_page": 20})
    runs, seen = [], set()
    for r in got.get("workflow_runs") or []:  # the newest run of each workflow
        if r["workflow_id"] not in seen and (not workflow or workflow.lower() in f"{r.get('name')} {r.get('path')}".lower()):
            seen.add(r["workflow_id"])
            runs.append(r)
    return runs


async def _step(repo: str, run: dict) -> str:
    jobs = (await _gh("GET", f"/repos/{repo}/actions/runs/{run['id']}/jobs")).get("jobs") or []
    for j in jobs:
        if j["status"] == "in_progress":
            return next((s["name"] for s in j.get("steps") or [] if s["status"] == "in_progress"), j["name"])
    return "na fila"


async def _job_log(repo: str, job: dict) -> str:
    r = await _ask_github("GET", f"/repos/{repo}/actions/jobs/{job['id']}/logs")
    if r.status_code in (301, 302, 307) and "location" in r.headers:
        async with httpx.AsyncClient(timeout=60) as c:  # another address: the token doesn't go along
            r = await c.get(r.headers["location"])
    if r.status_code >= 400:
        return "(o registro não pôde ser lido)"
    lines = [re.sub(r"^\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?", "", x) for x in r.text.splitlines()]
    # The step that failed ends in ##[error]; what comes after it is only cleaning up.
    last = max((i for i, x in enumerate(lines) if x.startswith("##[error]")), default=len(lines) - 1)
    start = max((i for i, x in enumerate(lines[:last]) if x.startswith("##[group]Run ")), default=0)
    return "\n".join(lines[start:last + 1])


async def _apk(repo: str, run: dict) -> Optional[dict]:
    """The APK this run made: in a release of this commit, or among the run's artifacts."""
    for rel in await _gh("GET", f"/repos/{repo}/releases", params={"per_page": 15}):
        mine = rel.get("target_commitish") == run["head_sha"] or (rel.get("created_at") or "") >= run["created_at"] or (rel.get("published_at") or "") >= run["created_at"]
        if mine and (a := next((a for a in rel.get("assets") or [] if a["name"].endswith(".apk")), None)):
            return {"repo": repo, "asset_id": a["id"], "name": a["name"], "size_mb": max(1, a["size"] // 1_000_000), "url": rel.get("html_url") or run["html_url"], "run": run["run_number"]}
    for a in (await _gh("GET", f"/repos/{repo}/actions/runs/{run['id']}/artifacts")).get("artifacts") or []:
        if "apk" in a["name"].lower() and not a.get("expired"):
            return {"repo": repo, "artifact_id": a["id"], "name": a["name"], "size_mb": max(1, a["size_in_bytes"] // 1_000_000), "url": run["html_url"], "run": run["run_number"]}
    return None


def make(project: Project, profile: str = "build") -> list[Tool]:
    p = project

    async def fresh():
        """The project as it is now: github_repo in this same answer may have linked it."""
        doc = await db.projects.find_one({"_id": oid(p.id)})
        p.git_repo = (doc or {}).get("git_repo") or p.git_repo

    def receipt(command: str, text: str, summary: str, began: float, ok: bool = True, kinds: tuple = ("git",), output: str = "", changed: bool = False, **more) -> Outcome:
        ms = int((time.monotonic() - began) * 1000)
        return Outcome(text, summary, status="ok" if ok else "error", untrusted=True, same="" if ok else f"{command}:{shell_tools._same(output or text)}",
                       run={"command": command, "kinds": list(kinds), "ok": ok, "exit": 0 if ok else 1, "ms": ms, "changed": changed, "output": (output or text)[-3000:], **more})

    def careful(run):
        async def safe(args: dict):
            try:
                await fresh()
                return await run(args)
            except (Refused, HTTPException) as e:
                why = str(getattr(e, "detail", "") or e)
                return Outcome(f"Erro: {why}.", f"GitHub: {why[:140]}" if "GitHub" in why else why[:140], status="error")
        return safe

    def judged(run):
        async def gate(args: dict, outside: bool):
            try:
                await fresh()
                return await run(args, outside)
            except (Refused, HTTPException) as e:
                why = str(getattr(e, "detail", "") or e)
                return Outcome(f"Erro: {why}.", why[:140], status="error")
        return gate

    def message(args: dict) -> str:
        return " ".join(str(args.get("mensagem") or args.get("message") or "").split())[:200]

    async def free(args: dict, outside: bool):
        return Ask("conteúdo de fora entrou na conversa", shown=f"git commit: {message(args)}") if outside else None

    async def commit(args: dict) -> Outcome:
        began = time.monotonic()
        if not (msg := message(args)):
            return Outcome("Erro: diga a mensagem do commit.", "Commit sem mensagem", status="error")
        files, left = await _commit(p, msg)
        if not files:
            return Outcome(f"Nada mudou desde o último commit.{_left(left)}", "Nada para guardar no Git")
        sha = (await _head(p))[:7]
        return receipt(f"git commit {sha}", f"OK: commit {sha} no ramo {await _branch(p)}, com {len(files)} arquivo(s): {_list(files)}.{_left(left)}\nEle está só neste aparelho; para o GitHub, git_push.",
                       f"Fez um commit · {len(files)} arquivo{'s' if len(files) > 1 else ''}", began)

    async def branch(args: dict) -> Outcome:
        began = time.monotonic()
        await _need_repo(p)
        if args.get("ramos"):
            names, main = await branches_of(await _need_github(p), (await _token())[0])
            return Outcome(f"Ramos no GitHub (o principal é {main or '?'}):\n" + "\n".join(f"- {x}" for x in names[:200]), f"Viu os ramos do GitHub · {len(names)}", untrusted=True)
        name = await _named(p, args.get("nome"))
        there = await _here(p, name)
        if not there and (known := await _there(p, name)):
            await _clean(p)
            await _bring(p, name)
            wr.own_tree(wr.project_root(p.folder))
            in_background(index_project(p))
            return receipt(f"git checkout {name}", f"OK: trouxe o ramo {name} do GitHub, e o projeto agora está nele. Os arquivos mudaram: leia de novo o que já tinha lido.", f"Trouxe o ramo {name} do GitHub", began, changed=True)
        if there and await _head(p) and (await _git(p, "symbolic-ref", "--short", "-q", "HEAD"))[1].strip() != name:
            await _clean(p)
        await _ok(p, "checkout", "-q", *([] if there else ["-b"]), name, *(["--"] if there else []))
        wr.own_tree(wr.project_root(p.folder))
        if not there and known is None:
            return receipt(f"git checkout {name}", f"OK: criado e em uso o ramo {name}, a partir do atual. Não deu para ver se o GitHub já tem um ramo com esse nome: conte isso a ele.", f"Criou o ramo {name}", began)
        return receipt(f"git checkout {name}", f"OK: {'agora no' if there else 'criado e em uso o'} ramo {name}.", f"{'Trocou para' if there else 'Criou'} o ramo {name}", began, changed=there)

    async def branch_gate(args: dict, outside: bool):
        await _need_repo(p)
        if args.get("ramos"):
            return None
        name = await _named(p, args.get("nome"))
        if not await _here(p, name) and await _there(p, name):
            await _clean(p)
            if profile == "full" and not outside:
                return None
            return Ask("traz um ramo do GitHub e troca os arquivos do projeto para os dele", shown=f"git checkout {name}   ({await _need_github(p)})")
        return Ask("conteúdo de fora entrou na conversa", shown=f"git checkout {name}") if outside else None

    async def pull_gate(args: dict, outside: bool):
        await _need_repo(p)
        if profile == "full" and not outside:
            await _need_github(p)
            return None
        return Ask("traz mudanças do GitHub para o projeto", shown=f"git pull {await _need_github(p)} ({await _branch(p)})")

    async def pull(args: dict) -> Outcome:
        began = time.monotonic()
        repo, name = await _need_github(p), await _branch(p)
        token, _ = await _token()
        before = await _head(p)
        code, out = await _git(p, "fetch", "--no-recurse-submodules", _url(repo), name, token=token, timeout=300)
        if code == 0:
            code, out = await _git(p, "merge", "--ff-only", "FETCH_HEAD")
        wr.own_tree(wr.project_root(p.folder))
        if code != 0:
            return receipt(f"git pull {repo}", f"Erro: não deu para trazer: {out[-800:]}", "O pull falhou", began, ok=False, output=out)
        now = await _head(p)
        what = (await _git(p, "diff", "--stat", f"{before}..{now}"))[1] if before and before != now else ""
        return receipt(f"git pull {repo}", f"OK: {'projeto atualizado' if before != now else 'já estava atualizado'}.\n{what[-3000:]}", "Trouxe do GitHub" if before != now else "Já estava atualizado com o GitHub", began, changed=before != now)

    async def push_gate(args: dict, outside: bool):
        repo = await _need_github(p)
        await _token()
        await _need_repo(p)
        files, left = await _waiting(p)
        if files and not message(args):
            raise Refused(f"há mudanças sem commit ({_list(files, 6)}). Passe \"mensagem\" para entrarem num commit junto com o envio")
        flows = wr.project_root(p.folder) / ".github" / "workflows"
        starts = flows.is_dir() and any(re.search(r"^\s*(?:-\s*)?push\b|\bon:\s*\[?[^\n]*push", f.read_text("utf-8", "replace"), re.M) for f in flows.glob("*.y*ml"))
        shown = f"git push   {repo}   (ramo {await _branch(p) if await _head(p) or _is_repo(p) else 'main'})" + (f"\n{len(files)} arquivo(s): {_list(files, 8)}" if files else "")
        return Ask("envia para o GitHub" + (", e isso pode iniciar um build lá, que gasta minutos do GitHub Actions" if starts else ""), danger=True, shown=shown)

    async def push(args: dict) -> Outcome:
        began = time.monotonic()
        repo = await _need_github(p)
        files, left = await _commit(p, message(args)) if message(args) else ([], [])
        name, sha = await _branch(p), await _head(p)
        if not sha:
            raise Refused("ainda não há nenhum commit. Passe \"mensagem\" para criar o primeiro")
        token, _ = await _token()
        code, out = await _git(p, "push", _url(repo), f"HEAD:refs/heads/{name}", token=token, timeout=600)
        if code != 0:
            hint = ""
            if "workflow" in out and "scope" in out or "workflows" in out and "permission" in out:
                hint = " Falta ao token a permissão Workflows (no token clássico, o escopo workflow); ele ajusta em Configurações → GitHub."
            elif re.search(r"non-fast-forward|fetch first|\[rejected\]", out):
                hint = " O GitHub tem commits que não estão aqui: traga com git_pull. Se o pull não juntar sozinho, envie num ramo novo com git_branch."
            elif re.search(r"403|denied|not found|Authentication", out, re.I):
                hint = " O token não pode escrever neste repositório (Contents: read and write); ele ajusta em Configurações → GitHub."
            return receipt(f"git push {repo} {name}", f"Erro: o envio falhou.{hint}\n{out[-1200:]}", "O envio ao GitHub falhou", began, ok=False, output=out)
        await _git(p, "update-ref", f"refs/remotes/origin/{name}", sha)
        await _git(p, "config", f"branch.{name}.remote", "origin")
        await _git(p, "config", f"branch.{name}.merge", f"refs/heads/{name}")
        wr.own_tree(wr.project_root(p.folder) / ".git")
        await audit("github", f"Emma enviou {sha[:7]} para {repo} ({name})", p.id)
        flows = (wr.project_root(p.folder) / ".github" / "workflows").is_dir()
        return receipt(f"git push {repo} {name}", f"OK: {sha[:7]} enviado para {repo}, ramo {name}." + (f" {len(files)} arquivo(s) no commit: {_list(files)}." if files else "") + _left(left)
                       + ("\nHá workflows neste projeto: acompanhe o build com github_build." if flows else ""), f"Enviou ao GitHub · {repo} ({name})", began)

    def repo_name(args: dict) -> str:
        return re.sub(r"[^\w.-]+", "-", str(args.get("nome") or p.folder).strip().split("/")[-1]).strip("-.")[:80] or p.folder

    async def repo_gate(args: dict, outside: bool):
        if (have := await _repo_of(p)):
            raise Refused(f"este projeto já está ligado a {have}")
        _, cfg = await _token()
        if args.get("existente") is True:
            full = str(args.get("nome") or "")
            full = full if "/" in full else f"{cfg['login']}/{repo_name(args)}"
            return Ask("liga o projeto a um repositório que já existe; nada é enviado agora", shown=full)
        return Ask("cria um repositório privado na sua conta do GitHub", shown=f"{cfg['login']}/{repo_name(args)}   (privado)")

    async def repo(args: dict) -> Outcome:
        began = time.monotonic()
        _, cfg = await _token()
        if args.get("existente") is True:
            full = str(args.get("nome") or "")
            full = full if "/" in full else f"{cfg['login']}/{repo_name(args)}"
            if not REPO_RE.match(full):
                raise Refused("diga o repositório como dono/nome")
            got = await _gh("GET", f"/repos/{full}")
            if not (got.get("permissions") or {}).get("push", True):
                raise Refused(f"o token não pode escrever em {full}")
        else:
            r = await _ask_github("POST", "/user/repos", json={"name": repo_name(args), "description": " ".join(str(args.get("descricao") or "").split())[:300], "private": True})
            if r.status_code == 422:
                raise Refused(f"já existe um repositório {repo_name(args)} na conta dele, ou o nome não serve. Pergunte se é para ligar nele (existente=true) ou use outro nome")
            if r.status_code >= 400:
                raise Refused(_why(r))
            got = r.json()
        full = got["full_name"]
        if not _is_repo(p):
            await _ok(p, "init", "-q", "-b", "main")
        if (await _git(p, "remote", "get-url", "origin"))[0] == 0:
            await _ok(p, "remote", "set-url", "origin", f"https://github.com/{full}.git")
        else:
            await _ok(p, "remote", "add", "origin", f"https://github.com/{full}.git")
        wr.own_tree(wr.project_root(p.folder) / ".git")
        await db.projects.update_one({"_id": oid(p.id)}, {"$set": {"git_repo": full}})
        p.git_repo = full
        await audit("github", f"Emma {'ligou' if args.get('existente') is True else 'criou'} o repositório {full}", p.id)
        private = "privado" if got.get("private", True) else "público"
        return receipt(f"github repo {full}", f"OK: {'ligado a' if args.get('existente') is True else 'criado'} {full} ({private}). Está {'vazio' if args.get('existente') is not True else 'como estava'}: nada foi enviado ainda; para enviar, git_push.",
                       f"{'Ligou o projeto a' if args.get('existente') is True else 'Criou o repositório'} {full}", began)

    def secret_name(args: dict) -> str:
        name = str(args.get("nome") or "").strip().upper()
        if not re.fullmatch(r"[A-Z_][A-Z0-9_]{1,80}", name) or name.startswith("GITHUB_"):
            raise Refused("o nome do segredo só pode ter letras, números e _, sem começar por número nem por GITHUB_")
        return name

    async def taken(full: str, name: str):
        r = await _ask_github("GET", f"/repos/{full}/actions/secrets/{name}")
        if r.status_code == 200:
            raise Refused(f"o segredo {name} já existe em {full}, e trocar quebraria o que depende dele. Use o que está lá")
        if r.status_code != 404:
            raise Refused(_why(r))

    async def secret_gate(args: dict, outside: bool):
        full, name = await _need_github(p), secret_name(args)
        await taken(full, name)
        return Ask("cria um segredo no repositório, com um valor sorteado pelo app. A Emma não vê o valor; você vê em Configurações → GitHub", shown=f"{name}   ({full})")

    async def secret(args: dict) -> Outcome:
        began = time.monotonic()
        full, name = await _need_github(p), secret_name(args)
        await taken(full, name)
        from nacl.public import PublicKey, SealedBox
        key = await _gh("GET", f"/repos/{full}/actions/secrets/public-key")
        value = randomness.token_urlsafe(36)
        # Kept here first: losing a signing key means the app can never be updated over the installed one.
        kept = await db.github_secrets.insert_one({"repo": full, "name": name, "value": enc(value), "created_at": now_iso(), "sent": False})
        sealed = base64.b64encode(SealedBox(PublicKey(base64.b64decode(key["key"]))).encrypt(value.encode())).decode()
        try:
            r = await _ask_github("PUT", f"/repos/{full}/actions/secrets/{name}", json={"encrypted_value": sealed, "key_id": key["key_id"]})
        except Refused:  # no answer: it may have got there, so the copy stays
            await db.github_secrets.update_one({"_id": kept.inserted_id}, {"$set": {"sent": True}})
            raise
        if r.status_code >= 400:
            await db.github_secrets.delete_many({"_id": kept.inserted_id})
            raise Refused(_why(r))
        await db.github_secrets.update_one({"_id": kept.inserted_id}, {"$set": {"sent": True}})
        await audit("github", f"Emma criou o segredo {name} em {full}", p.id)
        return receipt(f"github secret {name}", f"OK: o segredo {name} foi criado em {full}, com um valor sorteado de 48 letras. O workflow lê com secrets.{name}. Uma cópia ficou guardada em Configurações → GitHub, onde ele pode ver e anotar.",
                       f"Criou o segredo {name}", began)

    async def build_gate(args: dict, outside: bool):
        full = await _need_github(p)
        if args.get("rodar") is True:
            return Ask("inicia um build no GitHub Actions, que gasta minutos da sua conta", shown=f"{args.get('workflow') or 'workflow'}   ({full}, ramo {await _branch(p)})")
        return None

    async def build(args: dict) -> Outcome:
        began, tell = time.monotonic(), shell_tools.PROGRESS.get()
        full, sha, flow = await _need_github(p), await _head(p), str(args.get("workflow") or "").strip()
        if not sha:
            raise Refused("ainda não há nenhum commit")
        after = 0
        if args.get("rodar") is True:
            if not re.fullmatch(r"[\w.-]+\.ya?ml", flow):
                raise Refused("diga o arquivo do workflow, ex.: android.yml")
            old = await _runs(full, sha, flow)
            after = max((r["id"] for r in old), default=0)
            await _gh("POST", f"/repos/{full}/actions/workflows/{flow}/dispatches", json={"ref": await _branch(p)})
        runs: list[dict] = []
        while True:
            runs = [r for r in await _runs(full, sha, flow) if r["id"] > after]
            waited = time.monotonic() - began
            if runs and all(r["status"] == "completed" for r in runs):
                break
            if not runs and waited > APPEAR:
                raise Refused(f"nenhum build apareceu no GitHub para o commit {sha[:7]}. Veja se ele foi enviado (git_push) e se o workflow roda nesse ramo")
            if waited > LONGEST:
                return receipt(f"github build {full}", f"O build ainda não terminou depois de {shell_tools.seconds(int(waited * 1000))}. Diga isso a ele; dá para conferir depois com github_build.\n" + "\n".join(f"- {r['name']}: {r['html_url']}" for r in runs),
                               "O build ainda está rodando", began, ok=False, output="ainda rodando")
            if tell:
                tell(f"{r['name']}: {await _step(full, r)}" if (r := next((x for x in runs if x["status"] != "completed"), None)) else "esperando o GitHub começar")
            await asyncio.sleep(POLL)
        bad = [r for r in runs if r["conclusion"] not in ("success", "skipped", "neutral")]
        loose, _ = await _waiting(p)
        note = f"\nAtenção: há mudanças daqui que esse build não tem ({_list(loose, 5)})." if loose else ""
        names = ", ".join(r["name"] for r in runs)
        if bad:
            text = []
            for r in bad[:2]:
                jobs = [j for j in (await _gh("GET", f"/repos/{full}/actions/runs/{r['id']}/jobs")).get("jobs") or [] if j.get("conclusion") not in ("success", "skipped", None)]
                for j in jobs[:2]:
                    step = next((s["name"] for s in j.get("steps") or [] if s.get("conclusion") == "failure"), "")
                    text.append(f"{r['name']} → {j['name']}{f' → {step}' if step else ''} ({r['conclusion']}):\n" + shell_tools.condense(await asyncio.to_thread(shell_tools.clean, p.folder, await _job_log(full, j))))
                if not jobs:
                    text.append(f"{r['name']}: terminou como {r['conclusion']}. {r['html_url']}")
            out = "\n\n".join(text)
            return receipt(f"github build {full}", f"O build FALHOU no GitHub ({', '.join(r['name'] for r in bad)}).{note}\n\n{out}\n\nConserte, envie com git_push e acompanhe de novo.", f"O build falhou no GitHub · {shell_tools.seconds(int((time.monotonic() - began) * 1000))}",
                           began, ok=False, kinds=("build",), output=out)
        apk = None
        for r in runs:
            apk = apk or await _apk(full, r)
        said = f"OK: o build passou no GitHub ({names}), commit {sha[:7]}.{note}"
        said += f"\nAPK: {apk['name']}, {apk['size_mb']} MB. O botão de instalar vai com a sua resposta; não escreva o endereço." if apk else "\nEsse build não publicou nenhum APK."
        return receipt(f"github build {full}", said, "O build passou no GitHub" + (f" · {apk['name']}" if apk else ""), began, kinds=("build", "apk") if apk else ("build",), **({"apk": apk} if apk else {}))

    def tool(name, label, text, props, need, run, gate):
        return Tool(name, label, text, {"type": "object", "properties": props, "required": need}, careful(run), risk="act", gate=judged(gate))
    msg = {"type": "string", "description": "O que mudou, em uma linha"}
    return [
        tool("git_commit", "Fazer commit", "Guarda tudo o que mudou no projeto em um commit, só neste aparelho (começa o Git se o projeto não usa). Chaves e pacotes instalados ficam de fora.", {"mensagem": msg}, ["mensagem"], commit, free),
        tool("git_branch", "Criar ou trocar de ramo", "Troca para um ramo que já existe, aqui ou no GitHub (o que só está lá vem, e o app pergunta a ele); se não existe, cria a partir do atual.", {"nome": {"type": "string", "description": "Ex.: receitas-v2"}, "ramos": {"type": "boolean", "description": "true para só ver os ramos que existem no GitHub"}}, [], branch, branch_gate),
        tool("git_pull", "Trazer do GitHub", "Traz para o projeto os commits que estão no GitHub, sem apagar nada daqui.", {}, [], pull, pull_gate),
        tool("git_push", "Enviar ao GitHub", "Envia o ramo atual ao GitHub (o app pergunta a ele). Com \"mensagem\", faz antes o commit do que mudou. Nunca reescreve o que já está lá.", {"mensagem": {**msg, "description": "Mensagem do commit, quando há mudanças ainda sem commit"}}, [], push, push_gate),
        tool("github_repo", "Criar repositório", "Cria um repositório privado na conta dele e liga o projeto a ele (o app pergunta). Não envia nada.",
             {"nome": {"type": "string", "description": "Nome do repositório (sem ele: a pasta do projeto)"}, "descricao": {"type": "string", "description": "Uma frase"},
              "existente": {"type": "boolean", "description": "true para ligar a um repositório que já existe, em vez de criar"}}, [], repo, repo_gate),
        tool("github_secret", "Criar segredo do repositório", "Cria um segredo do GitHub Actions com um valor longo sorteado pelo app, que você não vê (ex.: a chave de assinatura do APK). Não troca um que já existe.",
             {"nome": {"type": "string", "description": "Ex.: SIGNING_SEED"}}, ["nome"], secret, secret_gate),
        tool("github_build", "Acompanhar o build", "Espera o GitHub Actions terminar o commit atual e devolve o resultado: o erro, para você consertar, ou o APK. Pode levar vários minutos.",
             {"workflow": {"type": "string", "description": "Só este workflow (ex.: android.yml); sem ele, todos"}, "rodar": {"type": "boolean", "description": "true para iniciar o workflow agora (precisa ter workflow_dispatch); depois de um git_push ele costuma começar sozinho"}}, [], build, build_gate),
    ]


# ---------- what he sees: the secrets she made, and the APK to install ----------
router = APIRouter(prefix="/api")


# ---------- his own hands on the branches (the Git card) ----------
@router.get("/projects/{pid}/git/branches")
async def branches_here(pid: str):
    p = await _repo_project(pid)
    _, out = await _git(p, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin", limit=2_000_000)
    refs = out.split()
    here = [x[11:] for x in refs if x.startswith("refs/heads/")]
    there, main, why = [x[20:] for x in refs if x.startswith("refs/remotes/origin/") and x != "refs/remotes/origin/HEAD"], "", ""
    if await _repo_of(p):
        try:
            there, main = await branches_of(await _need_github(p), (await _token())[0])
        except (Refused, HTTPException) as e:
            why = str(getattr(e, "detail", "") or e)
    return {"current": (await _git(p, "symbolic-ref", "--short", "-q", "HEAD"))[1].strip(), "here": here, "branches": list(dict.fromkeys([*here, *there])), "default": main, "offline": why}


class BranchIn(BaseModel):
    name: str = Field(min_length=1, max_length=250)
    keep: bool = False  # first a commit, only here, with what has changed


@router.post("/projects/{pid}/git/branch")
async def to_branch(pid: str, body: BranchIn, bg: BackgroundTasks):
    p = await _repo_project(pid)
    try:
        name = await _named(p, body.name)
        here = await _here(p, name)
        if not here and not await _there(p, name):
            raise Refused(f"o ramo {name} não está aqui nem no GitHub, ou não deu para ver lá agora")
        kept = (await _commit(p, "Guardado antes de trocar de ramo"))[0] if body.keep else []
        await _clean(p)
        if here:
            await _ok(p, "checkout", "-q", name, "--", timeout=300)
        else:
            await _bring(p, name)
    except Refused as e:
        raise HTTPException(400, str(e)[:1].upper() + str(e)[1:])
    wr.own_tree(wr.project_root(p.folder))
    await audit("github", f"Trocou para o ramo {name}", p.id)
    bg.add_task(index_project, p)
    return {"branch": name, "brought": not here, "kept": len(kept)}
_job: dict = {"state": "idle", "name": "", "progress": 0, "error": "", "file": None}


@router.get("/github/secrets")
async def secrets_made():
    return [{"id": str(d["_id"]), "repo": d["repo"], "name": d["name"], "created_at": d["created_at"]} for d in await db.github_secrets.find({"sent": True}).sort("created_at", -1).to_list(200)]


@router.get("/github/secrets/{xid}")
async def secret_value(xid: str):
    d = await db.github_secrets.find_one({"_id": oid(xid)})
    if not d:
        raise HTTPException(404, "Segredo não encontrado")
    await audit("github", f"Segredo {d['name']} visto")
    return {"value": dec(d["value"])}


class ApkIn(BaseModel):
    repo: str = Field(max_length=200)
    name: str = Field(max_length=200)
    size_mb: int = 0
    asset_id: Optional[int] = None
    artifact_id: Optional[int] = None


@router.post("/github/apk")
async def get_apk(body: ApkIn):
    """Brings the APK of a build to the phone; the page hands it to Android, which asks him to install."""
    if not REPO_RE.match(body.repo) or not await db.projects.find_one({"git_repo": body.repo}) or not (body.asset_id or body.artifact_id):
        raise HTTPException(400, "Este APK não é de um projeto seu")
    if _job["state"] in ("downloading", "extracting"):
        return _job
    need = body.size_mb * (1 if body.asset_id else 2) + 150
    if app_update.free_mb() < need:
        raise HTTPException(400, f"Pouco espaço livre no celular: precisa de uns {need} MB.")
    _job.update(state="downloading", name=body.name, progress=0, error="", file=None)
    in_background(app_update._download(body.repo, body.artifact_id, 0, body.size_mb, body.asset_id, f"app-{int(time.time())}", _job))
    return _job


@router.get("/github/apk")
async def apk_status():
    return _job
