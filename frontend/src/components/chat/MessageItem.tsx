import { memo, useEffect, useState } from "react";
import { AlertTriangle, BookmarkPlus, Check, CheckCircle2, Compass, Copy, Hammer, Loader2, Pencil, RefreshCw, RotateCcw, Sparkles, Square, Volume2, Wrench } from "lucide-react";
import { MODES } from "@/lib/modes";
import { lookOf } from "@/lib/modeLook";
import { Markdown } from "./Markdown";
import { ActionCard } from "./ActionCard";
import { PlanCard } from "./PlanCard";
import { BuildCard, PlanDocCard } from "./PlanFlow";
import { ActionLine, PlanText, WorkBlock, WorkingLine } from "./FluidFlow";
import { QuestionCard, type AskAnswer } from "./QuestionCard";
import { SaveDecisionDialog } from "./SaveDecisionDialog";
import { ChainButton } from "./ChainButton";
import { CitationSheet } from "./CitationSheet";
import { ToolTrail } from "./ToolTrail";
import { Proofs } from "./Proofs";
import { ApkButton } from "./ApkButton";
import { AppButton } from "@/components/app/AppScreen";
import type { Action, BuildInfo, Message, ModeRecipe } from "@/lib/types";
import { AuthImage } from "@/components/common/AuthImage";
import { ImageLightbox } from "@/components/common/ImageLightbox";
import { FileChip, FileViewer } from "@/components/common/FileViewer";
import { attachmentMeta, type AttachmentMeta } from "@/lib/api";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { speak, stopSpeaking, useSpeaking } from "@/lib/voice";
import { speakable } from "@/lib/speakable";

export type TurnActions = { onEdit?: (text: string) => void; onRetry?: () => void; onRegenerate?: () => void; busy?: boolean };

