// Fluid conversation (lib/fluid.ts): the Planner's plan and the build of it, as part of the text.
// No buttons: the user answers in words ("pode construir", "continua", "desfaz isso").
import type { Action, Message } from "@/lib/types";

/** Lines added and removed, counted by content (good enough for a one-line summary). */
export const lineDiff = (before = "", after = "") => {
  if (!before) return { add: after ? after.split("\n").length : 0, del: 0 };
  const left = new Map<string, number>();
  for (const l of before.split("\n")) left.set(l, (left.get(l) || 0) + 1);
  let add = 0;
  for (const l of after.split("\n")) {
    const c = left.get(l) || 0;
    if (c) left.set(l, c - 1);
    else add++;
  }
  let del = 0;
  left.forEach((v) => (del += v));
  return { add, del };
};

const STATE: Record<string, string> = {
  proposed: "Quando quiser, é só dizer “pode construir”.",
  approved: "Aprovado.",
  superseded: "Substituído por um ajuste.",
  rejected: "Deixado de lado.",
};

export const PlanText = ({ msg }: { msg: Message }) => {
  const plan = msg.plan_doc!;
  const st = msg.plan_doc_status || "proposed";
  const old = st === "superseded" || st === "rejected";
  return (
    <div className={`mt-3 space-y-2 text-[13.5px] leading-relaxed ${old ? "opacity-55" : ""}`} data-testid={`plan-text-${msg.id}`}>
      {plan.title && <p className="font-semibold text-fg-strong">{plan.title}</p>}
      {plan.summary && <p className="text-fg-soft">{plan.summary}</p>}
      {!!plan.steps.length && (
        <ol className="list-decimal ml-5 space-y-1 text-fg marker:text-fg-subtle">
          {plan.steps.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
      )}
      {!!plan.files.length && (
        <p className="text-[12px] text-fg-subtle">
          {plan.files.length === 1 ? "Arquivo: " : "Arquivos: "}
          {plan.files.map((f, i) => (
            <span key={f.path}>{i > 0 && ", "}<code className="font-mono text-fg-muted">{f.path}</code></span>
          ))}
        </p>
      )}
      <p className="text-[12px] text-fg-subtle italic" data-testid={`plan-text-state-${msg.id}`}>{STATE[st] || ""}</p>
    </div>
  );
};

export const BuildLines = ({ msg, actions }: { msg: Message; actions: Action[] }) => {
  const b = msg.build!;
  const files = actions.filter((a) => a.type === "edit" || a.type === "delete");
  const applied = files.filter((a) => b.applied.includes(a.path));
  const outside = files.filter((a) => b.outside.includes(a.path) && a.status === "pending");
  const undone = applied.length > 0 && applied.every((a) => a.status === "reverted");
  return (
    <div className="mt-3 space-y-1 text-[12.8px] text-fg-muted" data-testid={`build-lines-${msg.id}`}>
      {applied.map((a) => {
        const gone = a.status === "reverted";
        const verb = a.type === "delete" ? "apaguei" : a.old_content ? "editei" : "criei";
        const d = a.type === "delete" ? { add: 0, del: (a.old_content || "").split("\n").length } : lineDiff(a.old_content || "", a.new_content || "");
        return (
          <div key={a.id} className={`flex items-center gap-2 min-w-0 ${gone ? "opacity-50" : ""}`}>
            <span className={`w-4 text-center shrink-0 ${verb === "criei" ? "text-ok-300" : verb === "apaguei" ? "text-danger-300" : "text-warn-300"}`}>{verb === "criei" ? "+" : verb === "apaguei" ? "−" : "✎"}</span>
            <span className="shrink-0">{gone ? "desfeito" : verb}</span>
            <code className={`font-mono text-[12px] text-fg-soft truncate ${gone ? "line-through" : ""}`}>{a.path}</code>
            {!gone && !!d.add && <span className="font-mono text-[11.5px] text-ok-300 shrink-0">+{d.add}</span>}
            {!gone && !!d.del && <span className="font-mono text-[11.5px] text-danger-300 shrink-0">−{d.del}</span>}
          </div>
        );
      })}
      {outside.map((a) => (
        <div key={a.id} className="flex items-center gap-2 min-w-0 text-warn-200/90">
          <span className="w-4 text-center shrink-0">?</span>
          <code className="font-mono text-[12px] truncate">{a.path}</code>
          <span className="text-[11.5px] text-fg-subtle shrink-0">fora do plano · espera sua aprovação</span>
        </div>
      ))}
      {!undone && !!b.missing.length && (
        <p className="pt-1 text-[12px] text-fg-subtle italic">Faltam {b.missing.join(", ")}. É só dizer “continua”.</p>
      )}
      {undone && <p className="pt-1 text-[12px] text-fg-subtle italic">Os arquivos voltaram a como estavam.</p>}
    </div>
  );
};

/** A command or file change, as one quiet line in the text (the approval itself floats over the composer). */
export const ActionLine = ({ a }: { a: Action }) => {
  const cmd = a.type === "command" || a.type === "run";
  const what = cmd ? a.command : a.path;
  const danger = a.level === "danger";
  const state =
    a.status === "pending" ? "aguardando você"
      : a.status === "executed" ? (a.auto === "free" ? "" : a.auto === "always" ? "permitido sempre" : a.auto === "plan" ? "" : "você permitiu")
        : a.status === "rejected" ? "você negou" : a.status === "blocked" ? "bloqueado pelo sandbox" : a.status === "failed" ? "falhou" : a.status === "reverted" ? "desfeito" : a.status;
  const verb = cmd
    ? (a.status === "executed" ? (a.type === "run" ? "iniciei" : "rodei") : a.type === "run" ? "quer iniciar" : "quer rodar")
    : a.type === "delete" ? (a.status === "executed" ? "apaguei" : "quer apagar") : (a.status === "executed" ? "gravei" : "quer gravar");
  return (
    <div className={`my-1.5 flex items-center gap-2 min-w-0 text-[12.8px] ${a.status === "pending" ? (danger ? "text-danger-300" : "text-warn-200") : "text-fg-muted"}`} data-testid={`action-line-${a.id}`}>
      <span className="w-4 text-center shrink-0">{danger ? "⚠" : cmd ? "›" : "✎"}</span>
      <span className="shrink-0">{verb}</span>
      <code className="font-mono text-[12px] text-fg-soft truncate">{what}</code>
      {state && <span className="text-[11.5px] text-fg-subtle shrink-0">· {state}</span>}
    </div>
  );
};
