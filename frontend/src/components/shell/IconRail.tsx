import { Command, Layers, Settings } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useApp } from "@/context/AppContext";
import { useFluid } from "@/lib/fluid";
import { setSidebarTab, TABS, useSidebarTab } from "@/components/shell/LeftSidebar";

// The PC's rail: always there, it picks the sidebar's tab. A tap on another tab opens it; a tap on the
// open one closes the panel. Below, the pages: Modos, Comandos, Ajustes.
export const IconRail = () => {
  const { panels, togglePanel } = useApp();
  const tab = useSidebarTab();
  const navigate = useNavigate();
  const fluid = useFluid();  // with the fluid conversation, Modos is an advanced setting (Ajustes → Avançado)
  const item = "w-[58px] flex flex-col items-center gap-1 py-2 rounded-xl text-[10.5px] transition-colors";
  return (
    <nav className="w-[72px] shrink-0 border-r border-line bg-tone-rail flex flex-col items-center py-3 gap-1" data-testid="icon-rail">
      {TABS.map((t) => {
        const on = panels.left && tab === t.id;
        return (
          <button key={t.id} data-testid={`icon-rail-${t.id}`} aria-pressed={on} title={t.label}
            onClick={() => {
              if (on) return togglePanel("left");
              setSidebarTab(t.id);
              if (!panels.left) togglePanel("left");
            }}
            className={`relative ${item} ${on ? "bg-brand-500/15 text-brand-200" : "text-fg-subtle hover:text-fg hover:bg-surface-raised/50"}`}>
            {on && <span className="absolute -left-[7px] top-3 bottom-3 w-[3px] rounded-full bg-brand-400" />}
            <t.icon className="w-[18px] h-[18px]" />
            {t.label}
          </button>
        );
      })}
      <div className="flex-1" />
      {!fluid && <button onClick={() => navigate("/modos")} data-testid="icon-rail-modes" className={`${item} text-fg-subtle hover:text-fg hover:bg-surface-raised/50`}><Layers className="w-[18px] h-[18px]" />Modos</button>}
      <button onClick={() => navigate("/comandos")} data-testid="icon-rail-commands" className={`${item} text-fg-subtle hover:text-fg hover:bg-surface-raised/50`}><Command className="w-[18px] h-[18px]" />Comandos</button>
      <button onClick={() => navigate("/config")} data-testid="icon-rail-settings" className={`${item} text-fg-subtle hover:text-fg hover:bg-surface-raised/50`}><Settings className="w-[18px] h-[18px]" />Ajustes</button>
    </nav>
  );
};