const two = (n: number) => String(n).padStart(2, "0");
// "14:32" today, "ontem 09:10", "12/09 18:00" (with the year when it is not this one).
const when = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return hm;
  if (diff === 1) return `ontem ${hm}`;
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}${d.getFullYear() !== now.getFullYear() ? `/${d.getFullYear()}` : ""} ${hm}`;
};

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
};

const ActBtn = ({ label, onClick, children, testId, disabled }: { label: string; onClick: () => void; children: React.ReactNode; testId: string; disabled?: boolean }) => (
  <button data-testid={testId} onClick={onClick} disabled={disabled} aria-label={label} title={label}
    className="h-7 min-w-7 px-1.5 inline-flex items-center gap-1 rounded text-fg-subtle hover:text-fg hover:bg-surface-raised/60 disabled:opacity-40 disabled:pointer-events-none">
    {children}
  </button>
);

// Time + copy on every message; edit/retry/regenerate only on the last turn. Always visible on
// touch screens, on hover/focus with a mouse.
const MessageBar = ({ msg, turn, onStartEdit }: { msg: Message; turn?: TurnActions; onStartEdit?: () => void }) => {
  const [copied, setCopied] = useState(false);
  if (msg.streaming) return null;
  const copy = async () => {
    await copyText(msg.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const t = when(msg.created_at);
  return (
    <div className="mt-1 -ml-1.5 flex items-center gap-0.5 text-[11px] text-fg-subtle [@media(pointer:fine)]:opacity-0 [@media(pointer:fine)]:group-hover:opacity-100 focus-within:opacity-100 transition-opacity" data-testid={`message-bar-${msg.id}`}>
      {msg.content && (
        <ActBtn label={copied ? "Copiado" : "Copiar"} onClick={copy} testId={`copy-btn-${msg.id}`}>
          {copied ? <Check className="w-3.5 h-3.5 text-ok-400" /> : <Copy className="w-3.5 h-3.5" />}
        </ActBtn>
      )}
      {onStartEdit && <ActBtn label="Editar e reenviar" onClick={onStartEdit} testId={`edit-btn-${msg.id}`} disabled={turn?.busy}><Pencil className="w-3.5 h-3.5" /></ActBtn>}
      {turn?.onRetry && <ActBtn label="Tentar de novo" onClick={turn.onRetry} testId={`retry-btn-${msg.id}`} disabled={turn.busy}><RotateCcw className="w-3.5 h-3.5" /> <span>Tentar de novo</span></ActBtn>}
      {turn?.onRegenerate && <ActBtn label="Regenerar resposta" onClick={turn.onRegenerate} testId={`regenerate-btn-${msg.id}`} disabled={turn.busy}><RefreshCw className="w-3.5 h-3.5" /></ActBtn>}
      {t && <span className="ml-1 font-mono text-[10.5px] text-fg-faint" title={new Date(msg.created_at!).toLocaleString("pt-BR")} data-testid={`message-time-${msg.id}`}>{t}</span>}
    </div>
  );
};

const EditBox = ({ initial, onCancel, onSave }: { initial: string; onCancel: () => void; onSave: (t: string) => void }) => {
  const [text, setText] = useState(initial);
  return (
    <div className="space-y-2" data-testid="message-edit-box">
      <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(12, Math.max(3, text.split("\n").length + 1))} data-testid="message-edit-input"
        className="w-full rounded-md border border-line-strong bg-surface-sunken/70 px-3 py-2 text-base md:text-[13.5px] text-fg-strong focus:outline-none focus:border-brand-500/60" />
      <div className="flex gap-2 justify-end">
        <button onClick={onCancel} className="px-3 h-8 rounded-md text-xs text-fg-soft hover:bg-surface-raised" data-testid="message-edit-cancel">Cancelar</button>
        <button onClick={() => text.trim() && onSave(text.trim())} disabled={!text.trim()} className="px-3 h-8 rounded-md text-xs bg-brand-500 text-white disabled:opacity-40" data-testid="message-edit-save">Salvar e reenviar</button>
      </div>
    </div>
  );
};

const SpeakButton = ({ msg }: { msg: Message }) => {
  const { settings } = useApp();
  const speaking = useSpeaking();
  if (!settings?.voice.server_tts || msg.streaming || !msg.content.trim()) return null;
  const mine = speaking.id === msg.id;
  // Only what she said: files, commands and cards are not read (a file has its own "Ouvir").
  const toggle = () => (mine ? stopSpeaking() : speak(msg.id, speakable()(msg.content)).catch((e) => toast.error(e.message)));
  return (
    <button data-testid={`speak-btn-${msg.id}`} data-state={mine ? (speaking.loading ? "loading" : "playing") : "idle"} onClick={toggle}
      aria-label={mine ? "Parar leitura" : "Ler em voz alta"} title={mine ? "Parar" : "Ler em voz alta"}
      className={`w-6 h-6 -my-1 grid place-items-center rounded normal-case ${mine ? "text-brand2-300" : "text-fg-subtle hover:text-fg"}`}>
      {mine && speaking.loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : mine ? <Square className="w-3 h-3 fill-current" /> : <Volume2 className="w-3.5 h-3.5" />}
    </button>
  );
};

/** Thumbnails of a message's images; tapping one opens it full screen. */
const AttachmentItem = ({ id, single, onOpen }: { id: string; single: boolean; onOpen: (m: AttachmentMeta) => void }) => {
  const [meta, setMeta] = useState<AttachmentMeta | null>(null);
  useEffect(() => {
    attachmentMeta(id).then(setMeta, () => setMeta({ id, mime: "", name: "anexo indisponível", size: 0, type: "text" }));
  }, [id]);
  if (!meta) return <div className="w-28 h-14 rounded-lg border border-line bg-surface/50 animate-pulse" />;
  if (meta.type === "image")
    return <AuthImage path={`/attachments/${id}`} onClick={() => onOpen(meta)} testId={`message-image-${id}`}
      className={`${single ? "max-h-72 max-w-full w-auto" : "w-28 h-28 object-cover"} rounded-lg border border-line`} />;
  return <FileChip name={meta.name} size={meta.size || undefined} type={meta.type} onClick={meta.mime ? () => onOpen(meta) : undefined} testId={`message-file-${id}`} />;
};

const Attachments = ({ ids }: { ids?: string[] }) => {
  const [open, setOpen] = useState<AttachmentMeta | null>(null);
  if (!ids?.length) return null;
  return (
    <div className="flex flex-wrap gap-2 mb-2" data-testid="message-attachments">
      {ids.map((id) => <AttachmentItem key={id} id={id} single={ids.length === 1} onOpen={setOpen} />)}
      {open?.type === "image" && <ImageLightbox path={`/attachments/${open.id}`} name={open.name} attachmentId={open.id} onClose={() => setOpen(null)} />}
      {open && open.type !== "image" && <FileViewer id={open.id} onClose={() => setOpen(null)} />}
    </div>
  );
};

const BLOCK = /<<<HARNESS:(EDIT|DELETE|COMMAND|RUN)(?:\s+path="([^"]*)")?>>>\n?([\s\S]*?)<<<END>>>/g;
const OPEN = /<<<HARNESS:(EDIT|DELETE|COMMAND|RUN)(?:\s+path="([^"]*)")?>>>[\s\S]*$/;

type Part = { kind: "text"; text: string } | { kind: "block"; index: number; type: string; path: string } | { kind: "partial"; type: string; path: string };

function split(content: string): Part[] {
  const parts: Part[] = [];
  let last = 0;
  let i = 0;
  for (const m of Array.from(content.matchAll(BLOCK))) {
    if (m.index! > last) parts.push({ kind: "text", text: content.slice(last, m.index) });
    parts.push({ kind: "block", index: i++, type: m[1], path: m[2] || "" });
    last = m.index! + m[0].length;
  }
  const rest = content.slice(last);
  const open = rest.match(OPEN);
  if (open) {
    if (open.index! > 0) parts.push({ kind: "text", text: rest.slice(0, open.index) });
    parts.push({ kind: "partial", type: open[1], path: open[2] || "" });
  } else if (rest) parts.push({ kind: "text", text: rest });
  return parts;
}

/** Single line breaks count in the user's text (Enter means a new line), except inside ``` fences. */
const hardBreaks = (text: string) =>
  text.split(/(```[\s\S]*?(?:```|$))/g).map((chunk, i) => (i % 2 ? chunk : chunk.replace(/(?<!\n)\n(?!\n)/g, "  \n"))).join("");

