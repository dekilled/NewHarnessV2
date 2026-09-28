import { useState } from "react";
import { FolderGit2, MessagesSquare, Plus, Settings } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { Section } from "@/components/shell/Section";
import { NewProjectDialog } from "./NewProjectDialog";
import { ProjectSettingsDialog } from "./ProjectSettingsDialog";
import type { Project } from "@/lib/types";

const STATUS: Record<string, string> = { ready: "bg-emerald-400", indexing: "bg-amber-400 animate-pulse", error: "bg-rose-500", idle: "bg-slate-600" };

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
        <button data-testid="new-project-btn" onClick={() => setCreating(true)} className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800">
          <Plus className="w-3.5 h-3.5" />
        </button>
      }
    >
      <button data-testid="project-item-free-chat" onClick={() => setActiveProjectId(null)} className={`${row} ${!activeProject ? "bg-slate-800/70 text-slate-100" : "text-slate-400 hover:bg-slate-800/40"}`}>
        <MessagesSquare className="w-3.5 h-3.5 text-indigo-400" />
        <span>Chat livre</span>
        <span className="ml-auto text-[10px] text-slate-500">sem projeto</span>
      </button>
      {projects.map((p) => (
        <div key={p.id} className={`group ${row} ${activeProject?.id === p.id ? "bg-slate-800/70 text-slate-100" : "text-slate-300 hover:bg-slate-800/40"}`}>
          <button className="flex items-center gap-2 flex-1 min-w-0" onClick={() => setActiveProjectId(p.id)} data-testid={`project-item-${p.folder}`}>
            <FolderGit2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="truncate">{p.name}</span>
            <span className={`ml-auto w-1.5 h-1.5 rounded-full shrink-0 ${STATUS[p.index_status] || STATUS.idle}`} title={`índice: ${p.index_status}`} />
          </button>
          <button data-testid={`project-settings-btn-${p.folder}`} onClick={() => setEditing(p)} className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-500 hover:text-slate-200">
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <NewProjectDialog open={creating} onOpenChange={setCreating} />
      {editing && <ProjectSettingsDialog project={editing} onClose={() => setEditing(null)} />}
    </Section>
  );
};
