import { useEffect, useState } from "react";
import { Check, CheckCircle2, ChevronDown, ChevronUp, Circle, Clock, FilePen, FilePlus2, Hammer, ListChecks, Loader2, Play, Square, Trash2, Undo2, Volume2, X } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { speechQueue, voicePref, type SpeechQueue } from "@/lib/voiceMode";
import type { Action, Message, PlanFile } from "@/lib/types";

const PLAN = "#34d399";
const OP_ICON = { create: FilePlus2, edit: FilePen, delete: Trash2 };
const OP_LABEL = { create: "novo", edit: "editar", delete: "apagar" };

// ---------- "Ouvir": a file read aloud only when asked (her answers never read file contents) ----------
let playing: { key: string; q: SpeechQueue } | null = null;
const listeners = new Set<(k: string | null) => void>();
const announce = () => listeners.forEach((l) => l(playing?.key ?? null));

/** Markdown read as speech: no symbols, code blocks left out. */
const spoken = (text: string) =>
  text.replace(/```[\s\S]*?```/g, " ").replace(/^#+\s*/gm, "").replace(/[*_`>|~]/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\n{2,}/g, "\n").trim();

export const useCanListen = () => {
  const { settings } = useApp();
  return !!settings?.voice.server_tts || voicePref().engine === "device";
};

export const ListenButton = ({ id, text, label = "Ouvir" }: { id: string; text: string; label?: string }) => {
  const { settings } = useApp();
  const [cur, setCur] = useState<string | null>(playing?.key ?? null);
  useEffect(() => {
    listeners.add(setCur);
    return () => void listeners.delete(setCur);
  }, []);
  const mine = cur === id;
  const toggle = () => {
    playing?.q.stop();
    playing = null;
    if (mine) return announce();
    const q = speechQueue(!!settings?.voice.server_tts);
    playing = { key: id, q };
    announce();
    q.push(spoken(text));
    q.finish();
    q.done.finally(() => {
      if (playing?.key === id) {
        playing = null;
        announce();
      }
    });
  };
  return (
    <button onClick={toggle} data-testid={`listen-${id}`} data-state={mine ? "playing" : "idle"} aria-label={mine ? "Parar" : `${label} o arquivo`}
      className="shrink-0 inline-flex items-center gap-1 h-7 px-1.5 -my-1 rounded text-[11px] text-cyan-300 hover:bg-cyan-500/10">
      {mine ? <Square className="w-3 h-3 fill-current" /> : <Volume2 className="w-3.5 h-3.5" />} {mine ? "Parar" : label}
    </button>
  );
};

// ---------- the Planner's card: the plan approved once ----------
export const PlanDocCard = ({ msg, onBuild, onReject, canBuild }: { msg: Message; onBuild?: (m: Message) => Promise<void> | void; onReject?: (m: Message) => Promise<void> | void; canBuild: boolean }) => {
  const [busy, setBusy] = useState<"" | "build" | "reject">("");
  const [open, setOpen] = useState(false);
  const plan = msg.plan_doc!;
  const st = msg.plan_doc_status;
  const state = st === "approved" ? `aprovado${msg.plan_done?.length ? ` · ${msg.plan_done.length} de ${plan.files.length} gravados` : ""}` : st === "superseded" ? "substituído por um ajuste" : st === "rejected" ? "rejeitado" : canBuild ? "aguardando sua aprovação" : "plano";
  const go = async (kind: "build" | "reject") => {
    const fn = kind === "build" ? onBuild : onReject;
    if (!fn) return;
    setBusy(kind);
    try {
      await fn(msg);
    } finally {
      setBusy("");
    }
  };
  // Decided (approved, rejected, replaced): one line that opens on a tap; the construction is below.
  if (st && st !== "proposed" && !open)
    return (
      <button onClick={() => setOpen(true)} data-testid={`plan-doc-${msg.id}`} aria-expanded={false}
        className={`mt-3 w-full flex items-center gap-2 rounded-xl border px-3 h-10 text-left ${st === "approved" ? "" : "opacity-60"}`} style={{ borderColor: `${PLAN}44`, background: `${PLAN}08` }}>
        {st === "approved" ? <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" /> : <ListChecks className="w-4 h-4 text-slate-500 shrink-0" />}
        <span className="text-xs font-semibold text-emerald-200 truncate">{plan.title}</span>
        <span className="text-[11px] text-slate-500 shrink-0" data-testid={`plan-doc-state-${msg.id}`}>· {plan.steps.length} passos · {plan.files.length} {plan.files.length === 1 ? "arquivo" : "arquivos"}{st !== "approved" ? ` · ${state}` : ""}</span>
        <ChevronDown className="ml-auto w-4 h-4 text-slate-500 shrink-0" />
      </button>
    );
  return (
    <div className={`mt-3 rounded-xl border overflow-hidden ${st === "superseded" || st === "rejected" ? "opacity-60" : ""}`} style={{ borderColor: `${PLAN}55`, background: `${PLAN}0a` }} data-testid={`plan-doc-${msg.id}`}>
      <div className="flex items-center gap-2 px-3 py-2 border-b border-emerald-500/20">
        <ListChecks className="w-4 h-4 text-emerald-300 shrink-0" />
        <span className="text-xs font-semibold text-emerald-200 truncate">{plan.title}</span>
        <span className="ml-auto text-[11px] text-slate-400 shrink-0" data-testid={`plan-doc-state-${msg.id}`}>{state}</span>
        {open && <button onClick={() => setOpen(false)} aria-label="Recolher" className="-mr-1 w-6 h-6 grid place-items-center text-slate-500"><ChevronUp className="w-4 h-4" /></button>}
      </div>
      {plan.summary && <p className="px-3 pt-2 text-[12.5px] text-slate-300">{plan.summary}</p>}
      {!!plan.steps.length && (
        <ol className="px-3 py-2 space-y-1.5 text-[13px] text-slate-200">
          {plan.steps.map((s, i) => <li key={i} className="flex gap-2"><span className="text-slate-500 tabular-nums">{i + 1}.</span><span>{s}</span></li>)}
        </ol>
      )}
      {!!plan.files.length && (
        <ul className="px-3 pb-2 space-y-1">
          {plan.files.map((f: PlanFile) => {
            const I = OP_ICON[f.op] || FilePen;
            const done = msg.plan_done?.includes(f.path);
            return (
              <li key={f.path} className="flex items-center gap-2 text-[11.5px] min-w-0">
                {done ? <CheckCircle2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" /> : <I className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
                <code className="font-mono text-slate-300 truncate">{f.path}</code>
                <span className="text-slate-500 shrink-0">{OP_LABEL[f.op]}</span>
                {f.why && <span className="text-slate-500 truncate hidden sm:inline">· {f.why}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {st === "proposed" && (onReject || (canBuild && onBuild)) && (
        // Aprovar: on to the Build. Rejeitar: back to the Chat to talk it over. (A message here in the
        // Planner asking for a change makes her send the plan again, adjusted.)
        <div className="px-3 pb-3 pt-1 flex flex-wrap gap-2 justify-end">
          {onReject && (
            <button onClick={() => go("reject")} disabled={!!busy} data-testid={`plan-reject-doc-${msg.id}`}
              className="inline-flex items-center gap-1 h-9 px-3 rounded-md text-xs text-rose-200 bg-rose-900/30 border border-rose-700/50 hover:bg-rose-800/50 active:scale-95">
              {busy === "reject" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />} Rejeitar
            </button>
          )}
          {canBuild && onBuild && (
            <button onClick={() => go("build")} disabled={!!busy} data-testid={`plan-build-${msg.id}`}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md text-xs font-semibold text-slate-950 active:scale-95 disabled:opacity-60" style={{ background: PLAN }}>
              {busy === "build" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Aprovar e construir
            </button>
          )}
        </div>
      )}
    </div>
  );
};

// ---------- a build of the approved plan: checklist, Ouvir per file, Desfazer, Continuar ----------
export const BuildCard = ({ msg, actions, onAction, onContinue, color }: { msg: Message; actions: Action[]; onAction: (a: Action) => void; onContinue?: (m: Message) => void; color: string }) => {
  const { bumpActions } = useApp();
  const canListen = useCanListen();
  const [busy, setBusy] = useState(false);
  const b = msg.build!;
  const files = actions.filter((a) => a.type === "edit" || a.type === "delete");
  const applied = files.filter((a) => b.applied.includes(a.path));
  const outside = files.filter((a) => b.outside.includes(a.path));
  const live = applied.filter((a) => a.status === "executed");
  const undone = applied.length > 0 && applied.every((a) => a.status === "reverted");
  const undo = async () => {
    if (!window.confirm(`Desfazer esta construção? ${live.length === 1 ? "O arquivo volta" : `Os ${live.length} arquivos voltam`} a como estava antes.`)) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/plans/${msg.id}/undo`);
      (data.actions as Action[]).forEach(onAction);
      bumpActions();
      toast.success(data.kept.length ? `Desfeito, menos ${data.kept.length} que mudaram depois: ${data.kept.join(", ")}` : "Construção desfeita");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const total = applied.length + b.missing.length;
  return (
    <div className="mt-3 rounded-xl border overflow-hidden" style={{ borderColor: `${color}55`, background: `${color}0a` }} data-testid={`build-card-${msg.id}`}>
      <div className="flex items-center gap-2 px-3 py-2 border-b" style={{ borderColor: `${color}33` }}>
        <Hammer className="w-4 h-4 shrink-0" style={{ color }} />
        <span className="min-w-0">
          <span className="block text-xs font-semibold truncate" style={{ color }}>{b.title || "Construindo o plano"}</span>
          <span className="block text-[10.5px] text-slate-500">construção do plano aprovado</span>
        </span>
        <span className="ml-auto text-[11px] text-slate-400 shrink-0" data-testid={`build-state-${msg.id}`}>
          {undone ? "desfeito" : b.missing.length ? `${applied.length} de ${total} arquivos` : "plano concluído"}
        </span>
      </div>
      <ul className="px-3 py-2 space-y-1.5 text-[13px]">
        {applied.map((a) => (
          <li key={a.id} className="flex items-center gap-2 min-w-0">
            {a.status === "executed" ? <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color }} /> : <Circle className="w-4 h-4 text-slate-600 shrink-0" />}
            <code className={`font-mono text-[12px] truncate ${a.status === "executed" ? "text-slate-200" : "text-slate-500 line-through"}`}>{a.path}</code>
            <span className="text-[11px] text-slate-500 shrink-0">
              {a.status === "executed" ? (a.type === "delete" ? "apagado" : a.old_content ? `${(a.new_content || "").split("\n").length} linhas` : "novo") : a.status === "reverted" ? "desfeito" : a.status}
            </span>
            {canListen && a.type === "edit" && a.status === "executed" && <span className="ml-auto"><ListenButton id={`file-${a.id}`} text={a.new_content || ""} /></span>}
          </li>
        ))}
        {outside.map((a) => (
          <li key={a.id} className="flex items-center gap-2 min-w-0 text-amber-200/90">
            <Clock className="w-4 h-4 shrink-0" />
            <code className="font-mono text-[12px] truncate">{a.path}</code>
            <span className="text-[11px] text-slate-500 shrink-0">{a.status === "pending" ? "fora do plano · espera sua aprovação" : a.status === "executed" ? "aprovado" : a.status}</span>
          </li>
        ))}
        {b.missing.map((p) => (
          <li key={p} className="flex items-center gap-2 min-w-0 text-slate-500">
            <Circle className="w-4 h-4 shrink-0" />
            <code className="font-mono text-[12px] truncate">{p}</code>
            <span className="text-[11px] shrink-0">falta</span>
          </li>
        ))}
      </ul>
      <div className="px-3 pb-3 flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-slate-500">{undone ? "Os arquivos voltaram a como estavam." : b.missing.length ? "Ainda faltam arquivos do plano." : "Pronto. Os arquivos estão no Workspace."}</span>
        <span className="flex-1" />
        {!!b.missing.length && onContinue && !undone && (
          <button onClick={() => onContinue(msg)} data-testid={`build-continue-${msg.id}`}
            className="inline-flex items-center gap-1 h-8 px-3 rounded-md text-xs font-semibold text-slate-950 active:scale-95" style={{ background: color }}>
            <Play className="w-3.5 h-3.5" /> Continuar construção
          </button>
        )}
        {!!live.length && (
          <button onClick={undo} disabled={busy} data-testid={`build-undo-${msg.id}`}
            className="inline-flex items-center gap-1 h-8 px-3 rounded-md text-xs text-slate-300 border border-slate-700 hover:bg-slate-800/60 active:scale-95">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Undo2 className="w-3.5 h-3.5" />} Desfazer
          </button>
        )}
      </div>
    </div>
  );
};