type ItemProps = {
  msg: Message; actions: Record<string, Action>; onAction: (a: Action) => void; projectId?: string; turn?: TurnActions;
  /** From the page, not the app context: a context change (sessions, panels…) would redraw every message. */
  sessionId?: string | null; recipes?: ModeRecipe[];
  /** Answers to the card of questions this message ended with (they go as the next message). */
  onAnswer?: (msg: Message, answers: AskAnswer[]) => void;
  /** The plan flow (PlanFlow.tsx): approve and build, ask for changes, continue a build. */
  plan?: PlanHandlers;
};
export type PlanHandlers = {
  canBuild: boolean; onBuild: (m: Message) => Promise<void>; onReject: (m: Message) => Promise<void>; onContinue: (m: Message) => void;
  onRecount: (id: string, b: BuildInfo) => void;
  /** Fluid conversation: the plan and the build read as text, with no buttons (asked for in words). */
  fluid?: boolean;
  /** Fluid conversation: the message whose offer is still open (the last answer) and "Fazer" on it. */
  openOffer?: string | null;
  onOffer?: (m: Message) => void;
  /** Quiet bubbles (fluid conversation on): your message on the right, Emma with her orb; the action
   *  shows only as a small "construindo / planejando", the model in the name's tooltip. */
  quiet?: boolean;
};

// Quiet bubbles: what she is doing, said small (nothing while just talking).
const DOING: Partial<Record<string, string>> = { plan: "planejando", build: "construindo", workspace: "construindo" };

/** Emma's orb by her messages; it breathes while she writes. */
const EmmaOrb = ({ busy }: { busy: boolean }) => (
  <span className={`mt-0.5 w-7 h-7 rounded-full shrink-0 ${busy ? "animate-pulse" : ""}`} aria-hidden
    style={{ background: "radial-gradient(circle at 35% 30%, #f5d0fe, #c084fc 35%, #7c3aed 70%, #312e81)", boxShadow: "0 0 0 1px rgba(255,255,255,.12) inset, 0 0 16px rgba(167,139,250,.35)" }} />
);

