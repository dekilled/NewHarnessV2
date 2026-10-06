import { useEffect } from "react";
import { Lock } from "lucide-react";
import { useWorkspaceAvailable } from "@/lib/modeLook";
import { useApp } from "@/context/AppContext";
import { MODES } from "@/lib/modes";
import { modeIcon } from "@/lib/modeIcons";
import type { Mode } from "@/lib/types";

export type SwitchItem = { key: string; engine: Mode; label: string; tagline: string; icon: any; color: string; locked: boolean };

/** The actions of the project's mode, in order; on the PC also the Workspace (where the mode works with
 *  files). On the phone the Workspace is a tab of its own, so the swipe goes through the actions only. */
export const useSwitchItems = (withWorkspace = true): SwitchItem[] => {
  const { recipes } = useApp();
  const workspace = useWorkspaceAvailable();
  const items: SwitchItem[] = recipes.length
    ? recipes.map((r) => ({ key: r.key, engine: r.engine, label: r.name, tagline: r.tagline, icon: modeIcon(r.icon), color: r.color, locked: false }))
    : [{ key: "chat", engine: "chat", label: MODES.chat.label, tagline: MODES.chat.tagline, icon: MODES.chat.icon, color: MODES.chat.hex, locked: false }];
  const ws = MODES.workspace;
  return workspace && withWorkspace ? [...items, { key: "workspace", engine: "workspace", label: ws.label, tagline: ws.tagline, icon: ws.icon, color: ws.hex, locked: false }] : items;
};

/** withWorkspace: false on the phone, where the Workspace is a tab of the navbar. */
export const ModeSwitcher = ({ withWorkspace = true }: { withWorkspace?: boolean }) => {
  const { mode, modeId, setMode } = useApp();
  const items = useSwitchItems(withWorkspace);
  const workspace = useWorkspaceAvailable();
  // Workspace gone here (no mode with files on): back to the first mode.
  useEffect(() => {
    if (mode === "workspace" && (!workspace || !withWorkspace) && items[0]) setMode(items[0].engine, items[0].key);
  }, [mode, workspace, withWorkspace, items, setMode]);
  return (
    <nav className="flex items-center gap-1 p-1 rounded-lg border border-slate-800 bg-slate-950/70 max-w-full overflow-x-auto thin-scroll" data-testid="mode-switcher">
      {items.map((m) => {
        const active = m.key === "workspace" ? mode === "workspace" : mode !== "workspace" && modeId === m.key;
        const Icon = m.icon;
        return (
          <button
            key={m.key}
            data-testid={`mode-switcher-${m.key}`}
            onClick={() => setMode(m.engine, m.key === "workspace" ? null : m.key)}
            title={m.locked ? "Requer um projeto" : m.tagline}
            className={`group relative shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-[background-color,color] duration-150 ${
              active ? "ring-1 ring-inset" : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/70"
            } ${m.locked ? "opacity-50" : ""}`}
            style={active ? { color: m.color, background: `${m.color}1a`, ["--tw-ring-color" as any]: `${m.color}66` } : undefined}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{m.label}</span>
            {m.locked && <Lock className="w-3 h-3" />}
          </button>
        );
      })}
    </nav>
  );
};
