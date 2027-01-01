"""The project's files as tools (one conversation: talking and doing, no chat/build modes).

Emma writes and deletes the project's files by calling tools in the chat loop (routes_chat; reading: project_tools),
so what she says she did is what a tool answered: a file is written only when a tool returns OK, after reading it back from the disk.
Writing (a piece, a new file, a whole file) runs at once; deleting asks the user first (permission "ask").
Every change is saved as an executed Action with the content before it, so "desfaz isso" puts the
answer's changes back (modes.undo_plan, the same as a build).
"""
import difflib
import re
import time
import unicodedata
from typing import Callable, Optional

from fastapi import HTTPException

import agents
import workspace_runtime as wr
from core import Action, Project, db
from project_tools import _files, _rel, is_secret
from tools import Outcome, Tool

NAMES = ("edit_file", "write_file", "copy_file", "move_file", "delete_file")  # reading is project_tools.py

MAX_CARRY, MAX_CARRY_BYTES = 300, 50_000_000  # files copied or moved at once

RULES = """ARQUIVOS DO PROJETO: você trabalha direto nos arquivos com as ferramentas list_files, search_code, read_file, edit_file (troca só um trecho), write_file (arquivo novo ou reescrito inteiro), copy_file e move_file (arquivo ou pasta inteira, sem reescrever) e delete_file (o usuário confirma antes).
- Quando for só conversa, converse. Quando o usuário pedir algo ou concordar com algo que você propôs ("manda ver", "vai", "pode", "faz", "bora"), FAÇA na mesma resposta. Antes da primeira gravação, diga em uma ou duas frases o que entendeu e o que vai fazer (ele lê isso enquanto você trabalha); depois chame as ferramentas até terminar a tarefa inteira.
- Para mudar um arquivo que já existe: leia o trecho (read_file) e troque só ele com edit_file, copiando o texto exato sem os números de linha. Use write_file num arquivo que já existe só quando for reescrever tudo.
- Caminhos relativos à raiz do projeto, sem o nome da pasta do projeto.
- Depois de fazer, diga em poucas frases o que mudou (sem repetir o conteúdo dos arquivos). Se uma ferramenta der erro, diga qual e tente corrigir.
- Tela, protótipo ou layout é HTML de verdade, que abre e funciona no celular (a miniatura aparece para ele com Abrir e Baixar). Nunca desenhe tela com riscos e caracteres.
- A tela é parte do produto, não rascunho. Antes do código, decida a cara dela pelo assunto (cores próprias, letra dos títulos, um detalhe que só este app tem) e diga isso em uma frase. É app, não formulário empilhado: topo com identidade, voltar como ícone pequeno no topo, só a ação principal em destaque e perto do polegar, ação rara (backup, ajustes) num menu. Ícones em SVG, profundidade (sombra, degradê ou camadas), cartões com imagem ou capa nas listas, campos agrupados, tela vazia com desenho e convite, resposta ao toque e transições curtas. Cores, raios e espaços em variáveis CSS, letra legível e alvos de 44px. Vale para TODAS as telas, não só a primeira. O que ele pedir do visual (uma imagem, "bem simples") manda mais que isto.
- Não use mais blocos <<<HARNESS:EDIT>>> ou <<<HARNESS:DELETE>>>: arquivos só pelas ferramentas."""
# The Observar profile (contract): she reads by herself and only suggests changes.
OBSERVE_RULES = """ARQUIVOS DO PROJETO (perfil OBSERVAR): você lê e procura sozinha com list_files, read_file e search_code, mas NÃO grava. Ao ser pedida uma mudança, PROPONHA na mesma resposta, e o usuário aprova com um toque. Uma proposta por arquivo, neste formato exato:
<<<HARNESS:EDIT path="caminho/relativo.ext">>>
(conteúdo COMPLETO e final do arquivo, lido antes com read_file)
<<<END>>>
Para apagar: <<<HARNESS:DELETE path="caminho/relativo.ext">>> e, na linha seguinte, <<<END>>>.
Diga que está proposto, nunca que está feito. Se ele quiser que você grave sozinha, é o perfil Dupla, em Ajustes → Sandbox."""
# The same work from the Chat, outside a project (desk.py says which project each call is for).
HOW = RULES[RULES.index("- Quando for só conversa"):].replace("- Caminhos relativos à raiz do projeto, sem o nome da pasta do projeto.\n", "")
FINAL_RULE = ("REGRA FINAL: pedido ou acordo para fazer algo = use as ferramentas na mesma resposta. Nunca diga que criou, "
              "salvou, escreveu ou atualizou algo sem a ferramenta ter respondido OK nesta resposta.")


