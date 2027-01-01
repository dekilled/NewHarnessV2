// Fluid conversation (lib/fluid.ts): the Planner's plan and the build of it, as part of the text.
// No buttons: the user answers in words ("pode construir", "continua", "desfaz isso").
import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { diffRows } from "@/lib/diff";
import type { Action, Message, ToolUse } from "@/lib/types";
import { ReadFiles } from "./ReadFiles";
import { ConfirmCard, ToolRow, running } from "./ToolTrail";

export const WRITE_TOOLS = new Set(["edit_file", "write_file", "delete_file", "copy_file", "move_file"]);
// What she looked at in the project: the receipts behind "li", "procurei".
const READ_TOOLS = new Set(["list_files", "read_file", "search_code", "git_status", "git_diff", "read_terminal", "list_projects"]);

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


/** While she works: ONE quiet line where her text paused (what she is doing right now), and the
 *  calls that wait for the user (deleting a file). Done work goes to the WorkBlock at the end. */
export const calling = (c: { name: string; path: string }) => {
  const verb = { write_file: "Escrevendo", edit_file: "Editando", delete_file: "Apagando", copy_file: "Copiando", move_file: "Movendo" }[c.name];
  return verb ? `${verb} ${c.path || "um arquivo"}` : "pensando no próximo passo";
};
export const WorkingLine = ({ msg, sessionId }: { msg: Message; sessionId: string | null }) => {
  const tools = msg.tools ?? [];
  const waiting = tools.filter((t) => t.status === "confirm");
  const now = msg.streaming ? [...tools].reverse().find((t) => t.status === "running") : undefined;
  // Between two tools the model is thinking: still working while no new text came after the last one.
  // A call still being written: a whole chapter takes a while, and the line says which file.
  const writing = !now && !waiting.length && msg.streaming && msg.calling && msg.paused_at === msg.content.length && !READ_TOOLS.has(msg.calling.name) ? msg.calling : undefined;
  const between = !now && !writing && !waiting.length && !!msg.streaming && tools.length > 0 && msg.paused_at === msg.content.length;
  const written = new Set(tools.filter((t) => (t.name === "write_file" || t.name === "edit_file") && t.status === "ok").map((t) => t.args.caminho ?? t.args.path)).size;
  if (!now && !writing && !between && !waiting.length) return null;
  return (
    <div className="my-2 space-y-2" data-testid={`working-${msg.id}`}>
      {(now || writing || between) && (
        <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle min-w-0" data-testid="working-line">
          <span className="w-1.5 h-1.5 rounded-full bg-brand-300 animate-pulse shrink-0" />
          <span className={`truncate ${now?.line ? "shrink-0 max-w-[60%]" : ""}`}>{now ? running(now).replace(/…$/, "") : writing ? calling(writing) : "pensando no próximo passo"}</span>
          {now?.line && <span className="font-mono text-[11.5px] text-fg-faint truncate min-w-0" data-testid="running-line">{now.line}</span>}
          {(now ?? writing)?.name === "write_file" && written > 0 && <span className="shrink-0 text-fg-faint">· {written + 1}º arquivo</span>}
          {!now && !writing && written > 0 && <span className="shrink-0 text-fg-faint">· {written} {written === 1 ? "arquivo pronto" : "arquivos prontos"}</span>}
        </div>
      )}
      {waiting.map((t) => <ConfirmCard key={t.id} t={t} sessionId={sessionId} />)}
    </div>
  );
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One file she changed: what happened to it and, on a tap, the lines. */
const FileRow = ({ a, d, start, project }: { a: Action; d: { add: number; del: number }; start: boolean; project?: string }) => {
  const [show, setShow] = useState(start);
  const back = a.status === "reverted";
  if (a.type === "move") {
    return (
      <div className={`flex items-start gap-2 min-w-0 ${back ? "opacity-50" : ""}`} data-testid={`work-file-${a.path}`}>
        <span className="w-4 text-center shrink-0 text-brand-300">→</span>
        <span className="shrink-0">{back ? "desfeito" : "movi"}</span>
        <code className={`font-mono text-[12px] leading-5 text-fg-soft min-w-0 break-all ${back ? "line-through" : ""}`}>{a.command} → {a.path}</code>
      </div>
    );
  }
  const verb = a.type === "delete" ? "apaguei" : a.old_content ? "editei" : "criei";
  return (
    <div className={back ? "opacity-50" : ""}>
      <button type="button" onClick={() => setShow(!show)} aria-expanded={show} className="w-full flex items-center gap-2 min-w-0 text-left" data-testid={`work-file-${a.path}`}>
        <span className={`w-4 text-center shrink-0 ${verb === "criei" ? "text-ok-300" : verb === "apaguei" ? "text-danger-300" : "text-warn-300"}`}>{verb === "criei" ? "+" : verb === "apaguei" ? "−" : "✎"}</span>
        <span className="shrink-0">{back ? "desfeito" : verb}</span>
        <code className={`font-mono text-[12px] text-fg-soft truncate ${back ? "line-through" : ""}`}>{a.path}</code>
        {!back && !!d.add && <span className="font-mono text-[11.5px] text-ok-300 shrink-0">+{d.add}</span>}
        {!back && !!d.del && <span className="font-mono text-[11.5px] text-danger-300 shrink-0">−{d.del}</span>}
        <ChevronRight className={`w-3.5 h-3.5 ml-auto shrink-0 transition-transform ${show ? "rotate-90" : ""}`} />
      </button>
      {project && <div className="pl-6 text-[11.5px] text-fg-subtle truncate">em {project}</div>}
      {show && <DiffLines before={a.old_content || ""} after={a.type === "delete" ? "" : a.new_content || ""} />}
    </div>
  );
};

const MAX_ROWS = 60;
const DiffLines = ({ before, after }: { before: string; after: string }) => {
  const [all, setAll] = useState(false);
  const rows = useMemo(() => diffRows(before, after), [before, after]);
  const shown = all ? rows : rows.slice(0, MAX_ROWS);
  return (
    <div className="my-1.5 rounded border border-line/60 bg-surface-sunken/60 overflow-x-auto font-mono text-[11.5px] leading-5" data-testid="diff-lines">
      <div className="min-w-full w-max">
        {shown.map((r, i) => (
          <div key={i} className={`flex ${r.kind === "add" ? "bg-ok-500/10 text-ok-300" : r.kind === "del" ? "bg-danger-500/10 text-danger-300" : "text-fg-muted"}`}>
            <span className="w-9 shrink-0 text-right pr-2 text-fg-faint select-none">{r.kind === "gap" ? "…" : r.n ?? ""}</span>
            <span className="w-3 shrink-0 select-none">{r.kind === "add" ? "+" : r.kind === "del" ? "−" : ""}</span>
            <span className="whitespace-pre pr-3">{r.text || " "}</span>
          </div>
        ))}
      </div>
      {rows.length > shown.length && <button type="button" onClick={() => setAll(true)} className="w-full px-3 py-1.5 text-left text-fg-subtle hover:text-fg">ver mais {rows.length - shown.length} linhas</button>}
    </div>
  );
};

/** What she did in this answer, in one block at the end, closed until the user opens it:
 *  the files (created / edited / deleted, +/−) and the other tools (searches, phone, PC). */
export const WorkBlock = ({ msg, actions, bare = false }: { msg: Message; actions: Action[]; bare?: boolean }) => {
  const [open, setOpen] = useState(false);
  const { projects, activeProject } = useApp();
  if (msg.streaming) return null;
  // In the Chat, outside projects, each file says whose it is.
  const nameOf = (a: Action) => (activeProject ? undefined : projects.find((p) => p.id === a.project_id)?.name);
  const b = msg.build;
  const changes = actions.filter((a) => (a.type === "edit" || a.type === "delete" || a.type === "move") && (a.status === "executed" || a.status === "reverted")
    && (!b || b.applied.includes(a.path) || a.auto === "plan"));
  const moved = new Set(changes.filter((a) => a.type === "move").map((a) => a.id));
  // Several changes in the same file are one: what it was before this answer, and what it became.
  const key = (a: Action) => `${a.project_id}/${a.path}`;
  const files = [...new Set(changes.map(key))].map((k) => {
    const all = changes.filter((a) => key(a) === k && !(moved.has(a.id) && changes.some((b) => key(b) === k && !moved.has(b.id) && b.type === "edit")));
    return { ...all[all.length - 1], old_content: all[0].old_content };
  });
  const others: ToolUse[] = (msg.tools ?? []).filter((t) => t.status !== "confirm" && (!WRITE_TOOLS.has(t.name) || t.status === "error" || t.status === "denied"));
  const looks = others.filter((t) => READ_TOOLS.has(t.name)).length;
  const runs = others.filter((t) => t.run);
  // A command that never ended (he stopped it, or said no) has no receipt: it says so, by name.
  const cut = others.filter((t) => t.name === "run_command" && !t.run && t.args.comando);
  const acts = others.length - looks - runs.length - cut.length;
  // What the last run of each command said: the proof, in a word.
  const last = [...new Map(runs.map((t) => [t.run!.command, t.run!])).values()];
  if (!files.length && !others.length) return null;
  const undone = changes.length > 0 && changes.every((a) => a.status === "reverted");
  const diffs = files.map((a) => (a.type === "move" ? { add: 0, del: 0 } : a.type === "delete" ? { add: 0, del: (a.old_content || "").split("\n").length } : lineDiff(a.old_content || "", a.new_content || "")));
  const add = diffs.reduce((n, d) => n + d.add, 0);
  const del = diffs.reduce((n, d) => n + d.del, 0);
  const made = files.filter((a) => a.type === "edit" && !a.old_content).length;
  const edited = files.filter((a) => a.type === "edit" && a.old_content).length;
  const gone = files.filter((a) => a.type === "delete").length;
  const went = files.filter((a) => a.type === "move").length;
  const parts = [made && plural(made, "criado", "criados"), edited && plural(edited, "editado", "editados"), went && plural(went, "movido", "movidos"), gone && plural(gone, "apagado", "apagados")].filter(Boolean);
  const pending = actions.filter((a) => (a.type === "edit" || a.type === "delete") && a.status === "pending");
  const list = (
    <>
      {files.map((a, i) => <FileRow key={key(a)} a={a} d={diffs[i]} start={files.length <= 2} project={nameOf(a)} />)}
      {others.map((t) => <ToolRow key={t.id} t={t} />)}
      {!undone && files.length > 0 && <p className="pt-1 text-[11.5px] text-fg-subtle italic">{runs.some((t) => t.run!.ok && /^(git push|github (repo|secret))/.test(t.run!.command)) ? "Para voltar os arquivos, é só dizer “desfaz isso”. O que foi para o GitHub continua lá." : "Para voltar tudo, é só dizer “desfaz isso”."}</p>}
    </>
  );
  // In the sheet the seal opens (the phone): only the list.
  if (bare) return <div className="space-y-2 text-[13.5px] text-fg-muted" data-testid={`work-block-list-${msg.id}`}>{list}</div>;
  return (
    <>
    <div className="mt-3 rounded-lg border border-line/70 bg-surface-sunken/40 text-[12.5px]" data-testid={`work-block-${msg.id}`}>
      <button type="button" onClick={() => setOpen(!open)} className="w-full flex items-center gap-2 px-3 py-2 text-left text-fg-muted hover:text-fg" data-testid={`work-block-toggle-${msg.id}`}>
        <ChevronRight className={`w-3.5 h-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="min-w-0 leading-snug">
          {files.length > 0 && <b className="font-semibold text-fg-soft">{plural(files.length, "arquivo", "arquivos")}</b>}
          {files.length > 0 && parts.length > 0 && <span> · {parts.join(", ")}</span>}
          {files.length > 0 && others.length > 0 && <span> · </span>}
          {looks > 0 && <span>{plural(looks, "consulta aos arquivos", "consultas aos arquivos")}</span>}
          {looks > 0 && (acts > 0 || runs.length + cut.length > 0) && <span> · </span>}
          {runs.length + cut.length > 0 && <span>{plural(runs.length + cut.length, "comando", "comandos")}</span>}
          {runs.length + cut.length > 0 && acts > 0 && <span> · </span>}
          {acts > 0 && <span>{plural(acts, "outra ação", "outras ações")}</span>}
          {undone && <span className="italic"> · desfeito</span>}
        </span>
        {!undone && !!add && <span className="ml-auto font-mono text-[11.5px] text-ok-300 shrink-0">+{add}</span>}
        {!undone && !!del && <span className={`${add ? "" : "ml-auto "}font-mono text-[11.5px] text-danger-300 shrink-0`}>−{del}</span>}
      </button>
      {last.length + cut.length > 0 && (
        <div className="px-3 pb-2 -mt-0.5 space-y-0.5" data-testid="work-proofs">
          {last.slice(-4).map((r) => (
            <div key={r.command} className="flex items-center gap-2 min-w-0 text-[12px]">
              <span className={`w-3.5 text-center shrink-0 ${r.ok ? "text-ok-300" : "text-danger-300"}`}>{r.ok ? "✓" : "✕"}</span>
              <code className="font-mono text-fg-soft truncate">{r.command}</code>
              <span className={`shrink-0 ${r.ok ? "text-ok-300" : "text-danger-300"}`}>{r.kinds.includes("app") ? (r.ok ? "abriu" : "deu erro") : r.kinds.includes("git") ? (r.ok ? "feito" : "não deu") : r.ok ? "passou" : "falhou"}</span>
            </div>
          ))}
          {cut.slice(-2).map((t) => (
            <div key={t.id} className="flex items-center gap-2 min-w-0 text-[12px]">
              <span className="w-3.5 text-center shrink-0 text-fg-subtle">–</span>
              <code className="font-mono text-fg-soft truncate">{String(t.args.comando)}</code>
              <span className="shrink-0 text-fg-subtle">{t.status === "denied" ? "negado" : t.summary?.startsWith("Parado") || msg.interrupted ? "parado" : "não rodou"}</span>
            </div>
          ))}
        </div>
      )}
      {open && (
        <div className="px-3 pb-2.5 pt-0.5 space-y-1 text-fg-muted" data-testid={`work-block-list-${msg.id}`}>
          {list}
        </div>
      )}
      {pending.map((a) => (
        <div key={a.id} className="px-3 pb-2 flex items-center gap-2 min-w-0 text-warn-200/90">
          <span className="w-4 text-center shrink-0">?</span>
          <code className="font-mono text-[12px] truncate">{a.path}</code>
          <span className="text-[11.5px] text-fg-subtle shrink-0">{nameOf(a) ? `${nameOf(a)} · ` : ""}espera sua aprovação</span>
        </div>
      ))}
    </div>
    <ReadFiles files={files} />
    </>
  );
};
