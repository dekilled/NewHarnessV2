import { useEffect, useState } from "react";
import { Message } from "@/lib/types";
import { useEmmaPhoto } from "@/lib/emmaPhoto";

/** What she is really doing. The photo never moves: the frame around it says it. */
export type EmmaState = "ready" | "thinking" | "working" | "writing" | "listening" | "speaking" | "waiting" | "done" | "error";

export const EMMA_LABEL: Record<EmmaState, string> = {
  ready: "pronta", thinking: "pensando", working: "trabalhando", writing: "escrevendo", listening: "ouvindo", speaking: "falando",
  waiting: "esperando você", done: "concluiu", error: "deu erro",
};

/** She is in the middle of something: the words under her photo take the theme's second color. */
export const BUSY = new Set<EmmaState>(["thinking", "working", "writing", "listening", "speaking"]);

// Nothing moves while nobody can see it (screen off, app in the background): index.css pauses the frames.
const mark = () => document.documentElement.toggleAttribute("data-hidden", document.hidden);
document.addEventListener("visibilitychange", mark);
mark();

/** The state of one answer, from what the server reported about it (never from what she wrote). */
export const stateOf = (m: Message): EmmaState => {
  const tools = m.tools || [];
  if (m.streaming) {
    if (tools.some((t) => t.status === "confirm")) return "waiting";
    if (m.calling || tools.some((t) => t.status === "running")) return "working";
    return m.content.length > (m.paused_at || 0) ? "writing" : "thinking";
  }
  return m.error ? "error" : "ready";
};

/** As stateOf, plus a short "concluiu" when an answer that did something ends with every claim proved. */
export const useAnswerState = (m: Message): EmmaState => {
  const s = stateOf(m);
  const good = !!m.ended_now && !m.error && !m.interrupted && !m.proofs?.open?.length && !!m.tools?.length && m.tools.every((t) => t.status === "ok");
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!good) return;
    const t = setTimeout(() => setOver(true), 6000);
    return () => clearTimeout(t);
  }, [good]);
  return s === "ready" && good && !over ? "done" : s;
};

/** Emma's photo in her frame. `level` (0 to 1): the microphone, while she listens. */
export const EmmaAvatar = ({ state = "ready", size = 32, level = 0, className = "" }: { state?: EmmaState; size?: number; level?: number; className?: string }) => {
  const photo = useEmmaPhoto();
  return (
    <span className={`emma-avatar ${className}`} data-state={state} data-testid="emma-avatar" role="img" aria-label={`Emma, ${EMMA_LABEL[state]}`}
      style={{ width: size, height: size, "--ring": `${Math.max(2, Math.round(size / 20))}px`, "--level": Math.min(1, Math.max(0, level)) } as React.CSSProperties}>
      <i className="emma-halo" />
      <i className="emma-ring" />
      <img src={photo} alt="" draggable={false} />
    </span>
  );
};
