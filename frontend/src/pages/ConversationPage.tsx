import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { X } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { api, errMsg, streamChat } from "@/lib/api";
import { localNow, readyClientTools, runDeferred, runDeviceTool } from "@/lib/deviceTools";
import { remindersChanged } from "@/lib/reminders";
import { listen, plainSpeech, speechQueue, useVoiceEngine, type Listening, type SpeechQueue } from "@/lib/voiceMode";
import { Globe, type GlobePhase } from "@/components/voice/Globe";
import type { ToolUse } from "@/lib/types";

// Continuous voice conversation, full screen: you speak, she answers (spoken from her first sentence,
// short unless you ask for detail: backend voice rules), and she listens again on her own. A tap on
// the globe interrupts her (or ends your turn early). It is a normal conversation of the sidebar.
type Line = { who: "you" | "her"; text: string };
const MAX_LINES = 6;
const QUIET_TURNS_TO_PAUSE = 2; // silent turns in a row before pausing (saves the microphone)

export default function ConversationPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { settings, activeProject, setActiveSessionId, refreshSessions } = useApp();
  const fishKey = !!settings?.voice.has_key;
  const engine = useVoiceEngine(fishKey);
  const [phase, setPhase] = useState<GlobePhase>("idle");
  const [level, setLevel] = useState(0);
  const [partial, setPartial] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState("");
  const [paused, setPaused] = useState(false);
  const sid = useRef<string | null>(params.get("session") || null);
  const listening = useRef<Listening | null>(null);
  const speech = useRef<SpeechQueue | null>(null);
  const stream = useRef<AbortController | null>(null); // the answer being written (an interruption stops it too)
  const alive = useRef(true);
  const running = useRef(false);
  const fishRef = useRef(fishKey);
  fishRef.current = fishKey;

  const say = (who: Line["who"], text: string) => setLines((prev) => [...prev.slice(-(MAX_LINES - 1)), { who, text }]);

  /** One turn: her answer, spoken while it streams in; actions that open apps run after she spoke. */
  const answer = useCallback(async (text: string) => {
    if (!sid.current) {
      const { data } = await api.post<{ id: string }>("/sessions", { mode: "chat", project_id: activeProject?.id ?? null });
      sid.current = data.id;
    }
    const id = sid.current;
    const voice = speechQueue(fishRef.current, () => alive.current && setPhase("speaking"));
    speech.current = voice;
    let content = "";
    let fed = 0;
    let tools: ToolUse[] = [];
    setLines((prev) => [...prev.slice(-(MAX_LINES - 1)), { who: "her", text: "" }]);
    const show = () => setLines((prev) => prev.map((l, i) => (i === prev.length - 1 ? { ...l, text: content } : l)));
    const ctrl = new AbortController();
    stream.current = ctrl;
    try {
      await streamChat(id, { content: text, mode: "chat", use_rag: !!activeProject, voice: true, client_tools: await readyClientTools(), client_now: localNow(), defer_launch: true }, (ev) => {
        if (ev.type === "delta") {
          content += ev.content;
          if (content.length > fed) voice.push(content.slice(fed));
          fed = content.length;
          show();
        } else if (ev.type === "rewrite") {
          content = ev.content;
          fed = Math.min(fed, content.length);
          show();
        } else if (ev.type === "tool_client") {
          const t = ev.tool;
          runDeviceTool(t.id, t.name, t.args, !!t.check).then((r) => api.post(`/sessions/${id}/tool-result`, { call_id: t.id, ...r }).catch(() => {}));
        } else if (ev.type === "tool_end" && ev.tool.status === "ok") remindersChanged(ev.tool.name);
        else if (ev.type === "error") setError(ev.error);
        else if (ev.type === "done") {
          content = ev.message.content;
          tools = ev.message.tools ?? [];
          show();
        }
      });
    } catch (e) {
      setError(errMsg(e));
    }
    voice.finish();
    await voice.done;
    speech.current = null;
    const failed = await runDeferred(id, tools);
    if (failed) setError(failed.summary);
  }, [activeProject]);

  /** Listen → answer → listen again, until paused, closed, or silent twice in a row. */
  const loop = useCallback(async () => {
    if (running.current || !engine) return;
    running.current = true;
    setPaused(false);
    setError("");
    let quiet = 0;
    try {
      while (alive.current) {
        setPartial("");
        setLevel(0);
        setPhase("listening");
        const l = listen(engine, { onPartial: setPartial, onLevel: setLevel });
        listening.current = l;
        let heard;
        try {
          heard = await l.done;
        } finally {
          listening.current = null;
        }
        if (!alive.current || heard.cancelled) break;
        const text = heard.text.trim();
        setPartial("");
        if (!text) {
          if (++quiet >= QUIET_TURNS_TO_PAUSE) break;
          continue;
        }
        quiet = 0;
        say("you", text);
        setPhase("thinking");
        await answer(text);
      }
    } catch (e) {
      setError(errMsg(e));
    } finally {
      running.current = false;
      if (alive.current) {
        setPhase("idle");
        setPaused(true);
        setLevel(0);
      }
    }
  }, [engine, answer]);

  // Starts as soon as the recognizer is known; stops everything when leaving.
  useEffect(() => {
    if (engine) loop();
  }, [engine, loop]);
  useEffect(() => {
    alive.current = true;
    document.documentElement.classList.add("conversation-page");
    return () => {
      alive.current = false;
      listening.current?.cancel();
      speech.current?.stop();
      stream.current?.abort();
      document.documentElement.classList.remove("conversation-page");
    };
  }, []);

  /** The globe: her speech → cut it (she listens again); your turn → end it now; paused → resume. */
  const tap = () => {
    if (phase === "speaking" || phase === "thinking") {
      // Interrupted: she stops talking and stops writing (what she said so far is kept), then listens.
      speech.current?.stop();
      stream.current?.abort();
    }
    else if (phase === "listening") listening.current?.finish();
    else if (!running.current) loop();
  };

  const close = () => {
    alive.current = false;
    listening.current?.cancel();
    speech.current?.stop();
    stream.current?.abort();
    if (sid.current) {
      setActiveSessionId(sid.current);
      refreshSessions();
    }
    navigate("/");
  };

  const status =
    error ? error :
    !engine ? "Procurando o reconhecimento de voz…" :
    phase === "listening" ? (partial ? "" : "Pode falar…") :
    phase === "thinking" ? "Pensando…" :
    phase === "speaking" ? "Toque no globo para interromper" :
    paused ? "Toque no globo para continuar" : "";

  return (
    <div className="fixed inset-0 z-50 bg-[#07060d] text-slate-100 flex flex-col" data-testid="conversation-page">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_45%_at_50%_42%,#4f46e522,transparent)]" />
      <header className="relative flex items-center justify-end px-4 pt-[max(env(safe-area-inset-top),12px)]">
        <button onClick={close} aria-label="Encerrar conversa" data-testid="conversation-close" className="w-11 h-11 grid place-items-center rounded-full text-slate-400 hover:text-white hover:bg-white/5">
          <X className="w-5 h-5" />
        </button>
      </header>
      <main className="relative flex-1 min-h-0 flex flex-col items-center justify-center gap-6 px-6">
        <Globe phase={phase} level={level} size={Math.min(300, Math.round(window.innerWidth * 0.7))} onClick={tap}
          label={phase === "speaking" ? "Interromper" : phase === "listening" ? "Terminei de falar" : "Conversar"} />
        <div className="h-6 text-sm text-slate-400" data-testid="conversation-status">{status}</div>
      </main>
      {/* Captions: the last lines of the conversation, fading upwards */}
      <section className="relative max-w-xl w-full mx-auto px-6 pb-[max(env(safe-area-inset-bottom),20px)] space-y-2 max-h-[34vh] overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_35%)]"
        data-testid="conversation-captions">
        {lines.map((l, i) => (
          <p key={i} className={`text-[15px] leading-snug ${l.who === "you" ? "text-slate-400 text-right" : "text-slate-100"}`}>{l.who === "her" ? plainSpeech(l.text) : l.text}</p>
        ))}
        {partial && <p className="text-[15px] leading-snug text-slate-500 text-right italic" data-testid="conversation-partial">{partial}</p>}
      </section>
    </div>
  );
}
