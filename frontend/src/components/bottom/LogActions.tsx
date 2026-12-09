// A process's log, out of the app in one tap: "Copiar log" (to paste anywhere) and "Levar pro chat"
// (into the message box, for Emma to read). The way to see why a preview "crashed" from the phone.
import { useState } from "react";
import { Copy, Loader2, MessageSquareShare } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { api } from "@/lib/api";
import { seedChat } from "@/lib/seed";
import type { AppProcess } from "@/lib/types";

type Line = { n: number; t: string; line: string; error: boolean };
const TAIL = 80;

/** The command, how it ended, and the last lines of its log. */
export const logText = async (p: AppProcess): Promise<string> => {
  const { data } = await api.get<{ lines: Line[] }>(`/processes/${p.id}/logs`, { params: { since: 0 } });
  const lines = data.lines.slice(-TAIL).map((l) => l.line);
  const end = p.exit_code !== null && p.exit_code !== undefined ? ` (código ${p.exit_code})` : "";
  return [`$ ${p.command}`, `status: ${p.status}${end}`, "", ...lines].join("\n");
};

/** Clipboard, with the old way for WebViews where navigator.clipboard is missing or refused. */
export const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
};

export const LogActions = ({ process: p, compact = false }: { process: AppProcess; compact?: boolean }) => {
  const [busy, setBusy] = useState<"" | "copy" | "chat">("");
  const run = async (kind: "copy" | "chat") => {
    setBusy(kind);
    try {
      const text = await logText(p);
      if (kind === "copy") {
        if (await copyText(text)) toast.success("Log copiado");
        else toast.error("Não consegui copiar");
      }
      else seedChat(`O app parou com erro. Me ajuda a entender o que aconteceu?\n\n\`\`\`\n${text}\n\`\`\`\n`);
    } catch {
      toast.error("Não consegui ler o log");
    } finally {
      setBusy("");
    }
  };
  const btn = "inline-flex items-center gap-1 px-2 py-0.5 rounded border border-line-strong text-fg-soft hover:bg-surface-raised disabled:opacity-50";
  return (
    <span className="inline-flex gap-1.5" data-testid={`log-actions-${p.id}`}>
      <button onClick={() => run("copy")} disabled={!!busy} className={btn} data-testid="log-copy-btn">
        {busy === "copy" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Copy className="w-3 h-3" />} {compact ? "copiar" : "Copiar log"}
      </button>
      <button onClick={() => run("chat")} disabled={!!busy} className={btn} data-testid="log-to-chat-btn">
        {busy === "chat" ? <Loader2 className="w-3 h-3 animate-spin" /> : <MessageSquareShare className="w-3 h-3" />} {compact ? "pro chat" : "Levar pro chat"}
      </button>
    </span>
  );
};
