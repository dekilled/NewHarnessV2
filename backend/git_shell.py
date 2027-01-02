"""Git by command: typed by him in the terminal, or by Emma with run_command (Dupla and Full).

What each command may do is decided here, by its words, before anything runs:
- look   (status, log, diff…): runs;
- local  (commit, a branch, stash, merge…): stays in the project, and Git can take it back: runs;
- bring  (fetch, pull): brings from GitHub: runs for him and for her in Full; in Dupla she asks;
- send   (push): always asks;
- danger (discards work, or rewrites what was done): always asks, with the reason in red;
- what doesn't work here is refused saying what to do instead.
It runs with the app's own Git (github.run_git: no hooks, no editor), and the GitHub token goes along only when
everything in sight points to github.com. Nothing that makes Git run another program is accepted.
"""
import re
import shlex
import time
from pathlib import Path
from typing import NamedTuple, Optional

from fastapi import HTTPException

import workspace_runtime as wr
from core import Project, in_background
from project_tools import is_secret

LOOK = {"status", "log", "diff", "show", "ls-files", "blame", "annotate", "shortlog", "describe", "rev-parse", "rev-list", "grep", "merge-base", "ls-tree", "show-ref",
        "for-each-ref", "name-rev", "whatchanged", "count-objects", "check-ignore", "range-diff", "cherry", "show-branch", "cat-file", "version", "help"}
LOCAL = {"init", "add", "commit", "switch", "checkout", "branch", "tag", "stash", "merge", "cherry-pick", "revert", "mv", "restore", "reset", "remote", "config", "rm", "clean", "rebase", "reflog", "gc"}
BRING = {"fetch", "pull", "ls-remote"}
MOVES = {"switch", "checkout", "merge", "pull", "cherry-pick", "revert", "stash", "restore", "reset", "rebase", "rm", "mv", "clean"}  # may change the files
CAN = "status, log, diff, add, commit, switch, checkout, branch, merge, stash, revert, tag, fetch, pull e push"
INSTEAD = {
    "clone": "Use \"Clonar repositório como projeto\", no cartão do GitHub: ele vira um projeto do app, e dá para escolher o ramo",
    "submodule": "Os submódulos não são suportados aqui. Clone o outro repositório como um projeto à parte",
    "worktree": "Para ter dois ramos lado a lado, clone o repositório de novo escolhendo o outro ramo",
    "am": "Use git cherry-pick, ou peça à Emma para aplicar a mudança nos arquivos", "apply": "Peça à Emma para aplicar a mudança nos arquivos",
    "difftool": "Use git diff", "mergetool": "Abra o arquivo em conflito, escolha o que fica e rode git add nele",
}
# Options that run a program, or take Git out of the project. Git accepts them shortened ("--upl"), so the start counts.
NEVER = ("--upload-pack", "--receive-pack", "--exec", "--exec-path", "--open-files-in-pager", "--output", "--output-directory", "--template", "--separate-git-dir", "--git-dir", "--work-tree",
         "--gpg-sign", "--local-user", "--config", "--config-env", "--recurse-submodules", "--recurse-submodules-default", "--server-option", "--ext-diff", "--no-index", "--file", "--pathspec-from-file", "--attr-source")
MAY = {"--local"}  # whole words that only look like the start of one of them
EDITOR = {"--interactive", "--patch", "--edit", "--edit-description"}


class Plan(NamedTuple):
    level: str = ""   # look | local | bring | send | danger
    why: str = ""     # of a danger
    no: str = ""      # refused: the reason, and what to do
    args: tuple = ()

    @property
    def sub(self) -> str:
        return self.args[0] if self.args else ""


def is_git(command: str) -> bool:
    return bool(re.match(r"\s*git(?:\s|$)", command or ""))


def _has(args: list[str], *names: str) -> bool:
    """One of these options is there: whole ("--force"), shortened ("--forc") or among short ones together ("-fd")."""
    for a in args:
        if a == "--":
            return False
        for n in names:
            if n.startswith("--"):
                word = a.split("=", 1)[0]
                if word == n or (len(word) > 4 and n.startswith(word)):
                    return True
            elif re.match(r"-[A-Za-z0-9]", a) and n[1] in re.match(r"-([A-Za-z0-9]+)", a).group(1):
                return True
    return False


