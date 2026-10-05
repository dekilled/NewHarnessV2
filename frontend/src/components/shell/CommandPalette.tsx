import { openShortcuts } from "@/components/shell/ShortcutsDialog";
import { Fragment, ReactNode, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, MessageSquareText } from "lucide-react";
import { api } from "@/lib/api";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useApp } from "@/context/AppContext";
import { useSwitchItems } from "@/components/shell/ModeSwitcher";
import { SkillRunDialog } from "@/components/skills/SkillRunDialog";
import type { Skill } from "@/lib/types";

type SearchHit = {
  kind: "message" | "session";
  session_id: string;
  session_title: string;
  project_id: string | null;
  project_name: string;
  message_id: string | null;
  role: "user" | "assistant" | null;
  snippet: string;
  marks: [number, number][];
  created_at: string;
};

const Marked = ({ text, marks }: { text: string; marks: [number, number][] }) => {
  const parts: ReactNode[] = [];
  let at = 0;
  marks.forEach(([s, e], i) => {
    if (s > at) parts.push(<Fragment key={`t${i}`}>{text.slice(at, s)}</Fragment>);
    parts.push(<mark key={`m${i}`} className="bg-indigo-500/30 text-indigo-100 rounded-sm px-0.5">{text.slice(s, e)}</mark>);
    at = e;
  });
  parts.push(<Fragment key="end">{text.slice(at)}</Fragment>);
  return <>{parts}</>;
};

const when = (iso: string) => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "2-digit" });
};

/** Message and session-title search on the backend, debounced; stale answers are dropped. */
const useConversationSearch = (query: string, enabled: boolean) => {
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    const q = query.trim();
    const mine = ++seq.current;
    if (!enabled || q.length < 2) {
      setHits([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const t = setTimeout(() => {
      api.get<SearchHit[]>("/search", { params: { q } })
        .then(({ data }) => mine === seq.current && setHits(data))
        .catch(() => mine === seq.current && setHits([]))
        .finally(() => mine === seq.current && setLoading(false));
    }, 250);
    return () => clearTimeout(t);
  }, [query, enabled]);
  return { hits, loading };
};

export const CommandPalette = () => {
  const { paletteOpen, setPaletteOpen, projects, activeProject, setActiveProjectId, setMode, sessions, setActiveSessionId, setFocusMessageId, skills, togglePanel, setBottomTab } = useApp();
  const modeItems = useSwitchItems();
  const [skill, setSkill] = useState<Skill | null>(null);
  const [query, setQuery] = useState("");
  const { hits, loading } = useConversationSearch(query, paletteOpen);
  const navigate = useNavigate();

  useEffect(() => {
    if (!paletteOpen) setQuery("");
  }, [paletteOpen]);

  const openHit = (h: SearchHit) =>
    go(() => {
      if ((h.project_id ?? null) !== (activeProject?.id ?? null)) setActiveProjectId(h.project_id ?? null);
      setActiveSessionId(h.session_id);
      setFocusMessageId(h.message_id);
    });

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
          <CommandInput value={query} onValueChange={setQuery} placeholder="Buscar nas conversas, projetos, skills, ações…" data-testid="command-palette-input" />
          <CommandList className="max-h-[60vh]">
            <CommandEmpty>{loading ? "Buscando…" : "Nada encontrado."}</CommandEmpty>
            {(hits.length > 0 || (loading && query.trim().length >= 2)) && (
              <CommandGroup heading={<span className="inline-flex items-center gap-1.5">Conversas {loading && <Loader2 className="!w-3 !h-3 animate-spin" />}</span>} data-testid="palette-search-results">
                {hits.map((h) => (
                  // The query is part of the value so cmdk's own filter always keeps backend hits.
                  <CommandItem key={`${h.kind}-${h.message_id ?? h.session_id}`} value={`conversa ${h.kind} ${h.message_id ?? h.session_id} ${query}`} onSelect={() => openHit(h)}
                    data-testid={`palette-hit-${h.message_id ?? h.session_id}`} className="items-start gap-2">
                    <MessageSquareText className="!w-4 !h-4 mt-0.5 shrink-0 text-slate-500" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="text-slate-300 truncate">{h.session_title}</span>
                        {h.project_name && <span className="truncate shrink-[2]">· {h.project_name}</span>}
                        <span className="ml-auto shrink-0">{when(h.created_at)}</span>
                      </div>
                      <div className="text-[12.5px] leading-snug text-slate-400 line-clamp-2 break-words">
                        {h.role && <span className="text-slate-500">{h.role === "user" ? "Você: " : "Lumna: "}</span>}
                        <Marked text={h.snippet} marks={h.marks} />
                      </div>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandGroup heading="Modos">
              {modeItems.map((m) => (
                <CommandItem key={m.key} value={`modo ${m.label} ${m.tagline}`} onSelect={() => go(() => setMode(m.engine, m.key === "workspace" ? null : m.key))} data-testid={`palette-mode-${m.key}`}>
                  <m.icon className="w-4 h-4 mr-2" style={{ color: m.color }} /> {m.label}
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
              <CommandItem value="ação atalhos teclado keyboard" onSelect={() => go(openShortcuts)} data-testid="palette-open-shortcuts">Atalhos do teclado</CommandItem>
              <CommandItem value="ação modos painel criar modo" onSelect={() => go(() => navigate("/modos"))} data-testid="palette-open-modes">Modos</CommandItem>
              <CommandItem value="ação comandos assistente registro" onSelect={() => go(() => navigate("/comandos"))} data-testid="palette-open-commands">Comandos do assistente</CommandItem>
            </CommandGroup>
          </CommandList>
        </div>
      </CommandDialog>
      {skill && <SkillRunDialog skill={skill} onClose={() => setSkill(null)} />}
    </>
  );
};
