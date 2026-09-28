import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { Terminal } from "@/components/bottom/Terminal";
import { GitDepsPanel } from "./GitDepsPanel";

export const MobileTerminal = () => {
  const { activeProject } = useApp();
  const [cli, setCli] = useState(false);
  return (
    <div className="h-full flex flex-col" data-testid="mobile-terminal">
      <div className={`${cli ? "shrink-0 max-h-[40%]" : "flex-1"} overflow-y-auto p-3 space-y-3`}>
        <h2 className="font-display font-bold text-base text-slate-100">Git & Dependências</h2>
        <GitDepsPanel />
      </div>
      {activeProject && (
        <div className={`border-t border-slate-800 flex flex-col ${cli ? "flex-1 min-h-0" : ""}`}>
          <button data-testid="mobile-cli-toggle" onClick={() => setCli(!cli)} className="flex items-center gap-2 px-4 h-12 text-sm text-slate-300 shrink-0">
            <ChevronDown className={`w-4 h-4 transition-transform ${cli ? "" : "-rotate-90"}`} /> Linha de comando
          </button>
          {cli && <div className="flex-1 min-h-0"><Terminal mobile /></div>}
        </div>
      )}
    </div>
  );
};
