import { useState } from "react";
import { Check, Eye, FilePen, GitBranch, Loader2, Play, TerminalSquare, Trash2, X } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { StatusBadge } from "@/components/common/StatusBadge";
import { DiffDialog } from "@/components/common/DiffDialog";
import type { Action } from "@/lib/types";

const ICON = { edit: FilePen, delete: Trash2, command: TerminalSquare, run: Play, git_push: GitBranch };
const LABEL = { edit: "Editar arquivo", delete: "Excluir arquivo", command: "Executar comando", run: "Iniciar app (preview)", git_push: "Commit & push (GitHub)" };

/** inPlan: one file of a plan (approval by plan): the plan's card approves it, not this one. */
export const ActionCard = ({ action, onChange, compact = false, inPlan = false }: { action: Action; onChange: (a: Action) => void; compact?: boolean; inPlan?: boolean }) => {
  const { bumpActions, bumpMemory } = useApp();
  const [diff, setDiff] = useState(false);
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const Icon = ICON[action.type] || FilePen;
  const oldLines = (action.old_content || "").split("\n").length;
  const newLines = (action.new_content || "").split("\n").length;

  const resolve = async (kind: "approve" | "reject", always = false) => {
    setBusy(true);
    try {
      const { data } = await api.post(`/actions/${action.id}/${kind}`, kind === "approve" ? { remember, always } : {});
      onChange(data);
      bumpActions();
      if (remember) bumpMemory();
      if (data.status === "conflict") toast.warning("Conflito: o arquivo mudou desde a proposta.");
      else if (always) toast.success(`Permitido sempre neste projeto: ${action.command}`);
      else toast.success(kind === "approve" ? `Ação ${data.status === "executed" ? "executada" : data.status}` : "Ação rejeitada");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="my-2 rounded-md border border-slate-800 bg-slate-950/70 overflow-hidden rise" data-testid={`action-card-${action.id}`}>
      <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-800/80 bg-slate-900/60">
        <Icon className="w-3.5 h-3.5 text-amber-300" />
        <span className="text-xs text-slate-300">{LABEL[action.type]}</span>
        <code className="text-xs font-mono text-slate-100 truncate">{action.path || action.command}</code>
        <span className="ml-auto"><StatusBadge status={action.status} testId={`action-status-${action.id}`} /></span>
      </div>
      <div className="px-3 py-2 flex flex-wrap items-center gap-3 text-xs">
        {action.type === "edit" && (
          <>
            <span className="font-mono text-slate-400">{action.old_content ? `${oldLines} → ${newLines} linhas` : `novo arquivo · ${newLines} linhas`}</span>
            <button data-testid={`action-view-diff-${action.id}`} onClick={() => setDiff(true)} className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200">
              <Eye className="w-3.5 h-3.5" /> Ver diff
            </button>
          </>
        )}
        {action.type === "git_push" && action.status === "pending" && (
          <pre className="w-full font-mono text-[11px] text-slate-400 bg-slate-900 rounded p-2 max-h-32 overflow-y-auto" data-testid={`action-git-files-${action.id}`}>{action.new_content}</pre>
        )}
        {(action.type === "command" || action.type === "run") && <code className="font-mono text-slate-300 bg-slate-900 px-1.5 py-0.5 rounded">$ {action.command}</code>}
        {action.status === "pending" && inPlan && <span className="ml-auto text-[11px] text-amber-300/80">aprovação abaixo ↓</span>}
        {action.auto === "always" && <span className="ml-auto text-[11px] text-emerald-300/80" data-testid={`action-auto-${action.id}`}>rodou sozinho · permitido sempre</span>}
        {action.status === "pending" && !inPlan && action.type === "command" && (
          // A command: Negar / Permitir / Permitir sempre (this exact command, in this project).
          <div className="w-full grid grid-cols-3 gap-2 pt-1" data-testid={`command-choices-${action.id}`}>
            <button data-testid={`approval-queue-reject-btn-${action.id}`} disabled={busy} onClick={() => resolve("reject")}
              className="h-9 rounded-md text-xs text-rose-200 bg-rose-900/40 hover:bg-rose-800/60 border border-rose-700/50 active:scale-95">Negar</button>
            <button data-testid={`approval-queue-approve-btn-${action.id}`} disabled={busy} onClick={() => resolve("approve")}
              className="h-9 rounded-md text-xs text-slate-200 border border-slate-600 hover:bg-slate-800/60 active:scale-95 inline-flex items-center justify-center gap-1">
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Permitir
            </button>
            <button data-testid={`command-always-${action.id}`} disabled={busy} onClick={() => resolve("approve", true)}
              className="h-9 rounded-md text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 active:scale-95">Permitir sempre</button>
            <p className="col-span-3 text-[10.5px] text-slate-500">"Permitir sempre" vale para este comando exato neste projeto; ele roda sozinho nas próximas vezes.</p>
          </div>
        )}
        {action.status === "pending" && !inPlan && action.type !== "command" && (
          <div className="ml-auto flex flex-wrap items-center gap-2 w-full md:w-auto justify-end">
            {!compact && (
              <label className="flex items-center gap-1.5 text-slate-400 cursor-pointer">
                <input type="checkbox" data-testid={`action-remember-${action.id}`} checked={remember} onChange={(e) => setRemember(e.target.checked)} className="accent-emerald-500" />
                registrar na memória
              </label>
            )}
            <button data-testid={`approval-queue-reject-btn-${action.id}`} disabled={busy} onClick={() => resolve("reject")} className="inline-flex items-center gap-1 bg-rose-900/40 hover:bg-rose-800/60 text-rose-200 border border-rose-700/50 px-3 py-2 md:px-2.5 md:py-1 rounded-md transition-colors active:scale-95">
              <X className="w-3.5 h-3.5" /> Rejeitar
            </button>
            <button data-testid={`approval-queue-approve-btn-${action.id}`} disabled={busy} onClick={() => resolve("approve")} className="inline-flex items-center gap-1 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-3 py-2 md:px-2.5 md:py-1 rounded-md transition-colors active:scale-95">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Aprovar
            </button>
          </div>
        )}
      </div>
      {action.result && action.status !== "pending" && (
        <pre className="px-3 pb-2 text-[11px] font-mono text-slate-400 whitespace-pre-wrap max-h-40 overflow-y-auto thin-scroll" data-testid={`action-result-${action.id}`}>{action.result}</pre>
      )}
      {action.type === "edit" && (
        <DiffDialog open={diff} onOpenChange={setDiff} path={action.path} original={action.old_content || ""} modified={action.new_content || ""} />
      )}
    </div>
  );
};
