import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";

type Log = { id: string; kind: string; summary: string; created_at: string; detail: Record<string, any> };

const KIND_CLS: Record<string, string> = {
  chat: "text-indigo-300", command: "text-emerald-300", action: "text-amber-300", file: "text-cyan-300",
  memory: "text-violet-300", rag: "text-sky-300", config: "text-slate-300", chat_error: "text-rose-300", project: "text-slate-300", skill: "text-fuchsia-300",
};

export const AuditLogs = () => {
  const { activeProject, actionsVersion } = useApp();
  const [logs, setLogs] = useState<Log[]>([]);
  const load = useCallback(async () => {
    const { data } = await api.get("/audit", { params: { project_id: activeProject?.id, limit: 150 } });
    setLogs(data);
  }, [activeProject]);

  useEffect(() => {
    load();
  }, [load, actionsVersion]);

  return (
    <div className="h-full overflow-y-auto thin-scroll px-3 py-2 font-mono text-[11.5px]" data-testid="audit-logs">
      <button data-testid="audit-refresh-btn" onClick={load} className="mb-1 inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-200">
        <RefreshCw className="w-3 h-3" /> atualizar
      </button>
      {logs.map((l) => (
        <div key={l.id} className="flex gap-3 py-0.5 text-slate-400" title={JSON.stringify(l.detail)}>
          <span className="text-slate-600 shrink-0">{new Date(l.created_at).toLocaleTimeString("pt-BR")}</span>
          <span className={`w-20 shrink-0 ${KIND_CLS[l.kind] || "text-slate-400"}`}>{l.kind}</span>
          <span className="truncate">{l.summary}</span>
        </div>
      ))}
    </div>
  );
};
