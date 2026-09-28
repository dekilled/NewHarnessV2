import { Lock } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { MODE_LIST } from "@/lib/modes";

export const ModeSwitcher = () => {
  const { mode, setMode, activeProject } = useApp();
  return (
    <nav className="flex items-center gap-1 p-1 rounded-lg border border-slate-800 bg-slate-950/70" data-testid="mode-switcher">
      {MODE_LIST.map((m) => {
        const active = mode === m.key;
        const locked = m.requiresProject && !activeProject;
        const Icon = m.icon;
        return (
          <button
            key={m.key}
            data-testid={`mode-switcher-${m.key}`}
            onClick={() => setMode(m.key)}
            title={locked ? "Requer um projeto" : m.tagline}
            className={`group relative flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-[background-color,color] duration-150 ${
              active ? `${m.bg} ${m.text} ring-1 ring-inset ${m.border.replace("border-", "ring-")}` : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/70"
            } ${locked ? "opacity-50" : ""}`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{m.label}</span>
            {locked && <Lock className="w-3 h-3" />}
          </button>
        );
      })}
    </nav>
  );
};
