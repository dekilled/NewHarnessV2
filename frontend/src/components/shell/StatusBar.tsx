import { PROFILE_NAMES } from "@/lib/types";
import { openShortcuts } from "@/components/shell/ShortcutsDialog";
import { Activity, GitBranch, PanelBottom, ShieldCheck } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { useLook } from "@/lib/modeLook";

export const StatusBar = () => {
  const { activeProject, settings, mode, routeFor, liveProcess, pendingCount, setBottomTab, panels, togglePanel } = useApp();
  const r = routeFor(mode, true);
  const m = useLook();
  const openApprovals = () => {
    setBottomTab("approvals");
    if (!panels.bottom) togglePanel("bottom");
  };
  return (
    <footer className="relative z-20 h-7 shrink-0 flex items-center gap-4 px-3 border-t border-line bg-tone-bottom text-[11px] font-mono text-fg-subtle" data-testid="status-bar">
      <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full" style={{ background: m.hex }} /> {m.name}</span>
      <span className="flex items-center gap-1"><GitBranch className="w-3 h-3" /> {activeProject ? activeProject.folder : "chat livre"}</span>
      <span className={settings?.sandbox_profile && settings.sandbox_profile !== "safe" ? "text-warn-300/90" : "text-ok-300/90"} data-testid="status-bar-profile">perfil: {PROFILE_NAMES[settings?.sandbox_profile ?? ""] ?? "…"}</span>
      <span className="truncate">{r.task} → {r.model}</span>
      <div className="ml-auto flex items-center gap-4">
        {liveProcess && <span className="flex items-center gap-1 text-ok-300" data-testid="status-bar-live-app"><Activity className="w-3 h-3" /> app :{liveProcess.port}</span>}
        <button data-testid="toggle-panel-bottom" onClick={() => togglePanel("bottom")} className={`flex items-center gap-1 transition-colors hover:text-fg-soft ${panels.bottom ? "text-fg" : ""}`}>
          <PanelBottom className="w-3 h-3" /> terminal
        </button>
        <button data-testid="status-bar-approvals" onClick={openApprovals} className={`flex items-center gap-1 ${pendingCount ? "text-yellow-300" : ""}`}>
          <ShieldCheck className="w-3 h-3" /> {pendingCount} pendente(s)
        </button>
        <button onClick={openShortcuts} className="text-fg-faint hover:text-fg-soft transition-colors" title="Atalhos do teclado (Ctrl+/)" data-testid="status-bar-shortcuts">Ctrl/⌘K · atalhos</button>
      </div>
    </footer>
  );
};
