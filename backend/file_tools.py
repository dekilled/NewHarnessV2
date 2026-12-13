"""The project's files as tools (one conversation: talking and doing, no chat/build modes).

Emma reads, writes and deletes the project's files by calling tools in the chat loop (routes_chat),
so what she says she did is what a tool answered: a file is written only when write_file returns OK.
Writing (creating or replacing a file) runs at once; deleting asks the user first (permission "ask").
Every change is saved as an executed Action with the content before it, so "desfaz isso" puts the
answer's changes back (modes.undo_plan, the same as a build).
"""
import re

from fastapi import HTTPException

import workspace_runtime as wr
from core import Action, Project, db
from tools import Outcome, Tool

NAMES = ("list_files", "read_file", "write_file", "delete_file")
MAX_LIST = 400
MAX_READ_CHARS = 60_000

RULES = """ARQUIVOS DO PROJETO: você trabalha direto nos arquivos com as ferramentas list_files, read_file, write_file (cria ou substitui o arquivo inteiro) e delete_file (o usuário confirma antes).
- Quando for só conversa, converse. Quando o usuário pedir algo ou concordar com algo que você propôs ("manda ver", "vai", "pode", "faz", "bora"), FAÇA na mesma resposta, chamando as ferramentas até terminar a tarefa inteira.
- Antes de mudar um arquivo que já existe, leia-o (read_file) e escreva a versão completa, mantendo o que não era para mudar. Use list_files para ver o que já existe.
- Caminhos relativos à raiz do projeto, sem o nome da pasta do projeto.
- Depois de fazer, diga em poucas frases o que mudou (sem repetir o conteúdo dos arquivos). Se uma ferramenta der erro, diga qual e tente corrigir.
- Não use mais blocos <<<HARNESS:EDIT>>> ou <<<HARNESS:DELETE>>>: arquivos só pelas ferramentas."""
FINAL_RULE = ("REGRA FINAL: pedido ou acordo para fazer algo = use as ferramentas na mesma resposta. Nunca diga que criou, "
              "salvou, escreveu ou atualizou algo sem a ferramenta ter respondido OK nesta resposta.")


# "Criei a ficha", "pronto, salvei", "atualizei o capítulo": a claim of having done something to the files.
CLAIM_RE = re.compile(r"\b(criei|salvei|gravei|escrevi|atualizei|registrei|anotei|adicionei|apaguei|removi|editei|alterei|"
                      r"coloquei|montei|organizei|deixei (salvo|registrado|anotado|pronto))\b|\b(est[aá]|ficou|foi) (salv|registrad|criad|gravad|anotad)", re.I)
NUDGE = ("(Mensagem do sistema, não do usuário: você escreveu que fez uma mudança nos arquivos, mas nenhuma ferramenta de "
         "arquivo foi chamada nesta resposta, então nada foi gravado. Se o usuário pediu ou concordou, faça agora com as "
         "ferramentas (write_file etc.) e depois diga o que mudou. Se ainda não era para fazer, responda sem dizer que fez.)")


def claims_done(text: str) -> bool:
    return bool(CLAIM_RE.search(text or ""))