const MessageItemView = ({ msg, actions, onAction, projectId, turn, onAnswer, sessionId, recipes, plan }: ItemProps) => {
  const [editing, setEditing] = useState(false);
  const m = MODES[msg.mode] || MODES.chat;
  const [saving, setSaving] = useState(false);
  const [cite, setCite] = useState<number | null>(null);
  // The mode it was written in (a recipe from the Modos page): its name and color.
  const look = lookOf(msg.mode, msg.mode_id ? recipes?.find((r) => r.key === msg.mode_id) : null);

  // A message the app sent for you (plan / build): a step in the conversation, not a bubble.
  if (msg.role === "user" && msg.marker) {
    const step = msg.marker === "plan" ? { icon: Compass, text: "Planner · montando o plano" }
      : msg.marker === "build" ? { icon: CheckCircle2, text: "Plano aprovado · Build" }
      : msg.marker === "offer" ? { icon: Sparkles, text: "Emma livre · fazendo o que ofereceu" } : { icon: Hammer, text: "Continuando a construção" };
    const I = step.icon;
    return (
      <div className="flex items-center gap-3 rise" data-testid={`step-marker-${msg.id}`}>
        <span className="flex-1 h-px" style={{ background: `${look.hex}40` }} />
        <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.12em]" style={{ color: look.hex }}>
          <I className="w-3.5 h-3.5" /> {step.text}
        </span>
        <span className="flex-1 h-px" style={{ background: `${look.hex}40` }} />
      </div>
    );
  }
  if (msg.role === "user" && plan?.quiet) {
    return (
      <div className="group rise flex flex-col items-end" data-testid={`chat-message-user-${msg.id}`}>
        <Attachments ids={msg.attachments} />
        {editing && turn?.onEdit ? (
          <div className="w-full"><EditBox initial={msg.content} onCancel={() => setEditing(false)} onSave={(t) => { setEditing(false); turn.onEdit!(t); }} /></div>
        ) : (
          msg.content && (
            <div className="max-w-[85%] rounded-2xl rounded-br-md border border-brand-500/20 bg-brand-500/10 px-4 py-2.5 [&_.md]:text-fg-strong leading-relaxed">
              <Markdown>{hardBreaks(msg.content)}</Markdown>
            </div>
          )
        )}
        {!editing && <MessageBar msg={msg} turn={turn} onStartEdit={turn?.onEdit ? () => setEditing(true) : undefined} />}
      </div>
    );
  }
  if (msg.role === "user") {
    return (
      <div className="group rise pl-4 border-l-2 border-line-strong" data-testid={`chat-message-user-${msg.id}`}>
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.14em] text-fg-subtle mb-1">
          <span>Você</span>
          <span className="opacity-80" style={{ color: look.hex }}>· {look.name}</span>
          {msg.skill_id && <span className="text-brand3-300/80">· skill</span>}
        </div>
        <Attachments ids={msg.attachments} />
        {editing && turn?.onEdit ? (
          <EditBox initial={msg.content} onCancel={() => setEditing(false)} onSave={(t) => { setEditing(false); turn.onEdit!(t); }} />
        ) : (
          msg.content && (
            <div className="[&_.md]:text-fg-strong leading-relaxed">
              <Markdown>{hardBreaks(msg.content)}</Markdown>
            </div>
          )
        )}
        {!editing && <MessageBar msg={msg} turn={turn} onStartEdit={turn?.onEdit ? () => setEditing(true) : undefined} />}
      </div>
    );
  }

  // She passed the turn to the Planner without a word: the step marker that follows says it all.
  if (msg.handoff && !msg.streaming && !msg.content.trim() && !msg.tools?.length) return null;
  // The card of questions (ASK block) shows as a card once the answer is done; while it streams, a hint.
  const asking = !!msg.streaming && /<<<HARNESS:ASK>>>/.test(msg.content);
  const planning = !!msg.streaming && /<<<HARNESS:PLAN>>>/.test(msg.content);
  const parts = split(msg.content.replace(/<<<HARNESS:(ASK|PLAN|PLANNER|OFFER)>>>[\s\S]*?(<<<END>>>|$)/g, ""));
  // A build of an approved plan: its files are in the build card, not one card each.
  const inBuild = (a: Action) => !!msg.build && (a.type === "edit" || a.type === "delete") && msg.build.applied.includes(a.path);
  const msgActions = (msg.action_ids ?? []).map((id) => actions[id]).filter(Boolean);
  return (
    <div className={plan?.quiet ? "group rise flex gap-3" : "group rise pl-4 border-l-2"} style={plan?.quiet ? undefined : { borderColor: `${look.hex}88` }} data-testid={`chat-message-assistant-${msg.id}`}>
      {plan?.quiet && <EmmaOrb busy={!!msg.streaming} />}
      <div className={plan?.quiet ? "flex-1 min-w-0" : "contents"}>
      {plan?.quiet ? (
        <div className="flex items-center gap-2 text-[12px] text-fg-muted mb-1 min-h-[24px]">
          <span className="font-semibold text-fg-soft" title={msg.model ? `${msg.task} · ${msg.model}` : undefined} data-testid={`message-author-${msg.id}`}>Emma</span>
          {DOING[msg.mode] && (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-fg-subtle" data-testid={`message-doing-${msg.id}`}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: look.hex }} /> {DOING[msg.mode]}
            </span>
          )}
          {msg.interrupted && <span className="text-[11px] text-warn-300/80" data-testid={`message-interrupted-${msg.id}`}>· interrompida</span>}
          <SpeakButton msg={msg} />
        </div>
      ) : (
      <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.14em] text-fg-subtle mb-1">
        <span style={{ color: look.hex }}>Lumna</span>
        {msg.model && <span className="font-mono normal-case tracking-normal text-fg-subtle">{msg.task} · {msg.model}</span>}
        {!!msg.tools_offered?.length && (
          // How many tools the model had for this answer (names on hover).
          <span className="inline-flex items-center gap-0.5 normal-case tracking-normal text-fg-subtle" title={`Ferramentas disponíveis: ${msg.tools_offered.join(", ")}`} data-testid={`message-tools-offered-${msg.id}`}>
            <Wrench className="w-3 h-3" />{msg.tools_offered.length}
          </span>
        )}
        {msg.streaming && <Loader2 className="w-3 h-3 animate-spin text-fg-muted" />}
        {msg.interrupted && <span className="normal-case tracking-normal text-warn-300/80" data-testid={`message-interrupted-${msg.id}`}>· interrompida</span>}
        <SpeakButton msg={msg} />
        {!msg.streaming && msg.mode === "plan" && projectId && (
          <button data-testid={`save-decision-btn-${msg.id}`} onClick={() => setSaving(true)} className="ml-auto inline-flex items-center gap-1 normal-case tracking-normal text-ok-300 hover:text-ok-200">
            <BookmarkPlus className="w-3.5 h-3.5" /> Registrar decisão
          </button>
        )}
      </div>
      )}
      <Attachments ids={msg.attachments} />
      {!plan?.quiet && <ToolTrail tools={msg.tools} sessionId={sessionId ?? null} />}
      <div className={msg.streaming && !msg.content ? "caret text-fg-subtle text-sm" : ""}>
        {parts.map((p, i) => {
          if (p.kind === "text") return <Markdown key={i}>{p.text}</Markdown>;
          if (p.kind === "partial")
            return (
              <div key={i} className="my-2 flex items-center gap-2 rounded-md border border-warn-500/30 bg-warn-500/5 px-3 py-2 text-xs text-warn-300">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> PROPOSTO · gerando {p.type.toLowerCase()} {p.path}
              </div>
            );
          const id = msg.action_ids?.[p.index];
          const a = id ? actions[id] : undefined;
          if (a && inBuild(a)) return null;
          if (a && (a.type === "move" || (plan?.fluid && (a.type === "edit" || a.type === "delete")))) return null;  // in the work block at the end
          if (a && plan?.fluid) return <ActionLine key={i} a={a} />;  // the approval floats over the composer
          return a ? <ActionCard key={i} action={a} onChange={onAction} inPlan={!!msg.plan && (a.type === "edit" || a.type === "delete")} /> : (
            <div key={i} className="my-2 rounded-md border border-line px-3 py-2 text-xs text-fg-muted font-mono">
              {msg.streaming ? "PROPOSTO" : "proposta"} · {p.type.toLowerCase()} {p.path}
            </div>
          );
        })}
        {planning && <div className="my-2 inline-flex items-center gap-2 text-xs text-ok-300"><Loader2 className="w-3.5 h-3.5 animate-spin" /> montando o plano…</div>}
        {asking && <div className="my-2 inline-flex items-center gap-2 text-xs" style={{ color: look.hex }}><Loader2 className="w-3.5 h-3.5 animate-spin" /> preparando as perguntas…</div>}
        {msg.streaming && msg.content && !(plan?.quiet && (msg.tools?.some((t) => t.status === "running") || (!!msg.tools?.length && msg.paused_at === msg.content.length))) && <span className="caret" />}
        {plan?.quiet && <WorkingLine msg={msg} sessionId={sessionId ?? null} />}
      </div>
      {msg.offer && !msg.streaming && plan?.fluid && (
        // Her offer, said small: "vai" in the box does the same as the button.
        <div className="mt-2 flex items-center gap-2 text-[12.5px] text-fg-muted" data-testid={`offer-${msg.id}`}>
          <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: look.hex }} />
          <span className="min-w-0 flex-1">{msg.offer}</span>
          {plan.openOffer === msg.id && plan.onOffer && (
            <button data-testid={`offer-do-${msg.id}`} onClick={() => plan.onOffer!(msg)}
              className="shrink-0 rounded-full border px-3 py-1 text-[12px] font-medium hover:bg-surface-raised transition-colors" style={{ borderColor: `${look.hex}66`, color: look.hex }}>
              Fazer
            </button>
          )}
        </div>
      )}
      {!!msg.check?.length && !msg.streaming && (
        // Said by the app, not by her: what the record doesn't confirm (backend/truth.py).
        <div className="mt-2 flex items-start gap-2 text-[12.5px] text-warn-200" data-testid={`check-${msg.id}`}>
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> <span className="min-w-0">{msg.check.join(" ")}</span>
        </div>
      )}
      {plan?.quiet && <WorkBlock msg={msg} actions={plan?.fluid ? msgActions : []} />}
      {msg.app && !msg.streaming && <div><AppButton app={msg.app} /></div>}
      {msg.apk && !msg.streaming && <ApkButton apk={msg.apk} />}
      <Proofs msg={msg} />
      {!!msg.questions?.length && !msg.streaming && (
        <QuestionCard questions={msg.questions} color={look.hex} answered={msg.answers} onSubmit={onAnswer ? (a) => onAnswer(msg, a) : undefined} />
      )}
      {msg.plan_doc && !msg.streaming && (plan?.fluid ? <PlanText msg={msg} /> :
        <PlanDocCard msg={msg} canBuild={!!plan?.canBuild} onBuild={plan?.onBuild} onReject={plan?.onReject} />
      )}
      {msg.build && !msg.streaming && (
        plan?.fluid ? null : <BuildCard msg={msg} actions={msgActions} onAction={onAction} onContinue={plan?.onContinue} color={look.hex} />
      )}
      {msg.plan && !msg.streaming && !plan?.fluid && (!msg.build || msgActions.some((a) => !inBuild(a) && a.status === "pending" && (a.type === "edit" || a.type === "delete"))) && (
        <PlanCard messageId={msg.id} actions={msg.build ? msgActions.filter((a) => !inBuild(a)) : msgActions} onAction={onAction} outside={!!msg.build} onBuild={plan?.onRecount} />
      )}
      {msg.error && (
        <div className="mt-2 flex items-start gap-2 text-xs text-danger-300 bg-danger-950/40 border border-danger-900/60 rounded px-3 py-2" data-testid="chat-error">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {msg.error}
        </div>
      )}
      {!!msg.citations?.length && !msg.streaming && (
        <div className="mt-2 flex flex-wrap gap-1.5" data-testid={`message-citations-${msg.id}`}>
          {msg.citations.map((c, i) => (
            <button key={i} data-testid={`citation-chip-${msg.id}-${i}`} onClick={() => setCite(i)} className={`text-[11px] font-mono px-2 py-1 rounded-full border transition-colors hover:bg-surface-raised ${c.suspicious ? "border-danger-500/40 text-danger-300" : "border-line-strong text-fg-muted"}`}>
              [{i + 1}] {c.source}#{c.idx}
            </button>
          ))}
        </div>
      )}
      <MessageBar msg={msg} turn={turn} />
      {!msg.streaming && msg.skill_id && <ChainButton skillId={msg.skill_id} output={msg.content} msgId={msg.id} />}
      {cite !== null && msg.citations?.[cite] && <CitationSheet c={msg.citations[cite]} index={cite} onClose={() => setCite(null)} />}
      {saving && projectId && <SaveDecisionDialog content={msg.content} projectId={projectId} onClose={() => setSaving(false)} />}
      </div>
    </div>
  );
};

// A finished message draws once: while an answer streams in, only that one changes (msg is a new
// object) and the rest of the conversation is left alone. Of the actions, only its own matter.
const same = (a: ItemProps, b: ItemProps) =>
  a.msg === b.msg && a.onAction === b.onAction && a.projectId === b.projectId && a.turn === b.turn && a.onAnswer === b.onAnswer &&
  a.sessionId === b.sessionId && a.recipes === b.recipes && a.plan === b.plan &&
  (a.msg.action_ids ?? []).every((id) => a.actions[id] === b.actions[id]);

export const MessageItem = memo(MessageItemView, same);
