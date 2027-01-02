import { LogOut, MonitorDown, PanelRight } from "lucide-react";
import { useInstallPrompt } from "@/lib/pwa";
import { useAuth } from "@/context/AuthContext";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApp } from "@/context/AppContext";
import { useLook } from "@/lib/modeLook";
import { Crystal, Wordmark } from "@/components/common/Brand";
import { EmmaAvatar } from "@/components/common/EmmaAvatar";
import { askEmma } from "@/lib/emmaAsk";
import { ModeSwitcher } from "./ModeSwitcher";
import { ProfileButton } from "./ProfileButton";
import { projectColor } from "@/components/sidebar/ProjectsTab";

const PanelToggle = ({ k, icon: Icon, label }: { k: "left" | "right" | "bottom"; icon: any; label: string }) => {
  const { panels, togglePanel } = useApp();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          data-testid={`toggle-panel-${k}`}
          onClick={() => togglePanel(k)}
          className={`p-1.5 rounded-md transition-colors ${panels[k] ? "text-fg bg-surface-raised" : "text-fg-subtle hover:text-fg-soft"}`}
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
  // Only what the rail doesn't have: where you are, what she is doing, the model, the context panel,
  // the profile and Sair. (Modos, Comandos, Ajustes and the sidebar live in the rail now.)
  return (
    <header className="relative z-20 h-14 shrink-0 flex items-center gap-4 px-4 border-b border-line bg-tone-app/95 backdrop-blur" data-testid="top-bar">
      <div className="flex items-center gap-2.5 shrink-0 w-[150px]">
        <Crystal size={28} glow={m.hex} />
        <Wordmark className="block text-[14px] text-fg-strong" />
      </div>
      <div className="flex items-center gap-2 min-w-0 text-[13.5px]" data-testid="topbar-project-name">
        {activeProject ? (
          <>
            <span className="w-2.5 h-2.5 rounded-[4px] shrink-0" style={{ background: projectColor(activeProject.id), boxShadow: `0 0 8px ${projectColor(activeProject.id)}` }} />
            <span className="font-semibold text-fg-strong truncate max-w-[220px]">{activeProject.name}</span>
          </>
        ) : <span className="text-fg-muted">Chat livre</span>}
      </div>
      <ModeSwitcher />
      <div className="ml-auto flex items-center gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="hidden lg:inline-flex items-center gap-1.5 text-[11px] font-mono text-fg-muted border border-line rounded-full px-3 py-1 bg-surface-sunken/60 max-w-[220px]" data-testid="topbar-route-indicator">
              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: m.hex }} />
              <span className="truncate text-fg-soft">{r.model}</span>
            </span>
          </TooltipTrigger>
          <TooltipContent>{r.task} → {r.model} @ {r.provider}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild><button onClick={() => askEmma("self")} aria-label="Perfil da Emma" data-testid="open-emma" className="rounded-full"><EmmaAvatar size={30} /></button></TooltipTrigger>
          <TooltipContent>Emma: personalidade, voz e foto</TooltipContent>
        </Tooltip>
        <PanelToggle k="right" icon={PanelRight} label="Contexto do projeto" />
        {canInstall && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button data-testid="install-app-btn" onClick={install} className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs text-brand-200 hover:text-white hover:bg-brand-400/20 border border-brand-500/30 transition-colors">
                <MonitorDown className="w-4 h-4" /> <span className="hidden xl:inline">Instalar</span>
              </button>
            </TooltipTrigger>
            <TooltipContent>Instalar o LUMNA como app no computador</TooltipContent>
          </Tooltip>
        )}
        <ProfileButton className="p-1.5 hover:bg-surface-raised" />
        <Tooltip>
          <TooltipTrigger asChild>
            <button data-testid="logout-btn" onClick={logout} className="p-1.5 rounded-md text-fg-muted hover:text-danger-300 hover:bg-surface-raised transition-colors">
              <LogOut className="w-4 h-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Sair ({user ? user.email : ""})</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
};
