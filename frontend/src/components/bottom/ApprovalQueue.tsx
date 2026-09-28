import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";
import { ActionCard } from "@/components/chat/ActionCard";
import type { Action } from "@/lib/types";

export const ApprovalQueue = () => {
  const { activeProject, actionsVersion } = useApp();
  const [items, setItems] = useState<Action[]>([]);
  const [filter, setFilter] = useState<"pending" | "all">("pending");

  const load = useCallback(async () => {
    if (!activeProject) return;
    const { data } = await api.get(`/projects/${activeProject.id}/actions`, { params: filter === "pending" ? { status: "pending" } : {} });
    setItems(data);
  }, [activeProject, filter]);

  useEffect(() => {
    load();
  }, [load, actionsVersion]);

  return (
    <div className="h-full overflow-y-auto thin-scroll px-3 py-2" data-testid="approval-queue">
      <div className="flex items-center gap-2 mb-1">
        {(["pending", "all"] as const).map((f) => (
          <button key={f} data-testid={`approval-filter-${f}`} onClick={() => setFilter(f)} className={`text-[11px] px-2 py-0.5 rounded border ${filter === f ? "border-indigo-500/50 text-indigo-300" : "border-slate-800 text-slate-500"}`}>
            {f === "pending" ? "Aguardando" : "Histórico"}
          </button>
        ))}
        <span className="text-[11px] text-slate-500 ml-2">Nada é aplicado sem sua aprovação explícita.</span>
      </div>
      {!items.length && <div className="text-xs text-slate-500 py-3" data-testid="approval-queue-empty">Fila vazia.</div>}
      {items.map((a) => (
        <ActionCard key={a.id} action={a} compact={false} onChange={(n) => setItems((p) => p.map((x) => (x.id === n.id ? n : x)))} />
      ))}
    </div>
  );
};
