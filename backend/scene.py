"""The prose of a story, checked by code: a scene told in a hurry, or line after line of dialogue with
nothing around it, goes back to her once to be developed (story.py). Ported from the Lumna Emma app.
"""
import re

BARE = 4  # lines of dialogue in a row, almost without narration, from which it is rushed
BEAT = 8  # words of narration that make a line part of a scene
PARAGRAPH = 12
PER_BEAT, LEAST, ENOUGH = 90, 250, 800  # words a told event deserves; below LEAST events don't count; ENOUGH is never short

SHORT_ASK = re.compile(r"\b(?:curt[ao]s?|curtinh[ao]s?|breves?|resum\w+|r[áa]pid[ao]|rascunh\w+|esbo[çc]o\w*|sinopse|roteiro|s[óo] (?:as )?falas|\d+ (?:palavras|linhas|par[áa]grafos))\b", re.I)
WRITE_ASK = re.compile(r"\b(?:escrev\w+|cena|cap[íi]tulo|desenvolv\w+|continua\w*)\b", re.I)
CHAPTER = re.compile(r"cap[íi]tulo|\bcena|chapter|(?:^|/)capitulos?/", re.I)


def words(text: str) -> int:
    return len(re.findall(r"\w+", text))


def _narration(line: str):
    """Words of narration in a line of dialogue, or None when the line isn't one."""
    if line[0] in "—–":
        return sum(words(x) for x in line[1:].replace("–", "—").split("—")[1::2])
    if line[0] in "“\"«":
        return words(re.sub(r"“[^”]*”?|«[^»]*»?|\"[^\"]*\"?", " ", line))
    return None


def _lines(text: str):
    """(line, is prose) of each written line; titles, lists, tables, quotes and code are not prose."""
    code = False
    for line in (x.strip() for x in text.splitlines()):
        if line.startswith("```"):
            code = not code
            yield line, False
        elif line:
            plan = re.match(r"[#|>]|[-*+]\s|\d+[.)]\s|(?:status|narrador)\b[^.]{0,30}:", line, re.I) or not re.search(r"\w", line) or re.fullmatch(r"([*_]).+\1", line)
            yield line, not (code or plan)


def prose(text: str) -> int:
    return sum(words(line) for line, ok in _lines(text) if ok)


def rushed(text: str) -> list[list[str]]:
    """Each rushed stretch: its bare lines, in order."""
    found, run = [], []

    def close():
        nonlocal run
        if len(run) >= BARE:
            found.append(run)
        run = []
    for line, ok in _lines(text):
        if not ok:
            close()
        elif (n := _narration(line)) is not None and n < BEAT:
            run.append(line)
        elif n is None and words(line) < PARAGRAPH:
            pass
        else:
            close()
    close()
    return found


def _told(said: str) -> int:
    """How many things happen in what he told."""
    return sum(1 for x in re.split(r"[.;,\n]+|\s+e\s+", said) if words(x) >= 3)


def _beats(text: str) -> int:
    """The chapter's own list of events, when it has one."""
    m = re.search(r"^#{2,4}\s*(?:batidas|acontecimentos)[^\n]*\n((?:(?!#).*\n?)*)", text, re.I | re.M)
    return len(re.findall(r"^\s*(?:[-*]|\d+[.)])\s", m[1], re.M)) if m else 0


def owes(files: list[tuple[str, str, str]], said: str, sized: bool) -> list[str]:
    """What the scenes written in this answer still ask for. `files`: (path, before, now); `said`: his
    message; `sized`: the author's guide already says how long a chapter is."""
    out = []
    for path, before, now in files:
        if not path.lower().endswith((".md", ".txt", ".markdown")):
            continue
        for run in rushed(now):
            if sum(line not in before for line in run) * 2 >= len(run) or re.search(r"fala atr[áa]s de fala|corrid|apressad|rush", said, re.I):
                out.append(f"{path}: {len(run)} falas seguidas sem cena em volta, de \"{run[0][:80]}\" até \"{run[-1][:80]}\".")
        added = prose(now) - prose(before)
        events = _beats(now) or _told(said)
        if sized or SHORT_ASK.search(said) or not CHAPTER.search(path) or added < 80 or events < 2 or not (WRITE_ASK.search(said) or _told(said) >= 4):
            continue
        if added < max(LEAST, min(ENOUGH, events * PER_BEAT)):
            out.append(f"{path}: a cena tem {added} palavras para {events} acontecimentos. Está contada por alto, como resumo.")
    return out


HOW = ("Desenvolva agora, com as ferramentas, no próprio arquivo. Não é encher de adjetivo nem pendurar um gesto em cada fala: é mostrar o que foi só contado. Onde o texto diz que eles "
       "pararam em várias bancas, pare numa delas: quem está ali, o que se vê e se cheira, o que a personagem faz com as mãos, o que ela quer e não diz, como a fala muda o outro. Junte ou "
       "corte falas que repetem a mesma ideia. Mantenha os acontecimentos, a ordem e a voz de cada um, e não avance além de onde ele parou.")
