"""Destructive commands: what never runs without the user looking at it — not by "Permitir sempre",
not inside a build. The answer is the reason, in the user's words, shown on the approval.

On purpose it errs on the careful side: a false alarm costs one tap, a miss can cost a project."""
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