def make(project: Project, sid: str, done: list[dict]) -> list[Tool]:
    """The four tools for this project and answer; each change made is appended to `done` (Action.out())."""
    folder = project.folder

    async def record(kind: str, path: str, old: dict | None, new: str | None) -> dict:
        a = Action(project_id=project.id, session_id=sid, type=kind, path=path, status="executed", auto="plan",
                   old_content=(old or {}).get("content", ""), new_content=new, base_hash=(old or {}).get("hash", ""),
                   result="Gravado pela Emma" if kind == "edit" else "Apagado pela Emma (você confirmou)")
        res = await db.actions.insert_one(a.to_mongo())
        a.id = str(res.inserted_id)
        done.append(a.out())
        return a.out()

    def current(path: str) -> dict | None:
        try:
            return wr.read_file(folder, path) if wr.safe_path(folder, path).is_file() else None
        except HTTPException:
            return None

    async def list_files(args: dict) -> Outcome:
        sub = str(args.get("pasta") or args.get("path") or "").strip().strip("/")
        lines: list[str] = []

        def walk(nodes: list[dict]):
            for n in nodes:
                if len(lines) >= MAX_LIST:
                    return
                if n["type"] == "dir":
                    if n.get("ignored"):
                        continue
                    lines.append(n["path"] + "/")
                    walk(n.get("children") or [])
                else:
                    lines.append(n["path"])
        walk(wr.tree(folder))
        if sub:
            lines = [ln for ln in lines if ln == sub + "/" or ln.startswith(sub + "/")]
        if not lines:
            return Outcome("A pasta está vazia." if not sub else f"Nada em {sub}/.", "Pasta vazia")
        more = "\n(lista cortada)" if len(lines) >= MAX_LIST else ""
        return Outcome("\n".join(lines) + more, f"Olhou os arquivos ({len(lines)})")

    async def read_file(args: dict) -> Outcome:
        path = str(args.get("caminho") or args.get("path") or "").strip()
        try:
            f = wr.read_file(folder, path)
        except HTTPException as e:
            return Outcome(f"Erro: {e.detail} ({path}).", f"Não achou {path}", status="error")
        if f.get("binary") or f.get("too_large"):
            return Outcome(f"Erro: {path} é binário ou grande demais para ler.", f"Não deu para ler {path}", status="error")
        text = f["content"]
        cut = "\n[... cortado]" if len(text) > MAX_READ_CHARS else ""
        return Outcome(text[:MAX_READ_CHARS] + cut, f"Leu {path}")

    async def write_file(args: dict) -> Outcome:
        path = str(args.get("caminho") or args.get("path") or "").strip().lstrip("/")
        content = args.get("conteudo", args.get("content"))
        if not path or not isinstance(content, str):
            return Outcome("Erro: passe o caminho e o conteúdo completo do arquivo.", "Escrita sem caminho ou conteúdo", status="error")
        content = content.rstrip("\n") + "\n"
        old = current(path)
        if old and old.get("content") == content:
            return Outcome(f"OK: {path} já estava com esse conteúdo.", f"{path} sem mudança")
        try:
            wr.write_file(folder, path, content)
        except HTTPException as e:
            return Outcome(f"Erro: {e.detail} ({path}).", f"Não gravou {path}", status="error")
        await record("edit", path, old, content)
        n = content.count("\n")
        verb = "Atualizou" if old else "Criou"
        return Outcome(f"OK: {path} {'atualizado' if old else 'criado'} ({n} linhas).", f"{verb} {path} · {n} linhas")

    async def delete_file(args: dict) -> Outcome:
        path = str(args.get("caminho") or args.get("path") or "").strip().lstrip("/")
        old = current(path)
        if not old:
            return Outcome(f"Erro: {path} não existe.", f"{path} não existe", status="error")
        try:
            wr.delete_file(folder, path)
        except HTTPException as e:
            return Outcome(f"Erro: {e.detail} ({path}).", f"Não apagou {path}", status="error")
        await record("delete", path, old, None)
        return Outcome(f"OK: {path} apagado.", f"Apagou {path}")

    path_prop = {"type": "string", "description": "Caminho relativo à raiz do projeto, ex.: historia/personagens/aiko.md"}
    return [
        Tool("list_files", "Ver os arquivos", "Lista os arquivos e pastas do projeto (ou só de uma pasta).",
             {"type": "object", "properties": {"pasta": {"type": "string", "description": "Pasta (opcional); vazio = o projeto todo"}}, "required": []},
             list_files),
        Tool("read_file", "Ler arquivo", "Lê o conteúdo de um arquivo do projeto.",
             {"type": "object", "properties": {"caminho": path_prop}, "required": ["caminho"]}, read_file),
        Tool("write_file", "Escrever arquivo", "Cria um arquivo ou substitui o conteúdo inteiro de um que já existe (as pastas são criadas sozinhas).",
             {"type": "object", "properties": {"caminho": path_prop, "conteudo": {"type": "string", "description": "O conteúdo COMPLETO e final do arquivo"}},
              "required": ["caminho", "conteudo"]}, write_file, risk="act"),
        Tool("delete_file", "Apagar arquivo", "Apaga um arquivo do projeto (o usuário confirma antes).",
             {"type": "object", "properties": {"caminho": path_prop}, "required": ["caminho"]}, delete_file, risk="act", default="ask"),
    ]
