import { useApp } from "@/context/AppContext";
import { MODES } from "@/lib/modes";
import { modeIcon } from "@/lib/modeIcons";
import type { Mode, ModeRecipe } from "@/lib/types";

/** How a mode looks: its name, color and icon (from the Modos page), what it can do and some ideas
 *  to start. Everything colored by the mode (the switcher, the chat's body, the composer, the
 *  header glow) reads it from here, so a pink mode is pink everywhere. */
export type Look = { key: string; name: string; label: string; tagline: string; hex: string; icon: any; caps: { label: string; ok: boolean }[]; suggestions: string[] };

const ENGINE_LABEL = { chat: "Conversa", plan: "Plano", build: "Execução" } as const;
const SUGGESTIONS: Record<string, string[]> = {
  historia: ["Quero começar minha história: vou te contar a premissa", "Monte a ficha da personagem principal", "Escreva a primeira cena do capítulo 1 comigo"],
  aprendizado: ["Quero aprender um assunto novo: me ajuda a montar a trilha?", "Me faz um quiz do que vimos", "Revisa o que eu errei da última vez"],
  ideias: ["Brainstorm de ideias para um projeto pessoal", "Tenho uma ideia solta, me ajuda a desenvolver", "Escolhe comigo as 3 melhores ideias"],
  codigo: ["Explique o arquivo aberto", "Encontre o bug neste código", "Proponha uma melhoria pequena e segura"],
  hacking: ["Quero montar um laboratório de estudos", "Explique esta técnica e como se defender dela", "Me ajuda com este desafio de CTF"],
};

export const lookOf = (mode: Mode, recipe?: ModeRecipe | null): Look => {
  const base = MODES[mode] || MODES.chat;
  if (!recipe || mode === "workspace") {
    return { key: base.key, name: base.name, label: base.label, tagline: base.tagline, hex: base.hex, icon: base.icon, caps: base.caps, suggestions: base.suggestions };
  }
  const own = MODES[recipe.key as Mode];
  return {
    key: recipe.key, name: recipe.name, label: recipe.name, tagline: recipe.tagline || base.tagline, hex: recipe.color, icon: modeIcon(recipe.icon),
    caps: recipe.builtin && own ? own.caps : [
      { label: ENGINE_LABEL[recipe.engine], ok: true },
      { label: recipe.files ? (recipe.approval === "plan" ? "Arquivos · pelo plano" : "Arquivos · por arquivo") : "Arquivos", ok: recipe.files },
      { label: "Terminal", ok: recipe.terminal },
      { label: "Contexto do projeto", ok: recipe.context },
      { label: "Perguntas", ok: recipe.ask },
    ],
    suggestions: recipe.builtin && own ? own.suggestions : SUGGESTIONS[recipe.template] ?? [],
  };
};

/** The look of the mode chosen now. */
export const useLook = (): Look => {
  const { mode, modeId, recipes } = useApp();
  return lookOf(mode, modeId ? recipes.find((r) => r.key === modeId) : null);
};

/** The look of a message or session (the mode it was written in). */
export const useLookFor = (mode: Mode, modeId?: string | null): Look => {
  const { recipes } = useApp();
  return lookOf(mode, modeId ? recipes.find((r) => r.key === modeId) : null);
};

/** Workspace (editor, file tree, preview) only where some mode on here works with files or the terminal. */
export const useWorkspaceAvailable = (): boolean => {
  const { activeProject, recipes } = useApp();
  if (!activeProject) return false;
  if (!recipes.length) return true;
  return recipes.some((r) => r.enabled && !r.blocked?.length && (r.files || r.terminal));
};
