import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Crystal } from "@/components/common/Brand";
import { listen, speakReply, stopReply, type Engine, type Listening } from "@/lib/voiceMode";
import { runDeferred } from "@/lib/deviceTools";
import type { ToolUse } from "@/lib/types";

type Phase = "listening" | "transcribing" | "thinking" | "speaking" | "idle";
const LABEL: Record<Phase, string> = {
  listening: "Ouvindo…",
  transcribing: "Entendendo…",
  thinking: "Pensando…",
  speaking: "Falando… toque para interromper",
  idle: "Toque no cristal para falar",
};

/**
 * Conversation by voice: listen → send → read the answer aloud → listen again, until closed.
 * `ask` sends a message through the normal chat and resolves with the answer's text (null on failure).
 */
export const VoiceMode = ({ engine, fishKey, ask, onClose }: { engine: Engine; fishKey: boolean; ask: (text: string) => Promise<{ id: string; text: string; tools: ToolUse[]; sessionId: string } | null>; onClose: () => void }) => {
  const [phase, setPhase] = useState<Phase>("listening");
  const [heard, setHeard] = useState("");
  const [level, setLevel] = useState(0);
  const [error, setError] = useState("");
  const alive = useRef(true);
  const current = useRef<Listening | null>(null);
  const wake = useRef<(() => void) | null>(null);
  const engineNow = useRef(engine);

  useEffect(() => {
    alive.current = true;
    (async () => {
      let misses = 0;
      while (alive.current) {
        // Two silences in a row (or an error): wait for a tap instead of listening forever.
        if (misses >= 2) {
          setPhase("idle");
          setLevel(0);
          await new Promise<void>((r) => (wake.current = r));
          wake.current = null;
          misses = 0;
          setError("");
          if (!alive.current) break;
        }
        setHeard("");
        setLevel(0);
        setPhase("listening");
        const l = listen(engineNow.current, { onPartial: setHeard, onLevel: setLevel, onTranscribing: () => setPhase("transcribing") });
        current.current = l;
        let text = "";
        try {
          const r = await l.done;
          if (r.cancelled) {
            misses = 2;
            continue;
          }
          text = r.text.trim();
        } catch (e: any) {
          // The browser's recognizer depends on its vendor's service (missing in plain Chromium): use Fish instead.
          if (engineNow.current === "browser" && fishKey) {
            engineNow.current = "fish";
            continue;
          }
          setError(e?.message || "Falha no microfone");
          misses = 2;
          continue;
        } finally {
          current.current = null;
        }
        if (!alive.current) break;
        if (!text) {
          misses++;
          continue;
        }
        misses = 0;
        setHeard(text);
        setLevel(0);
        setPhase("thinking");
        const reply = await ask(text);
        if (!alive.current) break;
        if (reply?.text.trim()) {
          setPhase("speaking");
          try {
            await speakReply(reply.id, reply.text, fishKey);
          } catch (e: any) {
            toast.error(e?.message || "Falha ao falar a resposta");
          }
        }
        // An app/link to open comes up after she finished speaking.
        const failed = await runDeferred(reply?.sessionId ?? null, reply?.tools ?? []);
        if (failed) toast.error(failed.summary);
      }
    })();
    return () => {
      alive.current = false;
      current.current?.cancel();
      stopReply();
      wake.current?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tap = () => {
    if (phase === "listening") current.current?.finish();
    else if (phase === "speaking") stopReply();
    else if (phase === "idle") wake.current?.();
  };

  const scale = phase === "listening" ? 1 + level * 0.35 : 1;
  const glow = phase === "speaking" ? "#a78bfa" : phase === "listening" ? "#818cf8" : "#64748b";
  return (
    <div className="p-3 pt-2" data-testid="voice-mode">
      <div className="relative rounded-xl border border-indigo-500/40 bg-slate-950/90 px-4 pt-4 pb-3 overflow-hidden" style={{ boxShadow: "0 0 0 1px #818cf814, 0 10px 40px -14px #818cf855" }}>
        <button onClick={onClose} aria-label="Sair do modo voz" data-testid="voice-mode-close"
          className="absolute top-2 right-2 w-9 h-9 grid place-items-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800">
          <X className="w-4 h-4" />
        </button>
        <div className="flex flex-col items-center gap-2">
          <button onClick={tap} aria-label={LABEL[phase]} data-testid="voice-mode-orb" data-phase={phase}
            className={`relative w-20 h-20 grid place-items-center rounded-full transition-transform duration-100 ${phase === "thinking" || phase === "transcribing" ? "animate-pulse" : ""}`}
            style={{ transform: `scale(${scale})` }}>
            <span className={`absolute inset-0 rounded-full blur-xl transition-colors ${phase === "speaking" ? "animate-pulse" : ""}`} style={{ background: `${glow}${phase === "idle" ? "22" : "44"}` }} />
            <Crystal size={56} glow={glow} />
          </button>
          <div className="text-[11px] uppercase tracking-[0.16em] text-slate-400" data-testid="voice-mode-status">{error ? "Toque no cristal para tentar de novo" : LABEL[phase]}</div>
          <div className="min-h-[1.5rem] max-h-24 overflow-y-auto text-center text-[15px] text-slate-100 leading-snug px-6" data-testid="voice-mode-text">
            {error ? <span className="text-rose-300 text-sm">{error}</span> : heard}
          </div>
        </div>
      </div>
    </div>
  );
};