def _words(args: list[str]) -> list[str]:
    return [a for a in args if not a.startswith("-")]


def plan(command: str, here: Optional[Path] = None) -> Plan:
    """What this git command is, by its words and, for "checkout x", by there being a file x."""
    try:
        lex = shlex.shlex(command.strip(), posix=True, punctuation_chars=True)
        lex.whitespace_split, lex.commenters = True, ""
        parts = list(lex)
    except ValueError as e:
        return Plan(no=f"O comando está incompleto ({e}): confira as aspas")
    if any(re.fullmatch(r"[();<>|&]+", x) for x in parts):
        return Plan(no="Aqui vai um comando por vez, sem &&, | ou >. Rode cada um separado (texto com esses sinais vai entre aspas)")
    args = parts[1:]
    while args and args[0] in ("--no-pager", "-P"):
        args = args[1:]
    if args and args[0] == "--version":
        args = ["version"]
    if not args:
        return Plan(no=f"Diga o que o Git deve fazer, por exemplo git status. Dá para usar: {CAN}")
    sub, rest = args[0], args[1:]
    if sub.startswith("-"):
        return Plan(no=f"Opções antes do comando (como {sub}) não valem aqui: comece pelo comando, como em git status. O app já roda na pasta do projeto")
    if sub not in LOOK | LOCAL | BRING | {"push"}:
        return Plan(no=f"{INSTEAD.get(sub, f'git {sub} não funciona por aqui')}. Dá para usar: {CAN}")
    opts = rest[:rest.index("--")] if "--" in rest else rest
    for a in opts:
        word = a.split("=", 1)[0]
        if word.startswith("--") and len(word) > 4 and word not in MAY and any(n == word or n.startswith(word) for n in NEVER):
            return Plan(no=f"A opção {word} faz o Git rodar outro programa ou sair da pasta do projeto, e isso não vale aqui. Rode sem ela")
        if re.match(r"-[A-Za-z].*(?:\.\./|/\.\.|[=A-Za-z]/|~/)", a) and a[1] not in "mSGL":
            return Plan(no=f"Caminho fora da pasta do projeto: {a}. Use um caminho de dentro dele")
    if _has(opts, *EDITOR) or (sub in ("add", "checkout", "restore", "reset", "stash", "commit") and _has(opts, "-p")) or (sub in ("add", "rebase", "clean") and _has(opts, "-i")):
        return Plan(no="Isso abre uma tela de perguntas, que aqui não existe. Diga os arquivos no próprio comando, como em git add arquivo.txt")
    if sub == "grep" and _has(opts, "-O", "-f") or sub == "blame" and _has(opts, "-S") and any(a.startswith("-S") for a in opts):
        return Plan(no="Essa opção não vale aqui. Rode sem ela")
    level, why = _level(sub, rest, opts, here)
    if level == "no":
        return Plan(no=why)
    return Plan(level, why, "", (sub, *rest))


