"""Emma's file tools in the Chat, outside any project (single chat, first part).

The same tools as inside a project (project_tools, file_tools), each call saying which project it is for.
From here she reads any project; what she changes stays inside the folder of one. The project of a call is,
in order: the one she names, the one at the start of the path, the one this conversation is working on, or
the only one there is. With none of those the tool answers with the list, and she picks or asks.
Reading another project (an example to follow) never changes where she works: `work` is where a change goes
when she doesn't say, and only he (by its name) or a new project moves it. In doubt, a change has to say where.
Something new that belongs to none gets a project of its own (create_project): it lives in its own folder.
"""
import asyncio
import copy
import re
import unicodedata
from dataclasses import replace
from typing import Optional

from fastapi import BackgroundTasks, HTTPException

import app_tools
import artifacts
import file_tools
import git_tools
import modes
import project_tools
import shell_tools
import workspace_runtime as wr
from core import Project, db, oid
from github import REPO_RE, clone_repo
from rag import index_project
from terminal_log import CURRENT_PROJECT
from tools import REGISTRY, Ask, Outcome, Tool

NAMES = ("list_projects", "create_project", "show_screen", "git_clone")
COMMANDS = (*shell_tools.NAMES, *app_tools.NAMES, *git_tools.NAMES)  # only where the project has the terminal
MAX_NAMED = 40  # projects named in the system prompt; list_projects has them all

RULES = """PROJETOS E ARQUIVOS, DAQUI DO CHAT: cada projeto é uma pasta. Daqui você lê qualquer projeto e muda os arquivos dele, com as mesmas ferramentas de dentro do projeto. Não existe outro modo nem outra tela para isso: nunca mande o usuário trocar de modo ou abrir o projeto para você trabalhar.
- Diga o projeto em "projeto" (nome ou pasta) e o caminho a partir da raiz dele. Sem "projeto", vale o que já está em uso nesta conversa.
- Ler outro projeto como exemplo não muda onde você trabalha: o que você grava continua indo para o projeto em uso. Para aproveitar um arquivo de outro projeto, traga com copy_file (de_projeto).
- Qual projeto: o que ele disse ou o que a conversa deixa claro. Se dois servirem mesmo, pergunte em uma frase. Tudo o que você grava fica dentro da pasta de um projeto.
- Algo novo para guardar que não é de nenhum projeto (um app, uma história, anotações): crie um com create_project, nome curto, grave lá e conte o nome. Se ele só quer ler aqui (uma ideia, um texto curto, uma explicação), responda na conversa, sem criar nada.
- Para ler um repositório inteiro do GitHub dele: se já está entre os projetos, use esse, com git_branch para trazer o ramo que ele quer; se não está, git_clone. Não peça para ele clonar nem leia arquivo por arquivo pela internet."""
OBSERVE_RULES = """PROJETOS E ARQUIVOS, DAQUI DO CHAT: cada projeto é uma pasta. Daqui você lê qualquer projeto com as ferramentas; diga qual em "projeto" (nome ou pasta). Não existe outro modo para isso: nunca mande o usuário trocar de modo.
- Neste perfil você não roda comandos: nunca diga que rodou ou testou."""
OBSERVE_PATH = 'Daqui do Chat, comece o path da proposta pela pasta do projeto: path="pasta-do-projeto/caminho/relativo.ext".'


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", str(s or "").lower()).encode("ascii", "ignore").decode()
    return " ".join(re.findall(r"[a-z0-9]+", s))


def _wanted(args: dict) -> tuple[str, str]:
    """(owner/name, branch) from what she wrote, an address included."""
    repo = re.sub(r"^(?:https?://)?(?:www\.)?github\.com/|(?:\.git)?/*$", "", str(args.get("repositorio") or "").strip())
    return repo, str(args.get("ramo") or "").strip()


