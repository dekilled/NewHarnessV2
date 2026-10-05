import { Brain, MessagesSquare, PanelLeftOpen, Sparkles } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApp } from "@/context/AppContext";
import { setSidebarTab, type SidebarTab } from "@/components/shell/LeftSidebar";

export const IconRail = () => {
  const { projects, activeProject, setActiveProjectId, togglePanel } = useApp();
  const Btn = ({ icon: Icon, label, id, tab }: { icon: any; label: string; id: string; tab?: SidebarTab }) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <button data-testid={`icon-rail-${id}`} onClick={() => (tab && setSidebarTab(tab), togglePanel("left"))} className="w-10 h-10 grid place-items-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors">
          <Icon className="w-4 h-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
  return (
    <aside className="w-14 shrink-0 border-r border-slate-800 bg-tone-side flex flex-col items-center py-2 gap-1" data-testid="icon-rail">
      <Btn icon={PanelLeftOpen} label="Expandir barra lateral" id="expand" />
      <div className="w-6 h-px bg-slate-800 my-1" />
      <button data-testid="icon-rail-free-chat" onClick={() => setActiveProjectId(null)} title="Chat livre" className={`w-10 h-10 grid place-items-center rounded-lg transition-colors ${!activeProject ? "bg-indigo-500/15 text-indigo-300" : "text-slate-400 hover:bg-slate-800/70"}`}>
        <MessagesSquare className="w-4 h-4" />
      </button>
      {projects.map((p) => (
        <button key={p.id} data-testid={`icon-rail-project-${p.folder}`} onClick={() => setActiveProjectId(p.id)} title={p.name}
          className={`w-10 h-10 rounded-lg font-display font-bold text-sm transition-colors ${activeProject?.id === p.id ? "bg-slate-700 text-slate-100 ring-1 ring-slate-500" : "bg-slate-900 text-slate-400 hover:bg-slate-800"}`}>
          {p.name.slice(0, 2).toUpperCase()}
        </button>
      ))}
      <div className="mt-auto flex flex-col gap-1">
        <Btn icon={Brain} label="Memória" id="memory" tab="memoria" />
        <Btn icon={Sparkles} label="Skills" id="skills" tab="skills" />
      </div>
    </aside>
  );
};
