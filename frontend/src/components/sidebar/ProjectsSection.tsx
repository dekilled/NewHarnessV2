import { useState } from "react";
import { FolderGit2, MessagesSquare, Plus, Settings } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { Section } from "@/components/shell/Section";
import { NewProjectDialog } from "./NewProjectDialog";
import { ProjectSettingsDialog } from "./ProjectSettingsDialog";
import type { Project } from "@/lib/types";

const STATUS: Record<string, string> = { ready: "bg-ok-400", indexing: "bg-warn-400 animate-pulse", error: "bg-danger-500", idle: "bg-slate-600" };

export const ProjectsSection = () => {
  const { projects, activeProject, setActiveProjectId } = useApp();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const row = "w-full flex items-center gap-2 px-3 py-1.5 text-[13px] text-left transition-colors";
  return (
    <Section
      title="Projetos"
      id="projects"
      count={projects.length}
      action={
        <button data-testid="new-project-btn" onClick={() => setCreating(true)} className="p-1 rounded text-fg-muted hover:text-fg-strong hover:bg-surface-raised">
          <Plus className="w-3.5 h-3.5" />
        </button>
      }
    >
      <button data-testid="project-item-free-chat" onClick={() => setActiveProjectId(null)} className={`${row} ${!activeProject ? "bg-surface-raised/70 text-fg-strong" : "text-fg-muted hover:bg-surface-raised/40"}`}>
        <MessagesSquare className="w-3.5 h-3.5 text-brand-400" />
        <span>Chat livre</span>
        <span className="ml-auto text-[10px] text-fg-subtle">sem projeto</span>
      </button>
      {projects.map((p) => (
        <div key={p.id} className={`group ${row} ${activeProject?.id === p.id ? "bg-surface-raised/70 text-fg-strong" : "text-fg-soft hover:bg-surface-raised/40"}`}>
          <button className="flex items-center gap-2 flex-1 min-w-0" onClick={() => setActiveProjectId(p.id)} data-testid={`project-item-${p.folder}`}>
            <FolderGit2 className="w-3.5 h-3.5 text-fg-subtle shrink-0" />
            <span className="truncate">{p.name}</span>
            <span className={`ml-auto w-1.5 h-1.5 rounded-full shrink-0 ${STATUS[p.index_status] || STATUS.idle}`} title={`índice: ${p.index_status}`} />
          </button>
          <button data-testid={`project-settings-btn-${p.folder}`} onClick={() => setEditing(p)} className="opacity-0 group-hover:opacity-100 p-0.5 text-fg-subtle hover:text-fg">
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <NewProjectDialog open={creating} onOpenChange={setCreating} />
      {editing && <ProjectSettingsDialog project={editing} onClose={() => setEditing(null)} />}
    </Section>
  );
};