def _level(sub: str, rest: list[str], opts: list[str], here: Optional[Path]) -> tuple[str, str]:
    names = _words(rest)
    is_file = lambda x: x == "." or bool(re.search(r"[*?\[]|^:", x)) or bool(here and (here / x).exists())  # noqa: E731
    first = names[0] if names else ""
    lost = "descarta mudanças que ainda não estão em um commit"
    old = "reescreve o histórico do projeto"
    if sub in LOOK:
        return "look", ""
    if sub == "push":
        if _has(opts, "--force", "--force-with-lease", "--force-if-includes", "--mirror", "--delete", "--prune", "-f", "-d") or any(x.startswith((":", "+")) for x in names):
            return "danger", "reescreve ou apaga coisas que já estão no GitHub"
        return "send", ""
    if sub == "ls-remote":
        return "bring", ""
    if sub == "fetch":
        if _has(opts, "--force", "-f", "--update-head-ok", "-u") or any(x.startswith("+") for x in names[1:]):
            return "danger", old
        return "bring", ""
    if sub == "pull":
        return ("danger", old) if _has(opts, "--rebase", "-r", "--force", "-f") and "--rebase=false" not in opts else ("bring", "")
    if sub == "commit":
        if _has(opts, "--amend"):
            return "danger", "troca o último commit por outro"
        if not _has(opts, "-m", "--message", "-F", "--no-edit", "-C", "--reuse-message", "--fixup", "--dry-run"):
            return "no", "Diga a mensagem no próprio comando: git commit -m \"o que mudou\""
        return "local", ""
    if sub == "reset":
        if _has(opts, "--hard", "--merge", "--keep"):
            return "danger", lost
        return ("local", "") if "--" in rest or not first or first == "HEAD" or is_file(first) else ("danger", old)
    if sub == "checkout":
        if _has(opts, "--force", "-f", "--ours", "--theirs", "--merge") or "--" in rest or (not _has(opts, "-b", "-B", "--orphan") and (len(names) > 1 or (first and is_file(first)))):
            return "danger", lost
        return ("danger", "troca um ramo que já existe por outro") if _has(opts, "-B") else ("local", "")
    if sub == "switch":
        if _has(opts, "--force", "-f", "--discard-changes"):
            return "danger", lost
        return ("danger", "troca um ramo que já existe por outro") if _has(opts, "-C", "--force-create") else ("local", "")
    if sub == "restore":
        return ("local", "") if _has(opts, "--staged", "-S") and not _has(opts, "--worktree", "-W") else ("danger", lost)
    if sub == "branch":
        if _has(opts, "-D", "-d", "--delete"):
            return "danger", "apaga um ramo"
        if _has(opts, "-M", "-C", "-f", "--force"):
            return "danger", "troca um ramo que já existe por outro"
        return ("local", "") if names and not _has(opts, "--list", "-l", "--contains", "--merged", "--no-merged", "--points-at") or _has(opts, "--unset-upstream", "-u", "--set-upstream-to", "-m", "--move") else ("look", "")
    if sub == "tag":
        if _has(opts, "-d", "--delete", "-f", "--force"):
            return "danger", "apaga ou troca uma etiqueta"
        if _has(opts, "-s", "-u", "--sign") or (_has(opts, "-a", "--annotate") and not _has(opts, "-m", "--message")):
            return "no", "Diga a mensagem no próprio comando: git tag -a nome -m \"mensagem\" (assinar com chave não funciona aqui)"
        return ("local", "") if names and not _has(opts, "-l", "--list", "--contains", "--points-at", "--merged") else ("look", "")
    if sub == "stash":
        if first in ("drop", "clear"):
            return "danger", "apaga mudanças que estavam guardadas"
        return ("look", "") if first in ("list", "show") else ("local", "")
    if sub in ("merge", "cherry-pick", "revert"):
        return ("danger", lost) if _has(opts, "--abort", "--quit") else ("local", "")
    if sub == "rebase":
        return ("no", "git rebase com -x roda outros programas, e isso não vale aqui. Rode sem ele") if _has(opts, "-x") else ("danger", old)
    if sub == "mv":
        return ("danger", "pode gravar por cima de um arquivo") if _has(opts, "-f", "--force") else ("local", "")
    if sub == "rm":
        return ("local", "") if _has(opts, "--cached") or _has(opts, "--dry-run", "-n") else ("danger", "apaga arquivos do projeto")
    if sub == "clean":
        return ("look", "") if _has(opts, "--dry-run", "-n") else ("danger", "apaga arquivos que não estão em nenhum commit, sem volta")
    if sub == "reflog":
        return ("danger", "apaga o registro que permite recuperar trabalho") if first in ("expire", "delete", "drop") else ("look", "")
    if sub == "gc":
        return ("danger", "apaga de vez commits que não estão em nenhum ramo") if _has(opts, "--prune") else ("local", "")
    if sub == "remote":
        if first in ("remove", "rm"):
            return "danger", "desliga o projeto de um repositório"
        if first in ("update", "prune", "show", "set-head"):
            return "no", "Para atualizar o que veio do GitHub, use git fetch --prune; para ver os endereços, git remote -v"
        return ("local", "") if first in ("add", "set-url", "rename", "set-branches") else ("look", "")
    if sub == "config":
        if _has(opts, "--get", "--list", "-l", "--get-all", "--get-regexp") or first in ("get", "list") or (len(names) == 1 and not _has(opts, "--unset")):
            return "look", ""
        key = names[1] if first in ("set", "unset") and len(names) > 1 else first
        if re.fullmatch(r"(?i)user\.(?:name|email)|pull\.(?:ff|rebase)|init\.defaultbranch|merge\.conflictstyle", key) and not _has(opts, "--global", "--system", "--edit", "-e", "--worktree"):
            return "local", ""
        return "no", "Por aqui dá para mudar user.name, user.email, pull.ff e pull.rebase, só neste projeto. Outras configurações do Git podem rodar programas"
    return "local", ""