class Desk:
    """The projects within reach of one answer, and the one in use."""

    def __init__(self, projects: list[Project], sid: str, done: list[dict], editing: list[str], editing_in: Optional[str]):
        self.projects, self.sid, self.done = projects, sid, done
        self.editing, self.editing_in = editing, editing_in
        self.text = ""  # his message
        self.focus: Optional[Project] = None  # the one she looks at when a call doesn't say
        self.work: Optional[Project] = None   # the one she changes when a call doesn't say
        self.kept = False             # the conversation already had one where she writes
        self.doubt = False            # he named a project that isn't the one in use: a change has to say which
        self.settled = False          # she has written in this answer: where the work is no longer moves
        self.named = False            # the message itself says which project
        self.created: list[str] = []  # projects made in this answer
        self.moved: Optional[Project] = None  # the conversation went to live in this one (it was made here)
        self.screens: list[dict] = []  # shown in the conversation, without a project (artifacts.py)
        self.seen: dict[str, dict] = {}  # project id -> what she read there (project_tools.SEEN)
        self.used: list[Project] = []

    @classmethod
    async def open(cls, session, text: str, done: list[dict], editing: list[str], editing_in: Optional[str]) -> "Desk":
        docs = await db.projects.find().sort("created_at", 1).to_list(500)
        desk = cls([Project.from_mongo(d) for d in docs], session.id, done, editing, editing_in)
        desk.text = text
        desk.focus = desk.mentioned(text)
        desk.named = bool(desk.focus)
        by_id = {p.id: p for p in desk.projects}
        desk.work = by_id.get(session.work_project)
        desk.kept = bool(desk.work)
        all_named = desk.all_mentioned(text)
        if desk.work in all_named:
            desk.focus = desk.work  # "no Receitas, faz igual ao NewHarness": the one in use, named too
        desk.doubt = bool(desk.focus) and (desk.focus is not desk.work if desk.work else len(all_named) > 1)
        if desk.focus and not desk.work and not desk.doubt:
            desk.work = desk.focus
        desk.focus = desk.focus or desk.work or by_id.get(session.read_project)
        return desk

    def all_mentioned(self, text: str) -> list[Project]:
        """Every project he names, the longest name first; a name inside another ("loja" in "loja nova") doesn't count."""
        said, out = f" {norm(text)} ", []
        for n, p in sorted(((n, p) for p in self.projects for n in {norm(p.name), norm(p.folder)} if len(n) > 2), key=lambda x: -len(x[0])):
            if f" {n} " in said:
                said = said.replace(f" {n} ", "  ")
                out += [p] if p not in out else []
        return out

    def mentioned(self, text: str) -> Optional[Project]:
        """The project he names in the message (the longest name wins: "loja nova" before "loja")."""
        return next(iter(self.all_mentioned(text)), None)

    def find(self, name: str) -> Optional[Project]:
        want = norm(name)
        exact = [p for p in self.projects if want in (norm(p.folder), norm(p.name))]
        if exact:
            return exact[0]
        near = [p for p in self.projects if want and (want in norm(p.name) or want in norm(p.folder))]
        return near[0] if len(near) == 1 else None

    def by_path(self, path) -> Optional[Project]:
        first = re.sub(r"^(?:\./|/)+", "", str(path or "").strip().strip("`\"'")).split("/")[0]
        return next((p for p in self.projects if p.folder == first), None)

    def pick(self, args: dict, acts: bool = False) -> Project | Outcome:
        name = args.get("projeto") or args.get("project")
        # "src/app.py" of the project in use comes before another project that happens to be called "src".
        raw = args.get("caminho") or args.get("path") or args.get("pasta") or args.get("para")
        mine = self.target() if acts else self.focus
        here = mine and raw and wr.safe_path(mine.folder, project_tools._rel(mine.folder, raw)).exists()
        p = self.find(str(name)) if name else (None if here else self.by_path(raw)) or mine or (self.projects[0] if len(self.projects) == 1 else None)
        if p:
            return p
        if acts and not name and (two := list(dict.fromkeys(x for x in (self.work, self.focus, *self.used) if x))):
            return Outcome(f"Erro: nada foi feito. Diga em \"projeto\" onde é: {' ou '.join(f'{x.name} (pasta {x.folder})' for x in two)}.", "Faltou dizer o projeto", status="error")
        have = ", ".join(f"{x.name} (pasta {x.folder})" for x in self.projects[:MAX_NAMED]) or "nenhum ainda"
        if name:
            return Outcome(f"Erro: não há projeto \"{name}\". Os que existem: {have}.", f"Não achou o projeto {name}", status="error")
        return Outcome(f"Erro: diga em \"projeto\" de qual é. Os que existem: {have}.", "Faltou dizer o projeto", status="error")

    def target(self) -> Optional[Project]:
        """Where a change goes when she doesn't say, or None when it could be more than one."""
        if self.doubt:
            return None
        return self.work or (self.focus if all(x is self.focus for x in self.used) else None)

    async def use(self, p: Project, acted: bool = False, wrote: bool = False):
        """What she reads is only what she looks at. A change settles where the work is, but never moves it to
        another project by itself (cleaning something up there is not moving): he has to have named that one."""
        if p not in self.used:
            self.used.append(p)
        keep = {}
        if (acted and not self.work) or (wrote and not self.settled and (p is self.work or p.folder in self.created or p in self.all_mentioned(self.text))):
            self.work = self.focus = p
            self.doubt, self.settled = False, self.settled or wrote
            keep = {"work_project": p.id}
        elif not self.kept:  # the one he named comes before the others she looked at on the way
            self.focus = self.work or p
            keep = {"read_project": self.focus.id}
        if keep:
            await db.sessions.update_one({"_id": oid(self.sid)}, {"$set": keep})

    def changed(self) -> list[str]:
        """What is different on the disk, in every project touched in this answer (a new project counts)."""
        out = self.created + [f"{x['title']}.html" for x in self.screens]
        for p in self.projects:
            out += file_tools.changed(p.folder, [d for d in self.done if d["project_id"] == p.id])
        return out

    def folders(self) -> list[str]:
        """Where a "arquivo:linha" of hers may be."""
        return [p.folder for p in self.used or ([self.focus] if self.focus else [])]

    def tools(self, cfg, writes: bool, profile: str = "build") -> list[Tool]:
        from tools import permission
        base = [REGISTRY[n] for n in project_tools.READ_TOOLS if permission(cfg, n) != "off"]
        out = [self._tool(t) for t in base]
        out.append(Tool("list_projects", "Ver os projetos", "Lista todos os projetos do usuário, com a pasta e a descrição de cada um.", {"type": "object", "properties": {}}, self._list))
        out.append(Tool("show_screen", "Mostrar tela", "Mostra na conversa uma tela de verdade, que o usuário abre, usa e baixa: protótipo, layout, ideia visual, página, calculadora, joguinho. Para algo que não é de um projeto (num projeto, grave o .html nele).",
                        {"type": "object", "properties": {"titulo": {"type": "string", "description": "Nome curto"}, "descricao": {"type": "string", "description": "O que é, em poucas palavras"},
                                                          "html": {"type": "string", "description": "A página completa, com estilo e código dentro, bonita e funcionando na largura de um celular"}}, "required": ["titulo", "html"]}, self._screen))
        if writes:
            shape = Project(name="", folder="x")  # only for the names and parameters; each call makes its own
            out += [self._tool(t) for t in file_tools.make(shape, self.sid, [], {}, other=self.find)]
            self.profile = profile
            out += [self._tool(t) for t in shell_tools.make(shape, self.sid, [], profile) + app_tools.make(shape, self.sid, [], profile) + git_tools.make(shape, profile)]
            out.append(Tool("create_project", "Criar projeto", "Cria um projeto novo, com uma pasta própria e vazia. Só para algo novo que não é de nenhum projeto que já existe.",
                            {"type": "object", "properties": {"nome": {"type": "string", "description": "Nome curto, ex.: Loja de bolos"},
                                                              "descricao": {"type": "string", "description": "O que é, em uma frase"}}, "required": ["nome"]}, self._create, risk="act"))
            out.append(Tool("git_clone", "Clonar repositório", "Traz um repositório inteiro do GitHub dele como projeto novo, para ler e trabalhar (o app pergunta). Se ele já está entre os projetos, não clone: use-o, e git_branch para outro ramo.",
                            {"type": "object", "properties": {"repositorio": {"type": "string", "description": "dono/nome"}, "ramo": {"type": "string", "description": "Sem ele: o principal"}}, "required": ["repositorio"]},
                            self._clone, risk="act", gate=self._clone_gate))
        return out

    def _tool(self, t: Tool) -> Tool:
        acts = t.risk == "act"
        params = copy.deepcopy(t.params)
        params["properties"] = {"projeto": {"type": "string", "description": "Nome ou pasta do projeto (sem ele: o que está em uso nesta conversa)"}, **params["properties"]}

        async def run(args: dict) -> Outcome:
            try:
                p = self.pick(args, acts)
                if isinstance(p, Outcome):
                    return p
                seen = self.seen.setdefault(p.id, {})
                CURRENT_PROJECT.set(p.id)
                project_tools.SEEN.set(seen)
                tool = t
                if t.name in file_tools.NAMES:
                    editing = self.editing if self.editing_in == p.id else []
                    tool = next(x for x in file_tools.make(p, self.sid, self.done, seen, editing, self.text, self.find) if x.name == t.name)
                if t.name in COMMANDS:
                    tool = self._shell(p, t.name)
                o = await tool.run(args)
            except HTTPException as e:
                return Outcome(f"Erro: {e.detail}.", str(e.detail), status="error")
            if o.status == "ok" or o.run:
                await self.use(p, acts, t.name in file_tools.NAMES)
            return replace(o, content=f"[projeto {p.name}] {o.content}", summary=f"{o.summary} · {p.name}")
        if t.name not in COMMANDS:
            return replace(t, params=params, run=run)

        async def gate(args: dict, outside: bool):
            p = self.pick(args, acts)
            if isinstance(p, Outcome):
                return p
            if "terminal" not in (await modes.mode_of(p.id)).tools:
                return Outcome(f"Erro: comandos não estão ligados no projeto {p.name}.", f"Sem comandos no projeto {p.name}", status="error")
            gate = self._shell(p, t.name).gate
            v = await gate(args, outside) if gate else None
            return replace(v, shown=f"{v.shown}   ({p.name})") if isinstance(v, Ask) else v

        async def allowed(args: dict, always: bool):
            if (ok := self._shell(self.pick(args, acts), t.name).allowed):
                await ok(args, always)
        return replace(t, params=params, run=run, gate=gate, allowed=allowed)

    def _shell(self, p: Project, name: str) -> Tool:
        if name in git_tools.NAMES:
            return next(x for x in git_tools.make(p, self.profile) if x.name == name)
        make = shell_tools.make if name in shell_tools.NAMES else app_tools.make
        return next(x for x in make(p, self.sid, self.done, self.profile) if x.name == name)

    async def _list(self, args: dict) -> Outcome:
        rows = [f"- {p.name} (pasta {p.folder})" + (f": {p.description[:160]}" if p.description else "") for p in self.projects]
        return Outcome("\n".join(rows) or "Ainda não há nenhum projeto.", f"Olhou os projetos · {len(rows)}")

    async def _create(self, args: dict) -> Outcome:
        from routes_projects import ProjectIn, create_project, slug
        name = " ".join(str(args.get("nome") or args.get("name") or "").split())[:60]
        if not norm(name):
            return Outcome("Erro: diga o nome do projeto.", "Projeto sem nome", status="error")
        if (p := next((x for x in self.projects if norm(x.name) == norm(name)), None)):
            return Outcome(f"Erro: o projeto {p.name} já existe (pasta {p.folder}). Trabalhe nele, ou use outro nome se for outra coisa.", f"{p.name} já existe", status="error")
        # Never a folder that is already on the disk: it may hold something he hasn't connected.
        folder = base = slug(unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode())
        n = 2
        while wr.project_root(folder).exists() or any(x.folder == folder for x in self.projects):
            folder, n = f"{base}-{n}", n + 1
        bg = BackgroundTasks()
        made = await create_project(ProjectIn(name=name, folder=folder, description=str(args.get("descricao") or "")[:300]), bg)
        _later(bg())
        p = Project.from_mongo(await db.projects.find_one({"_id": oid(made["id"])}))
        self.projects.append(p)
        self.created.append(p.folder)
        self.settled = False  # the new one is where the work is now
        await self.use(p, True, True)
        # The conversation became a project: it leaves the Chat and goes on there, with everything she does from here.
        await db.sessions.update_one({"_id": oid(self.sid)}, {"$set": {"project_id": p.id}})
        self.moved = p
        return Outcome(f"OK: projeto {p.name} criado, na pasta {p.folder}, vazia. Agora grave os arquivos nele.", f"Criou o projeto {p.name}")

    async def _clone_gate(self, args: dict, outside: bool):
        repo, branch = _wanted(args)
        if not REPO_RE.match(repo):
            return Outcome("Erro: diga o repositório como dono/nome.", "Faltou o repositório", status="error")
        return Ask("traz um repositório do GitHub como projeto novo", shown=f"git clone {repo}" + (f"   (ramo {branch})" if branch else ""))

    async def _clone(self, args: dict) -> Outcome:
        repo, branch = _wanted(args)
        try:
            p = await clone_repo(repo, branch)
        except HTTPException as e:
            return Outcome(f"Erro: {e.detail}.", str(e.detail)[:140], status="error")
        _later(index_project(p))
        self.projects.append(p)
        await self.use(p)
        return Outcome(f"OK: {repo} clonado no projeto {p.name} (pasta {p.folder}). Leia com list_files, search_code e read_file.", f"Clonou {repo}" + (f" · {branch}" if branch else ""))

    async def _screen(self, args: dict) -> Outcome:
        title = " ".join(str(args.get("titulo") or "").split())[:80]
        page = str(args.get("html") or "").strip()
        if not title or not re.search(r"<(?:html|body|div|main|canvas|svg|section)\b", page, re.I):
            return Outcome("Erro: mande titulo e html, com a página completa.", "Tela sem conteúdo", status="error")
        if len(page) > artifacts.MAX_PAGE:
            return Outcome("Erro: a página passou do tamanho.", "Tela grande demais", status="error")
        self.screens = [x for x in self.screens if x["title"] != title]  # the same one again: corrected
        self.screens.append(await artifacts.keep_screen(title, " ".join(str(args.get("descricao") or "").split())[:160], page))
        return Outcome("OK: a tela vai junto com a sua resposta, com a miniatura e os botões Abrir e Baixar. Não repita o código. Você ainda não a viu aberta: não diga que testou.", f"Desenhou: {title}")

    def prompt(self, writes: bool) -> str:
        shown = [p for p in self.projects if p is not self.focus][-MAX_NAMED:]
        names = "; ".join(f"{p.name} (pasta {p.folder})" for p in shown)
        more = " e outros (list_projects mostra todos)" if len(shown) + bool(self.focus) < len(self.projects) else ""
        parts = [RULES if writes else OBSERVE_RULES]
        if writes:
            parts.append(file_tools.HOW)
            parts.append(shell_tools.prompt(self.focus.folder) if self.focus else shell_tools.RULES)
            parts.append(app_tools.prompt(self.focus) if self.focus else app_tools.RULES)
            parts.append(git_tools.RULES)
        else:
            parts.append(file_tools.OBSERVE_RULES + "\n" + OBSERVE_PATH)
        if self.focus:
            p = self.focus
            parts.append(f"PROJETO EM USO NESTA CONVERSA: {p.name} (pasta '{p.folder}'). {p.description}".strip())
            if self.doubt and writes:
                parts.append((f"Até aqui o trabalho era no projeto {self.work.name}, e a mensagem fala em {p.name}. " if self.work else "A mensagem fala em mais de um projeto. ")
                             + "Veja se um deles é só exemplo, e diga \"projeto\" em toda gravação e comando.")
            if p.system_prompt:
                parts.append(f"DIRETRIZES DO PROJETO {p.name} (quando trabalhar nele):\n{p.system_prompt}")
        parts.append((f"{'OUTROS PROJETOS' if self.focus else 'PROJETOS'}: {names}{more}." if names else "Ainda não há projetos." if not self.focus else "Não há outros projetos."))
        return "\n\n".join(parts)


_running: set = set()


def _later(coro):
    t = asyncio.create_task(coro)
    _running.add(t)
    t.add_done_callback(_running.discard)