def saw_all(seen: dict, path: str, old: dict) -> bool:
    """Did she read this whole file, as it is now, in this answer?"""
    hash_, lines = seen.get(path, ("", set()))
    return hash_ == old["hash"] and len(lines) >= len(old["content"].splitlines())


def changed(folder: str, done: list[dict]) -> list[str]:
    """The files that are different on disk from what they were before this answer: what "mudei" can stand on."""
    first: dict[str, str | None] = {}
    for d in done:
        if d.get("generated"):  # a lock file or a report a command left: not work of hers
            continue
        first.setdefault(d["path"], d["base_hash"])
    return [p for p, before in first.items() if wr.current_hash(folder, p) != before]


def _tidy(text: str) -> str:
    return re.sub(r"[^\S\n]+(?=\n|$)", "", text)


def find(content: str, piece: str) -> list[tuple[int, int]]:
    """Where the piece is: exactly or, failing that, without the line numbers of read_file or the spaces at the end of lines."""
    tries = [piece]
    lines = piece.split("\n")
    if all(re.match(r"\d+: |\d+:$", x) for x in lines if x.strip()):
        tries.append("\n".join(re.sub(r"^\d+: ?", "", x) for x in lines))
    for t in tries:
        if t.strip() and (at := [m.start() for m in re.finditer(re.escape(t), content)]):
            return [(a, a + len(t)) for a in at]
    for t in tries:
        rows = [re.escape(x) for x in _tidy(t).strip("\n").split("\n")]
        if any(rows) and (at := [m.span() for m in re.finditer(r"^" + r"[^\S\n]*\n".join(rows) + r"(?=[^\S\n]*$)", content, re.M)]):
            return at
    return []


def _nearest(content: str, piece: str) -> str:
    """The lines most like the piece she couldn't find, numbered: what to copy from."""
    lines = content.splitlines()
    want = max((x.strip() for x in piece.splitlines()), key=len, default="")
    best = difflib.get_close_matches(want, [x.strip() for x in lines[:5000]], n=1, cutoff=0.5) if want else []
    if not best:
        return ""
    at = next(i for i, x in enumerate(lines) if x.strip() == best[0])
    return "\nO mais parecido que há no arquivo:\n" + "\n".join(f"{n + 1}: {lines[n][:400]}" for n in range(max(0, at - 2), min(len(lines), at + 3)))