def outside(folder: str, args: tuple, sub: str = "") -> str:
    """A path of the command that leaves the project, or ""."""
    base, here = wr.project_root(folder), wr.safe_path(folder, sub)
    message = False
    for a in args[1:]:
        if message:  # what comes after -m is text
            message = False
            continue
        if re.fullmatch(r"-[a-z]*m|--message", a) and args[0] in ("commit", "tag", "merge", "stash"):
            message = True
            continue
        if a.startswith(("--message=", "-m", "--author=", "--grep=", "--date=", "--since=", "--until=", "--format=", "--pretty=")) or "://" in a:
            continue
        a = a.partition("=")[2] if a.startswith("-") else a
        if a.startswith(("/", "~")) or re.search(r"(?:^|/)\.\.(?:/|$)", a):
            t = (here / a).resolve()
            if a.startswith("~") or (t != base and base not in t.parents):
                return a
    return ""


def _foreign(args: tuple) -> bool:
    """Some address in the command isn't GitHub's: the token stays home."""
    from github import HOST  # noqa: PLC0415 (github imports what imports this)
    return any(("://" in a or "::" in a) and not a.startswith(HOST + "/") for a in args)


async def _token_for(p: Project, pl: Plan) -> str:
    import git_tools  # noqa: PLC0415
    from github import HOST, _cfg  # noqa: PLC0415
    from core import dec  # noqa: PLC0415
    _, urls = await git_tools._git(p, "config", "--local", "--get-regexp", r"^remote\..*\.url$")
    remotes = [x.split(" ", 1)[1].strip() for x in urls.splitlines() if " " in x]
    _, follows = await git_tools._git(p, "config", "--local", "--get-regexp", r"^(branch\..*\.(remote|pushremote)|remote\.pushdefault)$")
    remotes += [x for x in (y.rsplit(" ", 1)[-1] for y in follows.splitlines()) if ":" in x or "/" in x]  # an address in place of a name
    _, names = await git_tools._git(p, "config", "--local", "--name-only", "--list")
    if (odd := [x for x in names.split() if git_tools.ODD.match(x)]):
        raise git_tools.Refused(f"A configuração deste repositório desvia o endereço ou roda programas ({', '.join(odd[:4])}). Apague essas linhas do arquivo .git/config e tente de novo")
    if _foreign(pl.args) or any(not u.startswith(HOST + "/") for u in remotes):
        return ""
    cfg = await _cfg()
    return dec(cfg["token"]) if cfg else ""


def _help(out: str, pl: Plan, token: str) -> str:
    """What to do about the usual failures, after Git's own words."""
    if re.search(r"would be overwritten|local changes|commit your changes or stash", out, re.I):
        return "Há mudanças sem commit no caminho. Guarde com git commit -a -m \"mensagem\", ou com git stash e depois git stash pop"
    if re.search(r"could not read (?:Username|Password)|Authentication failed|terminal prompts disabled|Permission denied \(publickey\)", out, re.I):
        return "O GitHub recusou o token: troque em Ajustes → GitHub" if token else "O app só entra sozinho em endereços https://github.com/…, com o GitHub conectado em Ajustes → GitHub"
    if re.search(r"non-fast-forward|fetch first|\[rejected\]", out):
        return "O GitHub tem commits que não estão aqui. Rode git pull e envie de novo"
    if re.search(r"Not possible to fast-forward|divergent branches", out):
        return "Este ramo e o do GitHub seguiram caminhos diferentes. Para juntar os dois: git pull --no-rebase"
    if re.search(r"has no upstream branch", out):
        return "Este ramo ainda não está no GitHub. Rode git push -u origin HEAD"
    if re.search(r"CONFLICT|fix conflicts", out):
        return "Os dois lados mexeram no mesmo trecho. Conserte os arquivos citados e rode git add neles e git commit --no-edit; para desistir, git merge --abort"
    if re.search(r"did not match any file|invalid reference|couldn't find remote ref|unknown revision", out):
        return "Esse nome não existe aqui. Veja os ramos com git branch -a, ou traga os novos com git fetch"
    if re.search(r"workflow.*scope|403|Write access", out, re.I | re.S) and pl.sub == "push":
        return "O token não pode escrever neste repositório: ajuste em Ajustes → GitHub"
    return ""


