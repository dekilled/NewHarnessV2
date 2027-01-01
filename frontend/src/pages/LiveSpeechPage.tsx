import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useApp } from "@/context/AppContext";
import { api, errMsg, streamChat } from "@/lib/api";
import { localNow, readyClientTools, runDeferred, runDeviceTool } from "@/lib/deviceTools";
import { remindersChanged } from "@/lib/reminders";
import { BARGE_MARGIN, bargePref, listen, plainSpeech, speechQueue, useVoiceEngine, type Listening, type SpeechQueue } from "@/lib/voiceMode";
import { IN_ANDROID_APP, onNativeMessage, runNativeAction } from "@/lib/nativeApp";
import type { GlobePhase } from "@/components/voice/Globe";
import { ConfirmCard } from "@/components/chat/ToolTrail";
import { LiveSpeechView } from "@/components/voice/LiveSpeechView";
import { editingFiles } from "@/lib/editing";
import { fluidOn } from "@/lib/fluid";
import type { ToolUse } from "@/lib/types";

// Live Speech: the continuous voice conversation, full screen (the look is components/voice/LiveSpeechView): you speak, she answers (spoken from her first sentence,
// short unless you ask for detail: backend voice rules), and she listens again on her own. A tap on
// the globe interrupts her (or ends your turn early). It is a normal conversation of the sidebar.
type Line = { who: "you" | "her"; text: string };
const MAX_LINES = 6;
const QUIET_TURNS_TO_PAUSE = 2; // silent turns in a row before pausing (saves the microphone)

export default function LiveSpeechPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { settings, activeProject, setActiveProjectId, setActiveSessionId, refreshSessions, refreshProjects } = useApp();
  const fishKey = !!settings?.voice.server_tts; // the server's voice: Fish, or Pocket TTS on the PC
  const engine = useVoiceEngine(!!settings?.voice.server_stt, settings?.voice.stt_engine === "local");
  const [phase, setPhase] = useState<GlobePhase>("idle");
  const [level, setLevel] = useState(0);
  const [partial, setPartial] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState<ToolUse | null>(null); // something that only goes with a tap (deleting a file)
  const [, setPaused] = useState(false);
  const sid = useRef<string | null>(params.get("session") || null);
  const movedTo = useRef("");  // the project she made out of this conversation
  const listening = useRef<Listening | null>(null);
  const speech = useRef<SpeechQueue | null>(null);
  const stream = useRef<AbortController | null>(null); // the answer being written (an interruption stops it too)
  const alive = useRef(true);
  const running = useRef(false);
  const hold = useRef(false); // Ctrl+Shift+M: the microphone closes and the conversation pauses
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
      await streamChat(id, { content: text, mode: "chat", use_rag: !!activeProject, voice: true, fluid: fluidOn(), ...editingFiles(activeProject?.id), client_tools: await readyClientTools(), client_now: localNow(), defer_launch: true }, (ev) => {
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
        } else if (ev.type === "tool_confirm") setAsking({ ...ev.tool, status: "confirm", confirm: { label: ev.label, reason: ev.reason } });
        else if (ev.type === "tool_end") {
          setAsking(null);
          if (ev.tool.status === "ok") {
            remindersChanged(ev.tool.name);
            if (ev.tool.name === "create_project") refreshProjects();
          }
        }
        else if (ev.type === "moved") movedTo.current = ev.project_id;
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
    setAsking(null);
    voice.finish();
    await voice.done;
    speech.current = null;
    const failed = await runDeferred(id, tools);
    if (failed) setError(failed.summary);
  }, [activeProject, refreshProjects]);

  /** Listen → answer → listen again, until paused, closed, or silent twice in a row. */
  const loop = useCallback(async () => {
    if (running.current || !engine) return;
    running.current = true;
    setPaused(false);
    setError("");
    let quiet = 0;
    try {
      while (alive.current && !hold.current) {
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
        if (!alive.current || heard.cancelled || hold.current) break;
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

  /** She stops talking and stops writing (what she said so far is kept); the loop then listens. */
  const interrupt = () => {
    speech.current?.stop();
    stream.current?.abort();
  };

  // Talking over her (Android): while she speaks, the phone's microphone waits for a voice louder than
  // her echo; then she stops and listens, as with a tap. Settings → Voz turns it off or tunes it.
  useEffect(() => {
    const pref = bargePref();
    if (!IN_ANDROID_APP || phase !== "speaking" || pref === "off") return;
    const off = onNativeMessage((m) => m.type === "barge-in" && interrupt());
    runNativeAction(`barge-start:${BARGE_MARGIN[pref]}`);
    return () => {
      off();
      runNativeAction("barge-stop");
    };
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard: Ctrl+M opens the microphone (resumes, or cuts her to listen), Ctrl+Shift+M closes it (pause).
  const keys = useRef({ phase, loop, interrupt: () => {} });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "m") return;
      e.preventDefault();
      if (e.shiftKey) {
        hold.current = true;
        listening.current?.cancel();
        speech.current?.stop();
        stream.current?.abort();
      } else {
        hold.current = false;
        const k = keys.current;
        if (k.phase === "speaking" || k.phase === "thinking") k.interrupt();
        else if (!running.current) k.loop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** The crystal or the microphone: her speech → cut it (she listens again); your turn → end it now; paused → resume. */
  keys.current = { phase, loop, interrupt };

  const tap = () => {
    if (phase === "speaking" || phase === "thinking") interrupt();
    else if (phase === "listening") listening.current?.finish();
    else if (!running.current) ((hold.current = false), loop());
  };

  const close = () => {
    alive.current = false;
    listening.current?.cancel();
    speech.current?.stop();
    stream.current?.abort();
    if (sid.current) {
      if (movedTo.current) setActiveProjectId(movedTo.current);
      setActiveSessionId(sid.current);
      refreshSessions();
    }
    navigate("/");
  };

  // Only what the four moments don't already say (titles in LiveSpeechView): errors and missing voice.
  const notice = error || (!engine ? "Procurando o reconhecimento de voz…" : "");

  // ---- quick composer: typing pauses the microphone; a message is answered like a spoken one
  const waitIdle = async () => {
    for (let i = 0; i < 100 && running.current; i++) await new Promise((r) => setTimeout(r, 50));
  };
  const onComposer = async (open: boolean) => {
    if (open) {
      hold.current = true;
      listening.current?.cancel();
      return;
    }
    hold.current = false;
    if (!running.current && !sending.current) loop();
  };
  const sending = useRef(false);
  const onSend = async (text: string, pinned: boolean) => {
    hold.current = true;
    listening.current?.cancel();
    interrupt();
    await waitIdle();
    sending.current = true;
    setError("");
    say("you", text);
    setPhase("thinking");
    try {
      await answer(text);
    } finally {
      sending.current = false;
    }
    if (!alive.current) return;
    if (pinned) {
      setPhase("idle"); // the composer stays open: wait for the next message
      return;
    }
    hold.current = false; // one message only: back to the voice
    loop();
  };

  return (
    <>
      <LiveSpeechView phase={phase} level={level} error={notice} captions={lines} partial={partial} onTap={tap} onClose={close} onComposer={onComposer} onSend={onSend} />
      {asking && <div className="fixed inset-x-3 bottom-28 z-[60] mx-auto max-w-md rounded-lg bg-tone-panel shadow-xl"><ConfirmCard t={asking} sessionId={sid.current} /></div>}
    </>
  );
}