def _plain(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", unicodedata.normalize("NFKD", name.lower()).encode("ascii", "ignore").decode())


def his_name(folder: str, request: str, path: str) -> str:
    """The name he gave to the file she is creating under another one ("capítulo.md" as "01-capitulo.md"), or ""."""
    from truth import PATH_RE
    asked = list(dict.fromkeys(PATH_RE.findall(request)))
    name, stem = path.rsplit("/", 1)[-1], lambda x: _plain(x.rsplit("/", 1)[-1].rsplit(".", 1)[0])  # noqa: E731
    if not asked or any(stem(a) == stem(name) for a in asked):
        return ""
    have = {stem(rel) for rel, _ in _files(folder)}
    return next((a for a in asked if len(stem(a)) > 3 and stem(a) in stem(name) and stem(a) not in have and a.rsplit(".", 1)[-1].lower() == name.rsplit(".", 1)[-1].lower()), "")


LAST: dict[tuple[str, str], tuple[str, float]] = {}  # (project, path) -> who wrote it last with these tools, and when


def make(project: Project, sid: str, done: list[dict], seen: dict, editing: list[str] = (), request: str = "", other: Optional[Callable[[str], Optional[Project]]] = None) -> list[Tool]:
    """The three tools for this project and answer; each change made is appended to `done` (Action.out()).
    `seen` is what she read in this answer (project_tools.SEEN): a whole file is only replaced by who saw it whole.
    `editing`: files the user has open with changes not saved yet; those are theirs until they save.
    `other`: finds another project by its name, to copy from it (only the Chat has it, desk.py)."""
    folder = project.folder

    async def record(kind: str, path: str, old: dict | None, new: str | None, now: str = "", source: str = "") -> dict:
        a = Action(project_id=project.id, session_id=sid, type=kind, path=path, status="executed", auto="plan",
                   old_content=(old or {}).get("content", ""), new_content=new, base_hash=(old or {}).get("hash", ""),
                   command=source, now_hash=now,
                   result="Gravado pela Emma" if kind == "edit" else "Movido pela Emma" if kind == "move" else "Apagado pela Emma (você confirmou)")
        res = await db.actions.insert_one(a.to_mongo())
        a.id = str(res.inserted_id)
        done.append(a.out())
        agents.wrote(sid, path)
        LAST[(project.id, path)] = (sid, time.monotonic())
        return a.out()

    def current(path: str) -> dict | None:
        try:
            return wr.read_file(folder, path) if wr.safe_path(folder, path).is_file() else None
        except HTTPException:
            return None

    def blocked(path: str, old: dict | None) -> Outcome | None:
        """Why this file can't be touched now, if it can't."""
        if (who := agents.owner(project.id, path, sid)):
            return Outcome(f"Erro: {path} é parte do agente \"{who}\", que está trabalhando nele agora. Não mexa: siga com a sua parte e diga no fim o que precisa mudar lá.",
                           f"Não mexeu em {path}: está com {who}", status="error")
        if path in editing:
            return Outcome(f"Erro: o usuário está com {path} aberto, com mudanças que ainda não salvou. Não mexa nele: avise e peça para salvar ou descartar.",
                           f"Não mexeu em {path}: você está editando", status="error")
        if old and is_secret(path):
            return Outcome(f"Erro: {path} guarda chaves e senhas, e você não pode ler o que já está nele. Diga ao usuário o que acrescentar lá.", f"Não mexeu em {path}: guarda segredos", status="error")
        if old and (old["binary"] or old["too_large"] or wr.safe_path(folder, path).read_bytes() != old["content"].encode("utf-8", "replace")):
            return Outcome(f"Erro: {path} não é um texto comum (binário, grande demais ou fora de UTF-8); gravar estragaria o arquivo.", f"Não mexeu em {path}: não é texto comum", status="error")
        return None

    def save(path: str, content: str) -> Outcome | None:
        """Writes and reads it back: only what is on the disk counts."""
        try:
            wr.write_file(folder, path, content)
        except (HTTPException, OSError) as e:
            return Outcome(f"Erro: {getattr(e, 'detail', None) or e.__class__.__name__} ({path}).", f"Não gravou {path}", status="error")
        if wr.current_hash(folder, path) != wr.sha(content):
            return Outcome(f"Erro: {path} foi gravado, mas o que está no disco não confere. Leia o arquivo e avise o usuário.", f"{path} não conferiu no disco", status="error")
        return None

    async def edit_file(args: dict) -> Outcome:
        path = clean(args)
        piece, new = args.get("trecho", args.get("old")), args.get("novo", args.get("new"))
        if not path or not isinstance(piece, str) or not piece.strip() or not isinstance(new, str):
            return Outcome("Erro: passe o caminho, o trecho atual (texto exato) e o texto novo.", "Edição incompleta", status="error")
        old = current(path)
        if not old:
            return Outcome(f"Erro: {path} não existe. Para criar, use write_file.", f"{path} não existe", status="error")
        if (no := blocked(path, old)):
            return no
        crlf = "\r\n" in old["content"]
        text = old["content"].replace("\r\n", "\n") if crlf else old["content"]
        piece, new = piece.replace("\r\n", "\n"), new.replace("\r\n", "\n")
        at = find(text, piece)
        if not at:
            return Outcome(f"Erro: esse trecho não está em {path}; nada foi mudado. Leia de novo com read_file e copie o texto exato.{_nearest(text, piece)}",
                           f"Não achou o trecho em {path}", status="error")
        if len(at) > 1 and args.get("todas") is not True:
            where = ", ".join(str(text.count("\n", 0, a) + 1) for a, _ in at[:10])
            return Outcome(f"Erro: esse trecho aparece {len(at)} vezes em {path} (linhas {where}); nada foi mudado. Inclua mais linhas em volta para ser um só, ou use todas=true.",
                           f"O trecho aparece {len(at)} vezes em {path}", status="error")
        if re.match(r"\d+: ", piece) and text[at[0][0]:at[0][1]] != piece:
            new = re.sub(r"^\d+: ?", "", new, flags=re.M)  # she copied the line numbers in both
        out, last = [], 0
        for a, b in at:
            out += [text[last:a], new]
            last = b
        result = "".join(out) + text[last:]
        if result == text:
            return Outcome(f"Erro: o texto novo é igual ao que já está em {path}; nada mudou.", f"{path} sem mudança", status="error")
        whole = saw_all(seen, path, old)
        moved = path in seen and seen[path][0] != old["hash"]
        content = result.replace("\n", "\r\n") if crlf else result
        if (bad := save(path, content)):
            return bad
        await record("edit", path, old, content)
        lines = result.splitlines()
        seen[path] = (wr.sha(content), set(range(1, len(lines) + 1)) if whole else set())
        start = result.count("\n", 0, at[0][0]) + 1
        end = min(len(lines), start + new.count("\n"))
        show = "\n".join(f"{n}: {lines[n - 1]}" for n in range(max(1, start - 2), min(len(lines), end + 2, start + 40) + 1))
        times = f" em {len(at)} lugares" if len(at) > 1 else ""
        note = "\n(O arquivo tinha mudado depois que você leu; só este trecho foi trocado, o resto ficou como está agora.)" if moved else ""
        return Outcome(f"OK: {path} editado{times} e conferido no disco. Ficou assim:\n{show}{note}", f"Editou {path}{times} · linha {start}{f' a {end}' if end > start else ''}")

    def clean(args: dict) -> str:
        return _rel(folder, args.get("caminho") or args.get("path"))

    async def write_file(args: dict) -> Outcome:
        path = clean(args)
        content = args.get("conteudo", args.get("content"))
        if not path or not isinstance(content, str):
            return Outcome("Erro: passe o caminho e o conteúdo completo do arquivo.", "Escrita sem caminho ou conteúdo", status="error")
        content = content.rstrip("\n") + "\n"
        if re.match(r"1: .*\n2: .*\n3: ", content):
            return Outcome("Erro: o conteúdo veio com os números de linha do read_file. Escreva de novo, só o texto do arquivo.", f"Não gravou {path}: veio com números de linha", status="error")
        old = current(path)
        if not old and (his := his_name(folder, request, path)):
            return Outcome(f"Erro: o usuário pediu esse arquivo com o nome {his}. Grave com o nome dele, igual ao que ele escreveu.", f"Não gravou {path}: você pediu {his}", status="error")
        if (no := blocked(path, old)):
            return no
        if old and "\r\n" in old["content"] and "\r\n" not in content:
            content = content.replace("\n", "\r\n")  # the file keeps its line endings
        if old and old.get("content") == content:
            return Outcome(f"OK: {path} já estava com esse conteúdo.", f"{path} sem mudança")
        if old and old["content"].strip():
            # Replacing what she didn't see would silently lose it (or what the user has just typed there).
            hash_, lines = seen.get(path, ("", set()))
            total = len(old["content"].splitlines())
            if hash_ and hash_ != old["hash"]:
                return Outcome(f"Erro: {path} mudou depois que você leu. Leia de novo com read_file antes de escrever.", f"Não gravou {path}: mudou no meio do caminho", status="error")
            if len(lines) < total:
                first = next(n for n in range(1, total + 1) if n not in lines)
                return Outcome(f"Erro: {path} já existe ({total} linhas) e você ainda não o leu inteiro nesta resposta. Leia com read_file a partir de inicio={first} "
                               "e só depois escreva a versão completa.", f"Não gravou {path}: faltava ler", status="error")
        if (bad := save(path, content)):
            return bad
        await record("edit", path, old, content)
        seen[path] = (wr.sha(content), set(range(1, content.count("\n") + 2)))
        n = content.count("\n")
        verb = "Atualizou" if old else "Criou"
        return Outcome(f"OK: {path} {'atualizado' if old else 'criado'} ({n} linhas), conferido no disco.", f"{verb} {path} · {n} linhas")

    def plan(args: dict, source: str) -> tuple[list[tuple[str, str]], list[str]] | Outcome:
        """(from, to) of each file to copy or move, and the ones left out because they hold keys."""
        src, raw = _rel(source, args.get("de")), str(args.get("para") or "").strip()
        dst = _rel(folder, raw)
        if not src or not raw:
            return Outcome("Erro: diga \"de\" e \"para\".", "Faltou dizer de onde ou para onde", status="error")
        a = wr.safe_path(source, src)
        if not a.exists():
            return Outcome(f"Erro: {src} não existe.", f"{src} não existe", status="error")
        b = wr.safe_path(folder, dst)
        if b.is_dir() and (a.is_file() or b != a):
            dst = f"{dst}/{a.name}".lstrip("/")  # into a folder that is already there
        elif a.is_file() and raw.endswith("/"):
            dst = f"{dst}/{a.name}".lstrip("/")
        if source == folder and (dst == src or dst.startswith(f"{src}/")):
            return Outcome("Erro: a origem e o destino são o mesmo lugar.", "Origem e destino iguais", status="error")
        pairs = [(src, dst)] if a.is_file() else [(rel, dst + rel[len(src):]) for rel, _ in _files(source, src)]
        secret = [x for x, _ in pairs if is_secret(x)]
        pairs = [x for x in pairs if x[0] not in secret]
        if not pairs:
            return Outcome(f"Erro: {src} " + ("guarda chaves e senhas: peça para ele levar." if secret else "não tem arquivos para levar."), f"Não levou {src}", status="error")
        size = sum(wr.safe_path(source, x).stat().st_size for x, _ in pairs)
        if len(pairs) > MAX_CARRY or size > MAX_CARRY_BYTES:
            return Outcome(f"Erro: são {len(pairs)} arquivos ({size // 1_000_000} MB), demais para uma vez. Leve por partes.", f"{src} é grande demais para uma vez", status="error")
        there = [y for _, y in pairs if wr.safe_path(folder, y).exists()]
        if there:
            return Outcome(f"Erro: já existe {', '.join(there[:8])}{'…' if len(there) > 8 else ''}; nada foi mudado. Escolha outro destino, ou apague antes o que não serve.", f"{there[0]} já existe", status="error")
        return pairs, secret

    def told(verb: str, pairs: list, secret: list, src: str, dst: str, whence: str = "") -> Outcome:
        n = len(pairs)
        names = ", ".join(y for _, y in pairs[:30]) + ("…" if n > 30 else "")
        left = f" Ficou de fora, por guardar chaves: {', '.join(secret[:5])}." if secret else ""
        what = f"{src}{whence} para {pairs[0][1] if n == 1 else dst}"
        return Outcome(f"OK: {n} arquivo{'s' if n > 1 else ''}, conferido{'s' if n > 1 else ''} no disco: {names}.{left}", f"{verb} {what}" + (f" · {n} arquivos" if n > 1 else ""))

    async def copy_file(args: dict) -> Outcome:
        p = project
        if (name := str(args.get("de_projeto") or "").strip()) and other:
            if not (p := other(name)):
                return Outcome(f"Erro: não há projeto \"{name}\".", f"Não achou o projeto {name}", status="error")
        got = plan(args, p.folder)
        if isinstance(got, Outcome):
            return got
        pairs, secret = got
        for a, b in pairs:
            data = wr.safe_path(p.folder, a).read_bytes()
            wr.write_bytes(folder, b, data)
            if wr.safe_path(folder, b).read_bytes() != data:
                return Outcome(f"Erro: {b} não conferiu no disco. Avise o usuário.", f"{b} não conferiu no disco", status="error")
            # (A picture has no text to show, but its hash is what "desfaz" checks before taking it away.)
            await record("edit", b, None, data.decode("utf-8", "replace") if not wr.is_binary(data) else "", wr.current_hash(folder, b))
        return told("Copiou", pairs, secret, _rel(p.folder, args["de"]), _rel(folder, args["para"]), f" (de {p.name})" if p.id != project.id else "")

    async def move_file(args: dict) -> Outcome:
        got = plan(args, folder)
        if isinstance(got, Outcome):
            return got
        pairs, secret = got
        if (mine := next((a for a, _ in pairs if a in editing), None)):
            return blocked(mine, None)
        for a, b in pairs:
            src, dst = wr.safe_path(folder, a), wr.safe_path(folder, b)
            before = wr.current_hash(folder, a)
            base = wr.project_root(folder)
            fresh = [d for d in [dst.parent, *dst.parent.parents] if base in d.parents and not d.exists()]
            dst.parent.mkdir(parents=True, exist_ok=True)
            for d in fresh:
                wr.own(d)
            src.rename(dst)
            if src.exists() or wr.current_hash(folder, b) != before:
                return Outcome(f"Erro: {b} não conferiu no disco. Avise o usuário.", f"{b} não conferiu no disco", status="error")
            for d in [src.parent, *src.parent.parents]:  # a folder left empty goes too
                if base not in d.parents or any(d.iterdir()):
                    break
                d.rmdir()
            await record("move", b, None, None, before, a)
            if a in seen:
                seen[b] = seen.pop(a)
        return told("Moveu", pairs, secret, _rel(folder, args["de"]), _rel(folder, args["para"]))

    async def delete_file(args: dict) -> Outcome:
        path = clean(args)
        old = current(path)
        if not old:
            return Outcome(f"Erro: {path} não existe.", f"{path} não existe", status="error")
        if path in editing:
            return blocked(path, old)
        try:
            wr.delete_file(folder, path)
        except HTTPException as e:
            return Outcome(f"Erro: {e.detail} ({path}).", f"Não apagou {path}", status="error")
        await record("delete", path, old, None)
        return Outcome(f"OK: {path} apagado.", f"Apagou {path}")

    path_prop = {"type": "string", "description": "Caminho relativo à raiz do projeto, ex.: historia/personagens/aiko.md"}
    return [
        Tool("edit_file", "Editar trecho", "Troca um trecho de um arquivo que já existe; o resto fica intacto. É o jeito certo de mudar um arquivo.",
             {"type": "object", "properties": {
                 "caminho": path_prop,
                 "trecho": {"type": "string", "description": "O texto atual, copiado exatamente do arquivo (sem os números de linha), com linhas suficientes para existir uma vez só"},
                 "novo": {"type": "string", "description": "O texto que entra no lugar; vazio para tirar o trecho"},
                 "todas": {"type": "boolean", "description": "true para trocar todas as vezes em que o trecho aparece"}},
              "required": ["caminho", "trecho", "novo"]}, edit_file, risk="act"),
        Tool("write_file", "Escrever arquivo", "Cria um arquivo, ou reescreve inteiro um que já existe (as pastas são criadas sozinhas). Para mudar só uma parte, use edit_file.",
             {"type": "object", "properties": {"caminho": path_prop, "conteudo": {"type": "string", "description": "O conteúdo COMPLETO e desenvolvido do arquivo, nunca um resumo ou um esqueleto no lugar dele"}},
              "required": ["caminho", "conteudo"]}, write_file, risk="act"),
        Tool("copy_file", "Copiar arquivos", "Copia um arquivo ou uma pasta inteira, com imagens e tudo, sem você reescrever o conteúdo." + (" De outro projeto também." if other else ""),
             {"type": "object", "properties": {
                 "de": {"type": "string", "description": "Arquivo ou pasta de origem, a partir da raiz do projeto"},
                 "para": {"type": "string", "description": "Destino neste projeto"},
                 **({"de_projeto": {"type": "string", "description": "De qual projeto vem, quando é de outro"}} if other else {})}, "required": ["de", "para"]}, copy_file, risk="act"),
        Tool("move_file", "Mover ou renomear", "Move ou renomeia um arquivo ou uma pasta dentro do projeto.",
             {"type": "object", "properties": {"de": {"type": "string", "description": "O caminho de agora"}, "para": {"type": "string", "description": "O caminho novo"}}, "required": ["de", "para"]},
             move_file, risk="act"),
        Tool("delete_file", "Apagar arquivo", "Apaga um arquivo do projeto (o usuário confirma antes).",
             {"type": "object", "properties": {"caminho": path_prop}, "required": ["caminho"]}, delete_file, risk="act", default="ask"),
    ]
