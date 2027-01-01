"""The project's files as tools (one conversation: talking and doing, no chat/build modes).

Emma writes and deletes the project's files by calling tools in the chat loop (routes_chat; reading: project_tools),
so what she says she did is what a tool answered: a file is written only when write_file returns OK.
Writing (creating or replacing a file) runs at once; deleting asks the user first (permission "ask").
Every change is saved as an executed Action with the content before it, so "desfaz isso" puts the
answer's changes back (modes.undo_plan, the same as a build).
"""
import re

from fastapi import HTTPException

import workspace_runtime as wr
from core import Action, Project, db
from project_tools import is_secret
from tools import Outcome, Tool

NAMES = ("write_file", "delete_file")  # reading is project_tools.py

RULES = """ARQUIVOS DO PROJETO: você trabalha direto nos arquivos com as ferramentas list_files, read_file, write_file (cria ou substitui o arquivo inteiro) e delete_file (o usuário confirma antes).
- Quando for só conversa, converse. Quando o usuário pedir algo ou concordar com algo que você propôs ("manda ver", "vai", "pode", "faz", "bora"), FAÇA na mesma resposta, chamando as ferramentas até terminar a tarefa inteira.
- Antes de mudar um arquivo que já existe, leia-o (read_file) e escreva a versão completa, mantendo o que não era para mudar (os números de linha do read_file não fazem parte do texto). Use list_files para ver o que já existe.
- Caminhos relativos à raiz do projeto, sem o nome da pasta do projeto.
- Depois de fazer, diga em poucas frases o que mudou (sem repetir o conteúdo dos arquivos). Se uma ferramenta der erro, diga qual e tente corrigir.
- Não use mais blocos <<<HARNESS:EDIT>>> ou <<<HARNESS:DELETE>>>: arquivos só pelas ferramentas."""
FINAL_RULE = ("REGRA FINAL: pedido ou acordo para fazer algo = use as ferramentas na mesma resposta. Nunca diga que criou, "
              "salvou, escreveu ou atualizou algo sem a ferramenta ter respondido OK nesta resposta.")


def make(project: Project, sid: str, done: list[dict], seen: dict) -> list[Tool]:
    """The two tools for this project and answer; each change made is appended to `done` (Action.out()).
    `seen` is what she read in this answer (project_tools.SEEN): a whole file is only replaced by who saw it whole."""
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

    async def write_file(args: dict) -> Outcome:
        path = str(args.get("caminho") or args.get("path") or "").strip().lstrip("/")
        content = args.get("conteudo", args.get("content"))
        if not path or not isinstance(content, str):
            return Outcome("Erro: passe o caminho e o conteúdo completo do arquivo.", "Escrita sem caminho ou conteúdo", status="error")
        content = content.rstrip("\n") + "\n"
        if re.match(r"1: .*\n2: .*\n3: ", content):
            return Outcome("Erro: o conteúdo veio com os números de linha do read_file. Escreva de novo, só o texto do arquivo.", f"Não gravou {path}: veio com números de linha", status="error")
        old = current(path)
        if old and is_secret(path):
            return Outcome(f"Erro: {path} guarda chaves e senhas, e você não pode ler o que já está nele. Diga ao usuário o que acrescentar lá.", f"Não mexeu em {path}: guarda segredos", status="error")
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
        try:
            wr.write_file(folder, path, content)
        except HTTPException as e:
            return Outcome(f"Erro: {e.detail} ({path}).", f"Não gravou {path}", status="error")
        await record("edit", path, old, content)
        seen[path] = (wr.sha(content), set(range(1, content.count("\n") + 2)))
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
        Tool("write_file", "Escrever arquivo", "Cria um arquivo ou substitui o conteúdo inteiro de um que já existe (as pastas são criadas sozinhas).",
             {"type": "object", "properties": {"caminho": path_prop, "conteudo": {"type": "string", "description": "O conteúdo COMPLETO e final do arquivo"}},
              "required": ["caminho", "conteudo"]}, write_file, risk="act"),
        Tool("delete_file", "Apagar arquivo", "Apaga um arquivo do projeto (o usuário confirma antes).",
             {"type": "object", "properties": {"caminho": path_prop}, "required": ["caminho"]}, delete_file, risk="act", default="ask"),
    ]
