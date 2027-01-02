"""The prose of a story, checked by code: a scene told in a hurry, or line after line of dialogue with
nothing around it, goes back to her once to be developed: in the files (story.py) and in the conversation
itself (routes_chat.py), in any project or none. Ported from the Lumna Emma app.
"""
import re

BARE = 4  # lines of dialogue in a row, almost without narration, from which it is rushed
BEAT = 8  # words of narration that make a line part of a scene
PARAGRAPH = 12
TALKY, THIN, RALLY = 5, 16, 9  # so many lines of dialogue without a paragraph between them, each with a small gesture hung on it (average words): a list too; RALLY bare lines, when they are most of the page, too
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
    return found or _talky(text)


def _talky(text: str) -> list[list[str]]:
    """Long stretches where every line of dialogue has its gesture ("disse ela, sorrindo"), and no scene between them;
    or answer after answer all along, three at a time."""
    found, run, bare, said, rest = [], [], [], 0, 0
    for line, ok in [*_lines(text), ("", False)]:
        n = _narration(line) if ok else None
        if ok and n is not None:
            run.append((line, n))
            said += 1
            if n < BEAT:
                bare.append(line)
        elif not ok or words(line) >= PARAGRAPH:
            if len(run) >= TALKY and sum(x for _, x in run) < THIN * len(run):
                found.append([x for x, _ in run])
            run = []
            rest += ok
    return found or ([bare] if len(bare) >= RALLY and len(bare) > rest * 1.5 else [])


ASKS = re.compile(r"\b(?:cont[ae]|contar|narr[ae]|narrar|escrev[ae]|escrever|reescrev\w+|invent[ae]|inventar|cri[ae]|criar|continu[ae]|continuar|desenvolv\w+|faz|faça|fazer|quero|manda)\b[^.!?\n]{0,60}?"
                  r"\b(?:hist[óo]ria|historinha|cena|cap[íi]tulo|conto|fanfic|aventura)\b", re.I)
ON = re.compile(r"\b(?:continu\w+|segue|prossig\w+|e (?:a[íi]|depois|ent[ãa]o)|pr[óo]xim[ao]|mais|reescrev\w+|refaz|de novo|apressad\w+|corrid\w+)\b", re.I)
ONLY_LINES = re.compile(r"\b(?:roteiro|script|s[óo] (?:as )?falas|s[óo] (?:o )?di[áa]logo|sinopse|resum\w+)\b", re.I)


def is_scene(text: str) -> bool:
    if "```" in text or (size := prose(text)) < 80:
        return False
    return sum(1 for line, ok in _lines(text) if ok and _narration(line) is not None) >= (1 if size >= 200 else 3)


def asked(said: str, last: str) -> bool:
    """Does his message ask for a scene? `last`: her answer before it."""
    return bool(ASKS.search(said)) or (is_scene(last) and (bool(ON.search(said)) or words(said) >= 12))


def owes_here(text: str, said: str, last: str) -> str:
    """What a scene told in the conversation still asks for, said to her once, or ""."""
    if ONLY_LINES.search(said) or not (asked(said, last) or is_scene(text)) or "```" in text:
        return ""
    owed = [f"{len(run)} falas seguidas sem cena em volta, de \"{run[0][:80]}\" até \"{run[-1][:80]}\"." for run in rushed(text)]
    size, events, short = prose(text), _told(said), False
    if not SHORT_ASK.search(said) and asked(said, last) and (is_scene(text) or (size >= 120 and events >= 3 and "?" not in text[-120:])) and size < max(LEAST, min(ENOUGH, events * PER_BEAT)):
        short = True
        owed.append(f"A cena tem {size} palavras. Está contada por alto, como resumo.")
    return ("[Conferência do app; não é mensagem do usuário] " + ("A cena saiu apressada" if short else "O diálogo saiu apressado, resposta atrás de resposta") + ", e é o que mais incomoda ele nas histórias:\n" + "\n".join(f"- {x}" for x in owed[:6]) + "\n"
            + (TALK if not short else HOW).replace("com as ferramentas, no próprio arquivo", "aqui mesmo na conversa")
            + "\nEscreva a resposta inteira de novo, do começo ao fim: ela entra no lugar da anterior, sem comentar que refez.") if owed else ""


def brief(said: str, last: str, has_rules: bool) -> str:
    """What goes with a message that asks for a scene, and only then: how one is told, and its rhythm."""
    if ONLY_LINES.search(said) or not asked(said, last):
        return ""
    return ("" if has_rules else CRAFT + "\n") + EXAMPLE + ("\nA cena anterior desta conversa saiu corrida: não siga o ritmo dela." if rushed(last) else "")


CRAFT = ("CONTAR HISTÓRIA: cena é vivida, não resumida. Cada acontecimento é um momento com lugar, corpo e consequência, no tamanho que a cena pede. Entre uma fala e outra a pessoa mexe em algo, "
         "repara, quer dizer outra coisa e não diz. Os acontecimentos que ele deu são dele, na ordem dele; não passe de onde ele parou.")
EXAMPLE = """O DIÁLOGO é onde a história costuma sair apressada, e é o que ele detesta: resposta atrás de resposta. Depois de uma fala, quem ouviu sente, hesita, faz algo, e isso tem frase própria antes de responder; nem toda fala recebe resposta em voz alta. Menos falas, cada uma com peso.
O RITMO (exemplo de outra história; aproveite só o ritmo, nunca as pessoas, o lugar nem as frases):
A chave não girou. Nina tirou, soprou o metal como o avô fazia e tentou outra vez, agora devagar, com a testa quase na madeira.

— Trocaram.

Do outro lado do corredor, Davi largou a mala. O barulho subiu pela escada e voltou, e os dois esperaram alguém reclamar. Ninguém reclamou. Era isso que incomodava naquele prédio: antes sempre tinha alguém.

— Pode ser ferrugem — disse ele, mas já olhava para o risco novo em volta da fechadura, claro demais numa porta tão velha.

Ela guardou a chave no bolso. Passou o polegar no risco, sentiu a farpa e deixou que entrasse um pouco, só para ter onde pôr a raiva."""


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


TALK = ("Mexa só nos diálogos, com as ferramentas, no próprio arquivo. A narração e as cenas em volta estão boas: ficam como estão, palavra por palavra. Não é pendurar um gesto em cada fala. Junte ou corte as falas "
        "que só rebatem a anterior, e entre as que ficam escreva o que acontece com quem ouviu: o que faz, o que percebe, o que quer dizer e não diz, em frases próprias, antes de responder. Uma resposta pode "
        "ser um silêncio ou um gesto. Mantenha os acontecimentos, a ordem e a voz de cada um, e não avance além de onde ele parou.")
HOW = ("Desenvolva agora, com as ferramentas, no próprio arquivo. Não é encher de adjetivo nem pendurar um gesto em cada fala: é mostrar o que foi só contado. Onde o texto diz que eles "
       "pararam em várias bancas, pare numa delas: quem está ali, o que se vê e se cheira, o que a personagem faz com as mãos, o que ela quer e não diz, como a fala muda o outro. Junte ou "
       "corte falas que repetem a mesma ideia. Mantenha os acontecimentos, a ordem e a voz de cada um, e não avance além de onde ele parou.")
