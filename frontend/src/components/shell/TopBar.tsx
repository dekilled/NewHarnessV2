import { Link } from "react-router-dom";
import { Layers, LogOut, MonitorDown, PanelLeft, PanelRight, Settings2, Zap } from "lucide-react";
import { useInstallPrompt } from "@/lib/pwa";
import { useAuth } from "@/context/AuthContext";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApp } from "@/context/AppContext";
import { useLook } from "@/lib/modeLook";
import { Crystal, Wordmark } from "@/components/common/Brand";
import { ModeSwitcher } from "./ModeSwitcher";
import { ProfileButton } from "./ProfileButton";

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
  const { canInstall, install } = useInstallPrompt();
  const r = routeFor(mode, true);
  const m = useLook();
  return (
    <header className="relative z-20 h-14 shrink-0 flex items-center gap-4 px-4 border-b border-slate-800 bg-tone-app/95 backdrop-blur" data-testid="top-bar">
      <div className="flex items-center gap-2.5 w-56 shrink-0">
        <Crystal size={30} glow={m.hex} />
        <div className="leading-tight">
          <Wordmark className="block text-[14px] text-slate-100" />
          <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500 truncate max-w-[120px]" data-testid="topbar-project-name">
            {activeProject ? activeProject.name : "chat livre"}
          </div>
        </div>
        <span className="ml-auto"><PanelToggle k="left" icon={PanelLeft} label="Barra lateral" /></span>
      </div>
      <ModeSwitcher />
      <div className="ml-auto flex items-center gap-3">
        <div className="hidden lg:flex items-center gap-2 text-[11px] font-mono text-slate-400 border border-slate-800 rounded-md px-2.5 py-1 bg-slate-950/60" data-testid="topbar-route-indicator">
          <span style={{ color: m.hex }}>{r.task}</span>
          <span className="text-slate-600">→</span>
          <span className="text-slate-300">{r.model}</span>
          <span className="text-slate-600">@ {r.provider}</span>
        </div>
        <PanelToggle k="right" icon={PanelRight} label="Contexto RAG" />
        {canInstall && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button data-testid="install-app-btn" onClick={install} className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs text-indigo-200 hover:text-white hover:bg-indigo-500/20 border border-indigo-500/30 transition-colors">
                <MonitorDown className="w-4 h-4" /> <span className="hidden xl:inline">Instalar</span>
              </button>
            </TooltipTrigger>
            <TooltipContent>Instalar o LUMNA como app no computador</TooltipContent>
          </Tooltip>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Link to="/modos" data-testid="open-modes-link" aria-label="Modos" className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors">
              <Layers className="w-4 h-4" />
            </Link>
          </TooltipTrigger>
          <TooltipContent>Modos</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Link to="/comandos" data-testid="open-commands-link" aria-label="Comandos do assistente" className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors">
              <Zap className="w-4 h-4" />
            </Link>
          </TooltipTrigger>
          <TooltipContent>Comandos do assistente</TooltipContent>
        </Tooltip>
        <ProfileButton className="p-1.5 hover:bg-slate-800" />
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
