import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useApp } from "@/context/AppContext";
import { MODE_LIST } from "@/lib/modes";
import { SkillRunDialog } from "@/components/skills/SkillRunDialog";
import type { Skill } from "@/lib/types";

export const CommandPalette = () => {
  const { paletteOpen, setPaletteOpen, projects, setActiveProjectId, setMode, sessions, setActiveSessionId, skills, togglePanel, setBottomTab } = useApp();
  const [skill, setSkill] = useState<Skill | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(!paletteOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paletteOpen, setPaletteOpen]);

  const go = (fn: () => void) => {
    setPaletteOpen(false);
    fn();
  };

  return (
    <>
      <CommandDialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <div data-testid="command-palette">
          <CommandInput placeholder="Buscar projeto, modo, sessão, skill ou ação…" data-testid="command-palette-input" />
          <CommandList className="max-h-[60vh]">
            <CommandEmpty>Nada encontrado.</CommandEmpty>
            <CommandGroup heading="Modos">
              {MODE_LIST.map((m) => (
                <CommandItem key={m.key} value={`modo ${m.name} ${m.label}`} onSelect={() => go(() => setMode(m.key))} data-testid={`palette-mode-${m.key}`}>
                  <m.icon className={`w-4 h-4 mr-2 ${m.text}`} /> {m.name}
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandGroup heading="Projetos">
              <CommandItem value="projeto chat livre" onSelect={() => go(() => setActiveProjectId(null))}>Chat livre</CommandItem>
              {projects.map((p) => (
                <CommandItem key={p.id} value={`projeto ${p.name} ${p.folder}`} onSelect={() => go(() => setActiveProjectId(p.id))} data-testid={`palette-project-${p.folder}`}>{p.name}</CommandItem>
              ))}
            </CommandGroup>
            <CommandGroup heading="Sessões">
              {sessions.slice(0, 15).map((s) => (
                <CommandItem key={s.id} value={`sessão ${s.title} ${s.id}`} onSelect={() => go(() => setActiveSessionId(s.id))}>{s.title}</CommandItem>
              ))}
            </CommandGroup>
            <CommandGroup heading="Skills">
              {skills.map((s) => (
                <CommandItem key={s.id} value={`skill ${s.name}`} onSelect={() => go(() => setSkill(s))} data-testid={`palette-skill-${s.id}`}>{s.name}</CommandItem>
              ))}
            </CommandGroup>
            <CommandGroup heading="Ações">
              <CommandItem value="ação nova sessão" onSelect={() => go(() => setActiveSessionId(null))}>Nova sessão</CommandItem>
              <CommandItem value="ação aprovações pendentes" onSelect={() => go(() => setBottomTab("approvals"))}>Ver aprovações</CommandItem>
              <CommandItem value="ação git dependências github" onSelect={() => go(() => setBottomTab("git"))}>Git & dependências</CommandItem>
              <CommandItem value="ação alternar barra lateral" onSelect={() => go(() => togglePanel("left"))}>Alternar barra lateral</CommandItem>
              <CommandItem value="ação alternar painel contexto rag" onSelect={() => go(() => togglePanel("right"))}>Alternar painel de contexto</CommandItem>
              <CommandItem value="ação configuração config" onSelect={() => go(() => navigate("/config"))} data-testid="palette-open-config">Abrir configuração</CommandItem>
            </CommandGroup>
          </CommandList>
        </div>
      </CommandDialog>
      {skill && <SkillRunDialog skill={skill} onClose={() => setSkill(null)} />}
    </>
  );
};
