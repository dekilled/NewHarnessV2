import { Compass, Hammer, MessageSquare, Terminal } from "lucide-react";
import type { Mode } from "./types";

export interface ModeDef {
  key: Mode;
  label: string;
  name: string;
  tagline: string;
  icon: any;
  task: string;
  text: string;
  bg: string;
  border: string;
  dot: string;
  hex: string;
  requiresProject: boolean;
  caps: { label: string; ok: boolean }[];
  suggestions: string[];
}

export const MODES: Record<Mode, ModeDef> = {
  chat: {
    key: "chat", label: "Chat", name: "Chat Livre", tagline: "Conversa & raciocínio", icon: MessageSquare, task: "chat",
    text: "text-indigo-300", bg: "bg-indigo-500/10", border: "border-indigo-500/40", dot: "bg-indigo-400", hex: "#818cf8",
    requiresProject: false,
    caps: [{ label: "Conversa livre", ok: true }, { label: "Contexto RAG", ok: true }, { label: "Propor edições", ok: false }, { label: "Comandos", ok: false }],
    suggestions: ["Me ajude a pensar o escopo de um app de receitas", "Explique a diferença entre RAG lexical e vetorial", "Brainstorm de nomes para uma história de ficção científica"],
  },
  plan: {
    key: "plan", label: "Plan", name: "Planejar", tagline: "Arquitetura & specs", icon: Compass, task: "planner",
    text: "text-emerald-300", bg: "bg-emerald-500/10", border: "border-emerald-500/40", dot: "bg-emerald-400", hex: "#34d399",
    requiresProject: false,
    caps: [{ label: "Planos estruturados", ok: true }, { label: "Contexto RAG", ok: true }, { label: "Registrar decisões", ok: true }, { label: "Propor edições", ok: false }],
    suggestions: ["Planeje uma seção de depoimentos para a landing", "Quais os riscos de adicionar autenticação agora?", "Quebre este projeto em marcos de 1 semana"],
  },
  build: {
    key: "build", label: "Build", name: "Construir", tagline: "Geração & diffs", icon: Hammer, task: "coder",
    text: "text-cyan-300", bg: "bg-cyan-500/10", border: "border-cyan-500/40", dot: "bg-cyan-400", hex: "#22d3ee",
    requiresProject: true,
    caps: [{ label: "Propor edições", ok: true }, { label: "Propor comandos", ok: true }, { label: "Aplicar sem aprovação", ok: false }, { label: "Fora da pasta raiz", ok: false }],
    suggestions: ["Adicione um footer ao index.html", "Crie um arquivo CHANGELOG.md inicial", "Liste os arquivos do projeto com um comando"],
  },
  workspace: {
    key: "workspace", label: "Workspace", name: "Workspace", tagline: "Editor & sandbox", icon: Terminal, task: "coder",
    text: "text-cyan-300", bg: "bg-cyan-500/10", border: "border-cyan-500/40", dot: "bg-cyan-400", hex: "#22d3ee",
    requiresProject: true,
    caps: [{ label: "Arquivo aberto no contexto", ok: true }, { label: "Propor edições", ok: true }, { label: "Terminal safe", ok: true }, { label: "Aplicar sem aprovação", ok: false }],
    suggestions: ["Melhore a acessibilidade deste arquivo", "Explique o arquivo aberto", "Refatore o CSS aberto com variáveis"],
  },
};

export const MODE_LIST = Object.values(MODES);
