import { useApp } from "@/context/AppContext";
import { Terminal } from "@/components/bottom/Terminal";
import { ApprovalQueue } from "@/components/bottom/ApprovalQueue";
import { AuditLogs } from "@/components/bottom/AuditLogs";
import { ProcessLogs } from "@/components/bottom/ProcessLogs";
import { GitDepsPanel } from "@/components/mobile/GitDepsPanel";

const TABS = [
  { key: "terminal", label: "Terminal sandbox" },
  { key: "approvals", label: "Aprovações" },
  { key: "processes", label: "Processos" },
  { key: "git", label: "Git & Deps" },
  { key: "logs", label: "Auditoria" },
];

export const BottomPanel = () => {
  const { bottomTab, setBottomTab, activeProject } = useApp();
  return (
    <div className="h-full flex flex-col bg-tone-bottom" data-testid="bottom-panel">
      <div className="flex items-center gap-1 border-b border-line px-2 bg-surface-sunken/50 shrink-0">
        {TABS.map((t) => (
          <button
            key={t.key}
            data-testid={`bottom-tab-${t.key}`}
            onClick={() => setBottomTab(t.key)}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${bottomTab === t.key ? "border-brand-500 text-brand-300 bg-surface/50" : "border-transparent text-fg-muted hover:text-fg"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0">
        {!activeProject && bottomTab !== "logs" ? (
          <div className="p-4 text-xs text-fg-subtle">Terminal e aprovações existem apenas dentro de um projeto.</div>
        ) : bottomTab === "terminal" ? <Terminal /> : bottomTab === "approvals" ? <ApprovalQueue /> : bottomTab === "processes" ? <ProcessLogs /> : bottomTab === "git" ? <div className="h-full overflow-y-auto thin-scroll p-3"><GitDepsPanel /></div> : <AuditLogs />}
      </div>
    </div>
  );
};
