import { useState } from "react";
import { Check, FilePen, FilePlus2, Loader2, ListChecks, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import type { Action, BuildInfo } from "@/lib/types";

/** Approval by plan (backend modes.py): an answer's file changes approved, discarded or undone together.
 *  Commands keep their own cards. */
export const PlanCard = ({ messageId, actions, onAction, outside = false, onBuild }: {
  messageId: string; actions: Action[]; onAction: (a: Action) => void; outside?: boolean;
  /** A build's files approved here: its card is recounted (one of them may be the plan's). */
  onBuild?: (id: string, b: BuildInfo) => void;
}) => {
  const { bumpActions } = useApp();
  const [busy, setBusy] = useState<"" | "approve" | "reject" | "undo">("");
  const files = actions.filter((a) => a.type === "edit" || a.type === "delete");
  if (!files.length) return null;
  const pending = files.filter((a) => a.status === "pending");
  const done = files.filter((a) => a.status === "executed");
  const reverted = files.filter((a) => a.status === "reverted");

  const run = async (kind: "approve" | "reject" | "undo") => {
    if (kind === "undo" && !window.confirm(`Desfazer o plano? Os ${done.length} arquivos voltam a como estavam antes.`)) return;
    setBusy(kind);
    try {
      const { data } = await api.post(`/plans/${messageId}/${kind}`);
      (data.actions as Action[]).forEach(onAction);
      bumpActions();
      if (data.build && onBuild) onBuild(messageId, data.build);
      if (kind === "approve") {
        const failed = data.total - data.done;
        if (failed) toast.warning(`Plano aplicado: ${data.done} de ${data.total} arquivos (veja os que falharam)`);
        else toast.success(`Plano aplicado: ${data.done} ${data.done === 1 ? "arquivo" : "arquivos"}`);
      } else if (kind === "undo") {
        toast.success(data.kept.length ? `Desfeito, menos ${data.kept.length} que mudaram depois: ${data.kept.join(", ")}` : "Plano desfeito");
      } else toast.success("Plano descartado");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  };

  const icon = (a: Action) => (a.type === "delete" ? Trash2 : a.old_content ? FilePen : FilePlus2);
  return (
    <div className="my-3 rounded-lg border border-amber-500/30 bg-amber-500/[0.04] overflow-hidden" data-testid={`plan-card-${messageId}`}>
      <div className="flex items-center gap-2 px-3 py-2 border-b border-amber-500/20">
        <ListChecks className="w-4 h-4 text-amber-300" />
        <span className="text-xs font-semibold text-amber-200">{outside ? "Fora do plano" : "Plano"} · {files.length} {files.length === 1 ? "arquivo" : "arquivos"}</span>
        <span className="ml-auto text-[11px] text-slate-400" data-testid={`plan-state-${messageId}`}>
          {pending.length ? "aguardando sua aprovação" : done.length ? `aplicado (${done.length})` : reverted.length ? "desfeito" : "descartado"}
        </span>
      </div>
      <ul className="px-3 py-2 space-y-1">
        {files.map((a) => {
          const I = icon(a);
          return (
            <li key={a.id} className="flex items-center gap-2 text-xs">
              <I className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <code className={`font-mono truncate ${a.status === "executed" ? "text-emerald-300" : a.status === "pending" ? "text-slate-200" : "text-slate-500"}`}>{a.path}</code>
              {a.status !== "pending" && a.status !== "executed" && <span className="ml-auto text-[10px] uppercase text-slate-500">{a.status === "reverted" ? "desfeito" : a.status}</span>}
            </li>
          );
        })}
      </ul>
      {(!!pending.length || !!done.length) && (
        <div className="px-3 pb-3 flex flex-wrap gap-2 justify-end">
          {!!pending.length ? (
            <>
              <button onClick={() => run("reject")} disabled={!!busy} data-testid={`plan-reject-${messageId}`}
                className="inline-flex items-center gap-1 text-xs bg-rose-900/40 hover:bg-rose-800/60 text-rose-200 border border-rose-700/50 px-3 py-2 md:py-1.5 rounded-md active:scale-95">
                {busy === "reject" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />} Descartar
              </button>
              <button onClick={() => run("approve")} disabled={!!busy} data-testid={`plan-approve-${messageId}`}
                className="inline-flex items-center gap-1 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-3 py-2 md:py-1.5 rounded-md active:scale-95">
                {busy === "approve" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} {outside ? "Aprovar" : "Aprovar o plano"} ({pending.length})
              </button>
            </>
          ) : (
            <button onClick={() => run("undo")} disabled={!!busy} data-testid={`plan-undo-${messageId}`}
              className="inline-flex items-center gap-1 text-xs text-slate-300 border border-slate-700 hover:bg-slate-800/60 px-3 py-2 md:py-1.5 rounded-md active:scale-95">
              {busy === "undo" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />} Desfazer o plano
            </button>
          )}
        </div>
      )}
    </div>
  );
};
