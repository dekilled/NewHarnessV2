// Fluid conversation: what waits for the user (a command, a file outside the plan, a delete) floats
// over the composer, one at a time — never a card in the text. Destructive ones say why, in red, and
// can't be allowed for good. The Aprovações panel keeps the history.
import { useState } from "react";
import { AlertTriangle, Loader2, Terminal } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import type { Action } from "@/lib/types";

export const FluidApproval = ({ action, index, total, onDone }: { action: Action; index: number; total: number; onDone: (a: Action) => void }) => {
  const { bumpActions, projects, activeProject } = useApp();
  const project = activeProject ? undefined : projects.find((p) => p.id === action.project_id)?.name;
  const [busy, setBusy] = useState<"" | "approve" | "always" | "reject">("");
  const a = action;
  const danger = a.level === "danger";
  const cmd = a.type === "command" || a.type === "run";
  const go = async (kind: "approve" | "always" | "reject") => {
    setBusy(kind);
    try {
      const { data } = await api.post(`/actions/${a.id}/${kind === "reject" ? "reject" : "approve"}`, kind === "reject" ? {} : { always: kind === "always" });
      onDone(data);
      bumpActions();
      if (data.status === "failed" || data.status === "blocked") toast.error(data.result || "Não rodou");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  };
  const title = a.type === "run" ? "Iniciar o app?" : cmd ? "Rodar este comando?" : a.type === "delete" ? "Apagar este arquivo?" : "Gravar este arquivo?";
  return (
    <div className={`mx-3 md:mx-0 mb-2 rounded-2xl border bg-tone-panel/95 backdrop-blur px-4 pt-3 pb-3 shadow-[0_-12px_40px_rgba(0,0,0,0.35)] rise ${danger ? "border-danger-500/50" : "border-line-strong"}`}
      data-testid="fluid-approval" data-level={a.level || "ask"} role="dialog" aria-label={title}>
      <div className="flex items-center gap-2">
        {danger ? <AlertTriangle className="w-4 h-4 text-danger-300 shrink-0" /> : <Terminal className="w-4 h-4 text-warn-300 shrink-0" />}
        <span className="text-[13.5px] font-semibold text-fg-strong">{title}</span>
        {project && <span className="min-w-0 truncate text-[12px] text-fg-subtle">{project}</span>}
        {total > 1 && <span className="ml-auto text-[11px] text-fg-subtle">{index + 1} de {total}</span>}
      </div>
      {danger && <p className="mt-1 text-[12px] text-danger-300" data-testid="fluid-approval-danger">Atenção: {a.danger || "pode estragar algo que não volta"}.</p>}
      <code className="mt-2 block font-mono text-[12.5px] text-fg bg-surface-sunken/80 border border-line rounded-lg px-3 py-2 break-all">{cmd ? a.command : a.path}</code>
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        <button onClick={() => go("reject")} disabled={!!busy} data-testid="fluid-approval-reject"
          className="h-9 px-3 rounded-lg text-xs text-fg-soft border border-line-strong hover:bg-surface-raised/60">Negar</button>
        {a.type === "command" && !danger && (
          <button onClick={() => go("always")} disabled={!!busy} data-testid="fluid-approval-always"
            className="h-9 px-3 rounded-lg text-xs text-fg-soft border border-line-strong hover:bg-surface-raised/60">Permitir sempre</button>
        )}
        <button onClick={() => go("approve")} disabled={!!busy} data-testid="fluid-approval-approve"
          className={`h-9 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${danger ? "bg-danger-500 hover:bg-danger-400 text-white" : "bg-brand-500 hover:bg-brand-400 text-white"}`}>
          {busy && busy !== "reject" && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {danger ? "Permitir mesmo assim" : "Permitir"}
        </button>
      </div>
    </div>
  );
};
