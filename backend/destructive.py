"""How careful a command needs to be, in three levels (command_level):

    free    only looks, or makes something new (ls, cd, cat, mkdir, git status): runs by itself
    ask     installs, runs, changes or goes online (npm install, git commit, anything unknown):
            the user approves; "Permitir sempre" works
    danger  destroys or can't be undone (rm, mv, sudo, git reset --hard, > file…): always the user,
            with the reason shown, never "Permitir sempre"

A line with several commands ("ls && rm x") takes the highest level. On purpose it errs on the
careful side: a false alarm costs one tap, a miss can cost a project."""
import re
from typing import Optional

# (pattern, reason). Each piece of the command line ("a && b; c | d") is checked on its own.
RULES: list[tuple[re.Pattern, str]] = [(re.compile(p, re.I), why) for p, why in [
    (r"^(sudo|doas|su)\b", "roda com privilégios de administrador"),
    (r"^(rm|rmdir|unlink|shred|srm|trash|trash-put)\b", "apaga arquivos ou pastas"),
    (r"^find\b.*\s-(delete|exec\s+rm)\b", "apaga os arquivos que encontrar"),
    (r"^mv\b", "move arquivos (pode sobrescrever o destino)"),
    (r"^(dd|mkfs\S*|fdisk|parted|wipefs|mkswap|format)\b", "mexe direto no disco"),
    (r"^(truncate|fallocate)\b", "corta ou zera arquivos"),
    (r"^(chmod|chown|chgrp)\b.*\s-\w*R", "muda permissões de pastas inteiras"),
    (r"^git\s+(reset\s+--hard|clean\b|checkout\s+(--\s|\.|-f)|restore\b|stash\s+(drop|clear)|branch\s+-D|rebase\b|filter-branch|update-ref\s+-d)", "descarta mudanças ou histórico do git"),
    (r"^git\s+push\b.*(\s-f\b|--force|--mirror|--delete|\s:\S)", "reescreve ou apaga coisas no repositório remoto"),
    (r"^(npm|pnpm|yarn)\s+(uninstall|remove|rm|un|prune|cache\s+clean)\b", "remove pacotes"),
    (r"^(pip|pip3|uv)\s+uninstall\b|^(apt|apt-get|dnf|yum|pacman|apk|brew)\s+(remove|purge|autoremove|del|uninstall|-R)", "remove pacotes do sistema"),
    (r"^(kill|pkill|killall|reboot|shutdown|halt|poweroff|systemctl\s+(stop|disable|mask))\b", "encerra processos ou o sistema"),
    (r"\b(drop\s+(table|database|schema)|delete\s+from|truncate\s+table)\b", "apaga dados de um banco"),
    (r"^(curl|wget)\b.*\|\s*(sudo\s+)?(sh|bash|zsh|python3?)\b", "baixa e executa um script da internet"),
    (r"(^|[^>&\d])>\s*[^\s&>|]", "sobrescreve um arquivo com >"),
]]
SPLIT = re.compile(r"&&|\|\||;|\n")


def destructive(command: str) -> Optional[str]:
    """Why this command needs a careful look, or None. A pipe to a shell counts on the whole line."""
    line = (command or "").strip()
    if not line:
        return None
    for piece in [line] + [p.strip() for p in SPLIT.split(line)]:
        # Within a piece, the part after a pipe is a command too ("ls | xargs rm").
        for part in [piece] + [x.strip() for x in piece.split("|")[1:]]:
            part = re.sub(r"^(\w+=\S*\s+)+", "", part)  # FOO=1 rm …
            part = re.sub(r"^(xargs|env|nohup|time|nice)\s+(-\S+\s+)*", "", part)
            for rx, why in RULES:
                if rx.search(part):
                    return why
    return None


# Commands that only look, or create something new without touching what exists.
FREE = {"ls", "cd", "pwd", "cat", "head", "tail", "less", "more", "grep", "rg", "find", "tree", "wc", "du", "df", "file", "stat",
        "which", "whereis", "type", "echo", "printf", "date", "whoami", "uname", "printenv", "sort", "uniq", "diff",
        "basename", "dirname", "realpath", "mkdir", "touch", "true"}
FREE_GIT = re.compile(r"^git\s+(status|diff|log|show|blame|branch(\s+(-a|-r|--list|-v+))*\s*$|remote(\s+-v)?\s*$|rev-parse|ls-files|describe|tag\s*$)")
VERSION = re.compile(r"^\S+\s+(-v|-V|--version|version)\s*$")


def _pieces(line: str) -> list[str]:
    out = []
    for piece in SPLIT.split(line):
        for part in piece.split("|"):
            part = re.sub(r"^(\w+=\S*\s+)+", "", part.strip())
            if part:
                out.append(part)
    return out


def command_level(command: str) -> tuple[str, str]:
    """(level, reason): "free", "ask" or "danger"; the reason is said only for danger."""
    why = destructive(command)
    if why:
        return "danger", why
    line = (command or "").strip()
    # A command hidden inside another ($(…), `…`, find -exec) is never free.
    if not line or re.search(r"\$\(|`|<\(|\s-(exec|execdir|ok|okdir)\b", line):
        return "ask", ""
    parts = _pieces(line)
    for part in parts:
        word = part.split()[0]
        if not (word in FREE or FREE_GIT.match(part) or VERSION.match(part)):
            return "ask", ""
    return "free", ""
