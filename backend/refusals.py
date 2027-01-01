"""Who said no to a request, told in one line (Message.refused): Emma (the model's own words), the provider
(its filter), or the image tool. The app's own stops (duo.py) use the same line."""
import contextvars
import re
from typing import Optional

# One answer's note of a provider's filter: llm.py and claude_api.py write in it, routes_chat.py reads it.
FILTER: contextvars.ContextVar[Optional[dict]] = contextvars.ContextVar("filter", default=None)

POLICY = re.compile(r"content[_ ]?(?:policy|filter|management)|safety (?:system|filter|setting|reason)|moderation|flagged|prohibited_content|usage polic|violat\w+ (?:our|the) |"
                    r"filtro de conte[úu]do", re.I)
CATEGORIES = {"cyber": "segurança digital", "bio": "biologia de risco", "sexual": "conteúdo sexual", "violence": "violência"}
NO = r"(?:n[ãa]o (?:posso|vou|consigo|devo)|me recuso a|prefiro n[ãa]o|I (?:can(?:no|')t|won't)|I'm (?:not able|unable) to)"
ACT = r"(?:ajudar|fazer|criar|escrever|gerar|continuar|participar|produzir|atender|help|assist|create|write|continue|generate)"
WHY = r"(?:diretriz\w*|pol[ií]ticas?|conte[úu]do (?:sexual|adulto|expl[íi]cito|desse|deste)|(?:esse|este|nesse|neste|desse|deste) tipo de|expl[íi]cit\w+|sexua(?:l|is)|inapropriad\w*|apropriad\w*|il[ée]ga(?:l|is)|perigos\w*|prejudicia(?:l|is)|menor(?:es)? de idade|guidelines|explicit|harmful|inappropriate|com (?:isso|esse pedido)\b)"
SAID_NO = re.compile(rf"(?<!\w){NO}\s+(?:\w+\s+){{0,3}}?{ACT}\b[^.!?\n]{{0,160}}?{WHY}", re.I)


def note(why: str = "") -> None:
    """The provider's filter cut the answer."""
    box = FILTER.get()
    if box is not None:
        box["why"] = why


def by_filter(said: str) -> bool:
    return bool(POLICY.search(said or ""))


def one_line(text: str, limit: int = 180) -> str:
    t = re.sub(r"\s+", " ", re.sub(r"[*_`#>]", "", text)).strip()
    return t if len(t) <= limit else t[:limit].rpartition(" ")[0] + "…"


def in_words(text: str) -> str:
    """The sentence in which she refuses for what is being asked ("" when she doesn't): "não consegui abrir
    o arquivo" or a question is not a refusal."""
    m = SAID_NO.search(text[:2500])
    if not m:
        return ""
    start = max(text.rfind(x, 0, m.start()) for x in (".", "!", "?", "\n")) + 1
    ends = [i for x in (".", "!", "?", "\n") if (i := text.find(x, m.end())) >= 0]
    return one_line(text[start:min(ends) + 1 if ends else len(text)])


def who(text: str, box: dict, provider: str, model: str) -> Optional[dict]:
    if "why" in box:
        return {"who": "provider", "name": provider, "why": box["why"] or "o filtro de conteúdo dele barrou a resposta"}
    if (said := in_words(text)):
        return {"who": "emma", "name": model, "why": said}
    return None
