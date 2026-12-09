// Sidebar → Projetos: one group per project. The open one is expanded and lit in its color, with its
// conversations; the others stay folded and quiet. A tap on a folded one opens that project.
import { useState } from "react";
import { ChevronDown, ChevronRight, MessagesSquare, Plus, Settings } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { NewProjectDialog } from "./NewProjectDialog";
import { ProjectSettingsDialog } from "./ProjectSettingsDialog";
import { NewChatButton, SessionRow } from "./ChatTab";
import type { Project } from "@/lib/types";

const COLORS = ["#8b7cff", "#f472b6", "#22d3ee", "#fbbf24", "#34d399", "#fb7185", "#a78bfa", "#60a5fa"];
/** A steady color per project (from its id), until projects have one of their own. */
export const projectColor = (id: string) => COLORS[[...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];

export const ProjectsTab = () => {
  const { projects, activeProject, setActiveProjectId, sessions } = useApp();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [folded, setFolded] = useState(false);  // the open project, folded by hand
  return (
    <div className="p-3 space-y-1.5" data-testid="sidebar-projects-tab">
      <button onClick={() => setCreating(true)} data-testid="new-project-btn"
        className="w-full flex items-center justify-center gap-2 h-10 rounded-xl border border-line-strong text-fg-soft text-[13px] hover:bg-surface-raised/50 transition-colors">
        <Plus className="w-4 h-4" /> Novo projeto
      </button>
      <button data-testid="project-item-free-chat" onClick={() => setActiveProjectId(null)}
        className={`w-full flex items-center gap-2.5 rounded-xl px-3 h-10 text-[13px] transition-colors ${!activeProject ? "bg-surface-raised/70 text-fg-strong" : "text-fg-subtle hover:text-fg hover:bg-surface-raised/40"}`}>
        <MessagesSquare className="w-4 h-4 shrink-0" /> Chat livre <span className="ml-auto text-[10.5px] text-fg-faint">sem projeto</span>
      </button>
      {projects.map((p) => {
        const color = projectColor(p.id);
        const open = activeProject?.id === p.id && !folded;
        const active = activeProject?.id === p.id;
        return (
          <div key={p.id} className="rounded-xl border transition-colors" data-testid={`project-group-${p.folder}`} data-open={open}
            style={open ? { borderColor: `${color}66`, background: `linear-gradient(180deg, ${color}1f, ${color}08)` } : { borderColor: "transparent" }}>
            <div className="group flex items-center gap-2.5 px-3 h-10">
              <button className="flex items-center gap-2.5 flex-1 min-w-0 text-left" data-testid={`project-item-${p.folder}`}
                onClick={() => (active ? setFolded(!folded) : (setActiveProjectId(p.id), setFolded(false)))}>
                <span className="w-2.5 h-2.5 rounded-[4px] shrink-0" style={{ background: color, opacity: open ? 1 : 0.45, boxShadow: open ? `0 0 10px ${color}` : undefined }} />
                <span className={`truncate text-[13.5px] ${open ? "text-fg-strong font-semibold" : active ? "text-fg" : "text-fg-subtle"}`}>{p.name}</span>
                {open ? <ChevronDown className="ml-auto w-3.5 h-3.5 text-fg-subtle shrink-0" /> : <ChevronRight className="ml-auto w-3.5 h-3.5 text-fg-faint shrink-0" />}
              </button>
              <button data-testid={`project-settings-btn-${p.folder}`} onClick={() => setEditing(p)} aria-label="Configurar projeto"
                className="w-6 h-6 grid place-items-center rounded text-fg-faint opacity-0 group-hover:opacity-100 hover:text-fg"><Settings className="w-3.5 h-3.5" /></button>
            </div>
            {open && (
              <div className="px-2 pb-2.5 space-y-0.5">
                {sessions.map((s) => <SessionRow key={s.id} s={s} />)}
                {!sessions.length && <p className="px-2 py-1 text-xs text-fg-subtle">Nenhuma conversa ainda.</p>}
                <div className="pt-1.5"><NewChatButton label="Nova conversa no projeto" /></div>
              </div>
            )}
          </div>
        );
      })}
      <NewProjectDialog open={creating} onOpenChange={setCreating} />
      {editing && <ProjectSettingsDialog project={editing} onClose={() => setEditing(null)} />}
    </div>
  );
};