async def keys_in(p: Project, pl: Plan) -> list[str]:
    """Files of keys and passwords that a wide add would put in the commit."""
    import git_tools  # noqa: PLC0415
    wide = pl.sub == "add" and (_has(list(pl.args[1:]), "-A", "--all") or any(not x.startswith("-") for x in pl.args[1:]))
    if not wide or not git_tools._is_repo(p):
        return []
    code, out = await git_tools._git(p, "add", "--dry-run", *pl.args[1:])
    return [x for x in re.findall(r"^add '(.+)'$", out, re.M) if is_secret(x)] if code == 0 else []


async def run(p: Project, pl: Plan, sub: str = "") -> dict:
    """The command, as wr.run_command tells it."""
    import git_tools  # noqa: PLC0415
    from github import _cfg, run_git  # noqa: PLC0415
    from rag import index_project  # noqa: PLC0415
    here, root = wr.work_dir(p.folder, sub), wr.project_root(p.folder)
    if (bad := outside(p.folder, pl.args, sub)):
        return wr.refused(f"Caminho fora da pasta do projeto: {bad}. Use um caminho de dentro dele")
    if pl.sub not in ("init", "version", "help") and not (root / ".git").is_dir():
        return wr.refused("Este projeto ainda não usa Git. Comece com git init, ou clone um repositório pelo cartão do GitHub")
    if (keys := await keys_in(p, pl)):
        return wr.refused(f"Isso poria chaves ou senhas no commit ({', '.join(keys[:3])}). Escreva esses nomes no arquivo .gitignore e rode de novo")
    started = time.monotonic()
    token = ""
    if pl.level in ("bring", "send") or pl.sub in ("push", "fetch", "pull"):
        try:
            token = await _token_for(p, pl)
        except (git_tools.Refused, HTTPException) as e:
            return wr.refused(str(getattr(e, "detail", "") or e))
    cfg = await _cfg() or {}
    safe = ["core.fsmonitor=false", "core.quotePath=false", "core.editor=true", "sequence.editor=true", "core.pager=cat", "commit.gpgsign=false", "tag.gpgsign=false", "submodule.recurse=false",
            "fetch.recurseSubmodules=false", "gc.auto=0", "init.defaultBranch=main", "color.ui=false", "advice.detachedHead=false"]
    for key, value in (("user.name", cfg.get("name") or "LUMNA"), ("user.email", cfg.get("email") or "lumna@localhost")):
        if (await git_tools._git(p, "config", "--local", "--get", key))[0] != 0 if (root / ".git").is_dir() else True:
            safe.append(f"{key}={value}")
    args = list(pl.args)
    if pl.sub in ("log", "diff", "show", "whatchanged"):
        args[1:1] = ["--no-ext-diff"]
    code, out = await run_git([x for s in safe for x in ("-c", s)] + args, str(here), token, timeout=600 if token or pl.level in ("bring", "send") else 120, limit=200_000)
    if pl.level != "look":
        wr.own_tree(root if pl.sub in MOVES else root / ".git")
        if pl.sub in MOVES and code == 0:
            in_background(index_project(p))
    hint = _help(out, pl, token) if code else ""
    return {"ok": code == 0, "moved": pl.sub in MOVES and pl.level != "look" and (code == 0 or "CONFLICT" in out), "denied": False, "reason": "Timeout" if code == 124 else "", "exit_code": None if code == 124 else code, "stdout": out if code == 0 else "",
            "stderr": "" if code == 0 else out.rstrip() + (f"\n\nO que fazer: {hint}." if hint else ""), "duration_ms": int((time.monotonic() - started) * 1000)}
