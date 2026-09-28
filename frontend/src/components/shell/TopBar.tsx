import { Link } from "react-router-dom";
import { LogOut, PanelBottom, PanelLeft, PanelRight, Settings2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApp } from "@/context/AppContext";
import { MODES } from "@/lib/modes";
import { ModeSwitcher } from "./ModeSwitcher";

const PanelToggle = ({ k, icon: Icon, label }: { k: "left" | "right" | "bottom"; icon: any; label: string }) => {
  const { panels, togglePanel } = useApp();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          data-testid={`toggle-panel-${k}`}
          onClick={() => togglePanel(k)}
          className={`p-1.5 rounded-md transition-colors ${panels[k] ? "text-slate-200 bg-slate-800" : "text-slate-500 hover:text-slate-300"}`}
        >
          <Icon className="w-4 h-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
};

export const TopBar = () => {
  const { activeProject, mode, routeFor } = useApp();
  const { user, logout } = useAuth();
  const r = routeFor(mode, true);
  const m = MODES[mode];
  return (
    <header className="relative z-20 h-14 shrink-0 flex items-center gap-4 px-4 border-b border-slate-800 bg-[#0b0f19]/95 backdrop-blur" data-testid="top-bar">
      <div className="flex items-center gap-2.5 w-56 shrink-0">
        <div className="w-7 h-7 rounded-md grid place-items-center border border-slate-700 bg-slate-900" style={{ boxShadow: `0 0 18px ${m.hex}33` }}>
          <div className="w-2.5 h-2.5 rotate-45" style={{ background: m.hex }} />
        </div>
        <div className="leading-tight">
          <div className="font-display font-bold text-[15px] tracking-tight text-slate-100">harness</div>
          <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500 truncate max-w-[150px]" data-testid="topbar-project-name">
            {activeProject ? activeProject.name : "chat livre"}
          </div>
        </div>
      </div>
      <ModeSwitcher />
      <div className="ml-auto flex items-center gap-3">
        <div className="hidden lg:flex items-center gap-2 text-[11px] font-mono text-slate-400 border border-slate-800 rounded-md px-2.5 py-1 bg-slate-950/60" data-testid="topbar-route-indicator">
          <span className={m.text}>{r.task}</span>
          <span className="text-slate-600">→</span>
          <span className="text-slate-300">{r.model}</span>
          <span className="text-slate-600">@ {r.provider}</span>
        </div>
        <PanelToggle k="left" icon={PanelLeft} label="Barra lateral" />
        <PanelToggle k="bottom" icon={PanelBottom} label="Terminal / aprovações" />
        <PanelToggle k="right" icon={PanelRight} label="Contexto RAG" />
        <Link to="/config" data-testid="open-settings-link" className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors">
          <Settings2 className="w-4 h-4" />
        </Link>
        <Tooltip>
          <TooltipTrigger asChild>
            <button data-testid="logout-btn" onClick={logout} className="p-1.5 rounded-md text-slate-400 hover:text-rose-300 hover:bg-slate-800 transition-colors">
              <LogOut className="w-4 h-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Sair ({user ? user.email : ""})</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
};
