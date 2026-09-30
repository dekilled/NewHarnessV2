import { useState } from "react";
import { AlertTriangle, BookmarkPlus, Loader2, Square, Volume2 } from "lucide-react";
import { MODES } from "@/lib/modes";
import { Markdown } from "./Markdown";
import { ActionCard } from "./ActionCard";
import { SaveDecisionDialog } from "./SaveDecisionDialog";
import { ChainButton } from "./ChainButton";
import { CitationSheet } from "./CitationSheet";
import type { Action, Message } from "@/lib/types";
import { AuthImage } from "@/components/common/AuthImage";
import { ImageLightbox } from "@/components/common/ImageLightbox";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { speak, stopSpeaking, useSpeaking } from "@/lib/voice";

const SpeakButton = ({ msg }: { msg: Message }) => {
  const { settings } = useApp();
  const speaking = useSpeaking();
  if (!settings?.voice.has_key || msg.streaming || !msg.content.trim()) return null;
  const mine = speaking.id === msg.id;
  const toggle = () => (mine ? stopSpeaking() : speak(msg.id, msg.content).catch((e) => toast.error(e.message)));
  return (
    <button data-testid={`speak-btn-${msg.id}`} data-state={mine ? (speaking.loading ? "loading" : "playing") : "idle"} onClick={toggle}
      aria-label={mine ? "Parar leitura" : "Ler em voz alta"} title={mine ? "Parar" : "Ler em voz alta"}
      className={`w-6 h-6 -my-1 grid place-items-center rounded normal-case ${mine ? "text-cyan-300" : "text-slate-500 hover:text-slate-200"}`}>
      {mine && speaking.loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : mine ? <Square className="w-3 h-3 fill-current" /> : <Volume2 className="w-3.5 h-3.5" />}
    </button>
  );
};

/** Thumbnails of a message's images; tapping one opens it full screen. */
const Attachments = ({ ids }: { ids?: string[] }) => {
  const [open, setOpen] = useState<string | null>(null);
  if (!ids?.length) return null;
  return (
    <div className="flex flex-wrap gap-2 mb-2" data-testid="message-attachments">
      {ids.map((id) => (
        <AuthImage key={id} path={`/attachments/${id}`} onClick={() => setOpen(id)} testId={`message-image-${id}`}
          className={`${ids.length === 1 ? "max-h-72 max-w-full w-auto" : "w-28 h-28 object-cover"} rounded-lg border border-slate-800`} />
      ))}
      {open && <ImageLightbox path={`/attachments/${open}`} attachmentId={open} onClose={() => setOpen(null)} />}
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

export const MessageItem = ({ msg, actions, onAction, projectId }: {
  msg: Message; actions: Record<string, Action>; onAction: (a: Action) => void; projectId?: string;
}) => {
  const m = MODES[msg.mode] || MODES.chat;
  const [saving, setSaving] = useState(false);
  const [cite, setCite] = useState<number | null>(null);

  if (msg.role === "user") {
    return (
      <div className="rise pl-4 border-l-2 border-slate-700" data-testid={`chat-message-user-${msg.id}`}>
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.14em] text-slate-500 mb-1">
          <span>Você</span>
          <span className={`${m.text} opacity-80`}>· {m.name}</span>
          {msg.skill_id && <span className="text-fuchsia-300/80">· skill</span>}
        </div>
        <Attachments ids={msg.attachments} />
        {msg.content && (
          <div className="[&_.md]:text-slate-100 leading-relaxed">
            <Markdown>{hardBreaks(msg.content)}</Markdown>
          </div>
        )}
      </div>
    );
  }

  const parts = split(msg.content);
  return (
    <div className="rise pl-4 border-l-2" style={{ borderColor: `${m.hex}88` }} data-testid={`chat-message-assistant-${msg.id}`}>
      <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.14em] text-slate-500 mb-1">
        <span className={m.text}>Harness</span>
        {msg.model && <span className="font-mono normal-case tracking-normal text-slate-500">{msg.task} · {msg.model}</span>}
        {msg.streaming && <Loader2 className="w-3 h-3 animate-spin text-slate-400" />}
        <SpeakButton msg={msg} />
        {!msg.streaming && msg.mode === "plan" && projectId && (
          <button data-testid={`save-decision-btn-${msg.id}`} onClick={() => setSaving(true)} className="ml-auto inline-flex items-center gap-1 normal-case tracking-normal text-emerald-300 hover:text-emerald-200">
            <BookmarkPlus className="w-3.5 h-3.5" /> Registrar decisão
          </button>
        )}
      </div>
      <Attachments ids={msg.attachments} />
      <div className={msg.streaming && !msg.content ? "caret text-slate-500 text-sm" : ""}>
        {parts.map((p, i) => {
          if (p.kind === "text") return <Markdown key={i}>{p.text}</Markdown>;
          if (p.kind === "partial")
            return (
              <div key={i} className="my-2 flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-300">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> PROPOSTO · gerando {p.type.toLowerCase()} {p.path}
              </div>
            );
          const id = msg.action_ids?.[p.index];
          const a = id ? actions[id] : undefined;
          return a ? <ActionCard key={i} action={a} onChange={onAction} /> : (
            <div key={i} className="my-2 rounded-md border border-slate-800 px-3 py-2 text-xs text-slate-400 font-mono">
              {msg.streaming ? "PROPOSTO" : "proposta"} · {p.type.toLowerCase()} {p.path}
            </div>
          );
        })}
        {msg.streaming && msg.content && <span className="caret" />}
      </div>
      {msg.error && (
        <div className="mt-2 flex items-start gap-2 text-xs text-rose-300 bg-rose-950/40 border border-rose-900/60 rounded px-3 py-2" data-testid="chat-error">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {msg.error}
        </div>
      )}
      {!!msg.citations?.length && !msg.streaming && (
        <div className="mt-2 flex flex-wrap gap-1.5" data-testid={`message-citations-${msg.id}`}>
          {msg.citations.map((c, i) => (
            <button key={i} data-testid={`citation-chip-${msg.id}-${i}`} onClick={() => setCite(i)} className={`text-[11px] font-mono px-2 py-1 rounded-full border transition-colors hover:bg-slate-800 ${c.suspicious ? "border-rose-500/40 text-rose-300" : "border-slate-700 text-slate-400"}`}>
              [{i + 1}] {c.source}#{c.idx}
            </button>
          ))}
        </div>
      )}
      {!msg.streaming && msg.skill_id && <ChainButton skillId={msg.skill_id} output={msg.content} msgId={msg.id} />}
      {cite !== null && msg.citations?.[cite] && <CitationSheet c={msg.citations[cite]} index={cite} onClose={() => setCite(null)} />}
      {saving && projectId && <SaveDecisionDialog content={msg.content} projectId={projectId} onClose={() => setSaving(false)} />}
    </div>
  );
};
