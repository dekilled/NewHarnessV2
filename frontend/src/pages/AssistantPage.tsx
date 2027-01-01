import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Eye, Keyboard, Loader2, Maximize2, Mic, SendHorizontal, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { api, errMsg, streamChat } from "@/lib/api";
import { DESKTOP, IN_ANDROID_APP, onNativeMessage, runNativeAction } from "@/lib/nativeApp";
import { remindersChanged } from "@/lib/reminders";
import { clientTools, readyClientTools, localNow, runDeferred, runDeviceTool } from "@/lib/deviceTools";
import { listen, speechQueue, useVoiceEngine, type Listening, type SpeechQueue } from "@/lib/voiceMode";
import { Crystal, Wordmark } from "@/components/common/Brand";
import { EmmaAvatar } from "@/components/common/EmmaAvatar";
import { captureScreen, type Screen } from "@/lib/screen";
import { Markdown } from "@/components/chat/Markdown";
import { ToolTrail } from "@/components/chat/ToolTrail";
import { setEmmaPhoto } from "@/lib/emmaPhoto";
import type { ToolUse } from "@/lib/types";

// The assistant panel over any app (Android: assistant gesture / "Falar com Lumna", see AssistPanel.kt).
// It listens right away and answers in a short chat (a new session per opening, see newSession), spoken
// while it streams in. An app/link it opens comes up after she finished speaking; after an action that
// worked the panel closes; otherwise it listens once more for a follow-up (silence closes it).
type Phase = "listening" | "thinking" | "speaking" | "idle";
type Answer = { id: string; content: string; tools: ToolUse[]; error?: string; streaming: boolean };

const close = () => runNativeAction("assist-close");
// Actions run by the backend that count as "done" for closing the panel (like the phone's own).
const SERVER_ACTIONS = new Set(["create_reminder", "cancel_reminder", "light_power", "light_set", "light_schedule", "light_cancel"]);
// Shared with the app's own page (same storage): the session to open there (useOpenFromAssistant).
const OPEN_KEY = "lumna.open-session";

// Each opening of the panel is a new session, created only when something is actually said. A single
// exchange goes to the command log (/comandos); replying in the panel makes it a conversation in the
// sidebar (backend commands.py).
const newSession = async () => (await api.post<{ id: string }>("/sessions", { mode: "chat", assist_log: true })).data.id;

export default function AssistantPage() {
  const { user } = useAuth();
  useEffect(() => {
    document.documentElement.classList.add("assist-page");
    return () => document.documentElement.classList.remove("assist-page");
  }, []);
  if (user === null) return null;
  if (!user) {
    return (
      <Sheet>
        <p className="text-sm text-fg-soft py-2" data-testid="assist-login">Entre no LUMNA primeiro para usar o assistente.</p>
        <button onClick={() => runNativeAction("assist-open-app")} className="w-full h-11 rounded-lg bg-brand-500 text-white text-sm font-medium">Abrir o LUMNA</button>
      </Sheet>
    );
  }
  return <Assistant />;
}

// PC app: a floating card in a corner/edge of the screen (desktop/main.js places the window; ?pos= tells
// which side is open). The window follows the card's height, and Esc closes it.
const DESK_TOP = !!DESKTOP && (new URLSearchParams(window.location.search).get("pos") || "").startsWith("top");

const DesktopSheet = ({ children }: { children: React.ReactNode }) => {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const ro = new ResizeObserver(() => DESKTOP?.overlay("resize", Math.ceil(el.getBoundingClientRect().height) + 16));
    ro.observe(el);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => {
      ro.disconnect();
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  return (
    <div className={`fixed inset-0 flex flex-col p-2 ${DESK_TOP ? "justify-start" : "justify-end"}`} data-testid="assist-page" data-desktop="true">
      <div ref={card} className="rounded-3xl border border-brand-500/30 bg-tone-panel/95 backdrop-blur-xl shadow-[0_8px_40px_-8px_rgba(99,102,241,0.45)] px-4 pt-3 pb-3.5">
        {children}
      </div>
    </div>
  );
};

const Sheet = ({ children }: { children: React.ReactNode }) => DESKTOP ? <DesktopSheet>{children}</DesktopSheet> : (
  <div className="fixed inset-0 flex flex-col justify-end" data-testid="assist-page">
    <div className="flex-1" onClick={close} data-testid="assist-backdrop" />
    <div className="rounded-t-3xl border-t border-x border-brand-500/30 bg-tone-panel/95 backdrop-blur-xl shadow-[0_-12px_50px_-10px_rgba(99,102,241,0.35)] px-4 pt-3 pb-[max(env(safe-area-inset-bottom),14px)]">
      {children}
    </div>
  </div>
);

const Assistant = () => {
  const [fishKey, setFishKey] = useState(false);
  const [serverStt, setServerStt] = useState(false);
  const engine = useVoiceEngine(serverStt);
  const fishRef = useRef(false);
  fishRef.current = fishKey;
  const [phase, setPhase] = useState<Phase>("idle");
  const [heard, setHeard] = useState("");
  const [level, setLevel] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [offered, setOffered] = useState<string[] | null>(null);
  const offeredRef = useRef<string[] | null>(null);
  offeredRef.current = offered;
  const sid = useRef<string | null>(null);
  const current = useRef<Listening | null>(null);
  const speech = useRef<SpeechQueue | null>(null);
  const running = useRef(false);
  const typingRef = useRef(false);
  // 👁: the screen under the panel goes along with every message of this opening (off by default).
  const [screen, setScreen] = useState<Screen | null>(null);
  const [screenBusy, setScreenBusy] = useState(false);
  const [screenHint, setScreenHint] = useState("");
  const screenRef = useRef<Screen | null>(null);
  screenRef.current = screen;
  const autoTyping = useRef(false); // typing because no recognizer was known yet (not the user's choice)
  typingRef.current = typing;

  useEffect(() => {
    api.get("/settings").then(({ data }) => (setEmmaPhoto(data.emma_photo || ""), setFishKey(!!data.voice?.server_tts), setServerStt(!!data.voice?.server_stt))).catch(() => {});
  }, []);

  /** The panel opened again: what was on screen belongs to the last conversation. */
  const fresh = useCallback(() => {
    sid.current = null;
    setAnswer(null);
    setHeard("");
    setDraft("");
    setError("");
    setOffered((offeredRef.current = null));
    setScreen(null);
    setScreenHint("");
  }, []);

  /**
   * Sends one message and follows the answer: tools included, and spoken while it streams in (the
   * queue starts on the first sentence). Resolves when the text is complete; null if it failed.
   */
  const ask = useCallback(async (text: string, voice: SpeechQueue) => {
    const id = sid.current ?? (sid.current = await newSession());
    let result: { content: string; tools: ToolUse[] } | null = null;
    let content = ""; // what is on screen, mirrored to feed the voice
    let fed = 0;
    const feed = () => {
      // A rewrite (a tool call cut out of the text) may change what was already spoken: skip it.
      if (content.length > fed) voice.push(content.slice(fed));
      fed = content.length;
    };
    setAnswer({ id: "", content: "", tools: [], streaming: true });
    const patch = (fn: (a: Answer) => Answer) => setAnswer((a) => (a ? fn(a) : a));
    try {
      await streamChat(id, { content: text, mode: "chat", use_rag: false, client_tools: await readyClientTools(), client_now: localNow(), defer_launch: true, voice: true,
        ...(screenRef.current ? { screen: screenRef.current.text, screen_url: screenRef.current.url, screen_image: screenRef.current.imageId } : {}) }, (ev) => {
        if (ev.type === "meta") setOffered((offeredRef.current = ev.tools ?? []));
        else if (ev.type === "delta") {
          content += ev.content;
          feed();
          patch((a) => ({ ...a, content }));
        } else if (ev.type === "rewrite") {
          content = ev.content;
          fed = Math.min(fed, content.length);
          patch((a) => ({ ...a, content }));
        } else if (ev.type === "tool_start") patch((a) => ({ ...a, tools: [...a.tools, ev.tool] }));
        else if (ev.type === "tool_client") {
          // Actions that open another screen come with check: only confirmed now, run after the answer.
          const t = ev.tool;
          runDeviceTool(t.id, t.name, t.args, !!t.check).then((r) => api.post(`/sessions/${id}/tool-result`, { call_id: t.id, ...r }).catch(() => {}));
        } else if (ev.type === "tool_confirm" || ev.type === "tool_end") {
          if (ev.type === "tool_end" && ev.tool.status === "ok") remindersChanged(ev.tool.name);
          const t: ToolUse = ev.type === "tool_confirm" ? { ...ev.tool, status: "confirm", confirm: { label: ev.label, reason: ev.reason } } : ev.tool;
          patch((a) => ({ ...a, tools: a.tools.map((o) => (o.id === t.id ? t : o)) }));
        } else if (ev.type === "error") patch((a) => ({ ...a, error: ev.error }));
        else if (ev.type === "done") {
          content = ev.message.content;
          patch((a) => ({ ...a, id: ev.message.id, content, tools: ev.message.tools ?? a.tools, streaming: false }));
          result = { content, tools: ev.message.tools ?? [] };
        }
      });
    } catch (e) {
      patch((a) => ({ ...a, error: errMsg(e) }));
    }
    voice.finish();
    patch((a) => ({ ...a, streaming: false }));
    return result as { content: string; tools: ToolUse[] } | null;
  }, []);

  /**
   * Listen → answer (spoken as it comes) → then:
   *  - an app/link to open: it opens after she finished speaking, and the panel closes;
   *  - a phone action or a reminder that worked (flashlight, timer…): the panel closes after she spoke;
   *  - something failed: the panel stays and listens again, to fix it;
   *  - just talk: it listens once more for a follow-up (silence closes it).
   * A tap while she speaks cuts the speech and goes on.
   */
  const converse = useCallback(async (firstText?: string) => {
    if (running.current) return;
    running.current = true;
    setError("");
    try {
      let text = firstText ?? "";
      for (let turn = 0; turn < 20; turn++) {
        if (!text) {
          if (!engine || typingRef.current) break;
          setHeard("");
          setLevel(0);
          setPhase("listening");
          const l = listen(engine, { onPartial: setHeard, onLevel: setLevel });
          current.current = l;
          let r;
          try {
            r = await l.done;
          } finally {
            current.current = null;
          }
          if (r.cancelled) break;
          text = r.text.trim();
          if (!text) {
            if (!typingRef.current) close(); // nothing said: the panel goes away, like the system assistant
            break;
          }
        }
        setHeard(text);
        setPhase("thinking");
        const voice = speechQueue(fishRef.current, () => setPhase("speaking"));
        speech.current = voice;
        const res = await ask(text, voice);
        text = "";
        await voice.done;
        speech.current = null;
        if (!res) break;
        if (res.tools.some((t) => t.deferred)) {
          setPhase("thinking");
          const failed = await runDeferred(sid.current, res.tools);
          if (!failed) {
            close();
            break;
          }
          setAnswer((a) => (a ? { ...a, error: failed.summary } : a));
          continue; // listen again to fix it
        }
        const phone = new Set(clientTools());
        const acted = res.tools.filter((t) => phone.has(t.name) || SERVER_ACTIONS.has(t.name));
        if (acted.length && acted.every((t) => t.status === "ok")) {
          close();
          break;
        }
        // Typing, or the tools-off notice on screen: stay open instead of listening (and closing on silence).
        if (typingRef.current || !offeredRef.current?.includes("open_app")) break;
      }
    } catch (e) {
      setError(errMsg(e));
    } finally {
      speech.current?.stop();
      speech.current = null;
      running.current = false;
      setPhase("idle");
      setLevel(0);
    }
  }, [ask, engine]);

  // Starts listening as soon as the panel opens (and again whenever the system shows it again).
  useEffect(() => {
    if (!engine) {
      // The app says which recognizer it has a moment after the page loads; without any, type.
      const t = setTimeout(() => {
        autoTyping.current = true;
        setTyping(true);
      }, 4000);
      const off = onNativeMessage((m) => {
        if (m.type === "assist-shown" && !running.current) fresh();
      });
      return () => {
        clearTimeout(t);
        off();
      };
    }
    // The recognizer showed up after the keyboard was offered for lack of one: back to listening.
    if (autoTyping.current) {
      autoTyping.current = false;
      typingRef.current = false;
      setTyping(false);
    }
    const t = setTimeout(() => converse(), 150);
    const off = onNativeMessage((m) => {
      if (m.type !== "assist-shown" || running.current) return;
      fresh();
      converse();
    });
    return () => {
      clearTimeout(t);
      off();
    };
  }, [engine, converse, fresh]);

  useEffect(() => () => {
    current.current?.cancel();
    speech.current?.stop();
  }, []);

  /** ⤢: this exchange becomes a conversation, and the app opens on it (see useOpenFromAssistant). */
  const continueInApp = async () => {
    current.current?.cancel();
    speech.current?.stop();
    const id = sid.current;
    if (id) {
      await api.post(`/commands/${id}/promote`).catch(() => {});
      try {
        localStorage.setItem(OPEN_KEY, id);
      } catch {
        /* the app opens on its last screen */
      }
    }
    runNativeAction("assist-open-app");
  };

  const toggleScreen = async () => {
    if (screen) return setScreen(null);
    setScreenBusy(true);
    setScreenHint("");
    const got = await captureScreen();
    setScreenBusy(false);
    if (got) setScreen(got);
    else setScreenHint("Não consegui ver a tela. Ligue \"Usar texto da tela\" e \"Usar captura de tela\" nas configurações do assistente (Apps padrão → Assistente digital → LUMNA → engrenagem).");
  };
  const eye = (
    <button onClick={toggleScreen} disabled={screenBusy} aria-label={screen ? "Parar de ver a tela" : "Ver a tela"} aria-pressed={!!screen} title={screen ? "Vendo a tela (toque para parar)" : "Deixar a Lumna ver a tela"} data-testid="assist-eye"
      className={`w-11 h-11 grid place-items-center rounded-xl transition-colors ${screen ? "bg-brand-500/25 text-brand-200 ring-1 ring-brand-400/50" : "text-fg-muted hover:text-fg-strong hover:bg-surface-raised"}`}>
      {screenBusy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Eye className="w-5 h-5" />}
    </button>
  );

  const tapOrb = () => {
    if (phase === "listening") current.current?.finish();
    else if (phase === "speaking") speech.current?.stop();
    else if (phase === "idle") {
      setTyping(false);
      converse();
    }
  };
  const toKeyboard = () => {
    autoTyping.current = false;
    setTyping(true);
    current.current?.cancel();
    speech.current?.stop();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = draft.trim();
    if (!t || running.current) return;
    setDraft("");
    converse(t);
  };

  const label = error ? error : screenHint ? screenHint : screen && phase === "idle" ? "Vendo a tela. Pode perguntar." : phase === "listening" ? "Ouvindo…" : phase === "thinking" ? "Pensando…" : phase === "speaking" ? "Falando… toque para parar" : engine ? "Toque para falar" : "Digite sua mensagem";
  return (
    <Sheet>
      <div className="flex items-center gap-2 mb-2">
        <Crystal size={20} />
        <Wordmark className="text-[12px] text-fg-soft" />
        <div className="ml-auto flex items-center">
          <button onClick={continueInApp} aria-label="Abrir no app" title="Continuar no app" data-testid="assist-open-app" className="w-9 h-9 grid place-items-center rounded-lg text-fg-muted hover:text-fg-strong">
            <Maximize2 className="w-4 h-4" />
          </button>
          <button onClick={close} aria-label="Fechar" data-testid="assist-close" className="w-9 h-9 grid place-items-center rounded-lg text-fg-muted hover:text-fg-strong">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      {(heard || answer) && (
        <div className="max-h-[42vh] overflow-y-auto thin-scroll space-y-2 mb-3" data-testid="assist-exchange">
          {heard && <p className="text-[15px] text-fg-muted leading-snug" data-testid="assist-heard">{heard}</p>}
          {answer && (
            <div className="text-[15px] text-fg-strong leading-relaxed" data-testid="assist-answer">
              <ToolTrail tools={answer.tools} sessionId={sid.current} />
              {answer.content ? <Markdown>{answer.content}</Markdown> : answer.streaming && !answer.tools.length ? <Loader2 className="w-4 h-4 animate-spin text-fg-subtle" /> : null}
              {answer.error && <p className="text-sm text-danger-300 mt-1">{answer.error}</p>}
              {!!offered?.length && !answer.streaming && <p className="text-[11px] text-fg-subtle mt-1" title={offered.join(", ")} data-testid="assist-tools-count">🛠 {offered.length} ferramentas</p>}
              {offered && !offered.includes("open_app") && !answer.streaming && (
                // Without the phone tools the Lumna can only talk: say why, so it isn't mistaken for a refusal.
                <button onClick={() => runNativeAction("assist-open-app")} data-testid="assist-tools-off"
                  className="mt-2 w-full text-left text-xs rounded-lg border border-warn-500/40 bg-warn-500/10 text-warn-200 px-3 py-2 leading-snug">
                  {offered.length
                    ? "As ações do celular estão desligadas em Configurações → Sandbox → Ferramentas da Lumna. Toque para abrir o LUMNA."
                    : "Ferramentas desligadas: ative o perfil Full em Configurações → Sandbox do LUMNA (neste celular) para a Lumna abrir apps, criar alarmes e mais. Toque para abrir."}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {typing ? (
        <form onSubmit={submit} className="flex items-center gap-2" data-testid="assist-type-form">
          <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Pergunte ou peça algo…" data-testid="assist-input" enterKeyHint="send"
            className="flex-1 h-11 rounded-xl bg-surface-sunken/80 border border-line-strong px-3 text-base text-fg-strong placeholder:text-fg-subtle focus:outline-none focus:border-brand-500" />
          {IN_ANDROID_APP && eye}
          {engine && (
            <button type="button" onClick={() => { setTyping(false); converse(); }} aria-label="Falar" className="w-11 h-11 grid place-items-center rounded-xl text-fg-soft hover:bg-surface-raised">
              <Mic className="w-5 h-5" />
            </button>
          )}
          <button type="submit" disabled={!draft.trim() || phase === "thinking"} aria-label="Enviar" data-testid="assist-send" className="w-11 h-11 grid place-items-center rounded-xl bg-brand-500 text-white disabled:opacity-40">
            <SendHorizontal className="w-5 h-5" />
          </button>
        </form>
      ) : (
        <div className="flex items-center gap-3">
          <button onClick={toKeyboard} aria-label="Digitar" data-testid="assist-keyboard" className="w-11 h-11 grid place-items-center rounded-xl text-fg-muted hover:text-fg-strong hover:bg-surface-raised">
            <Keyboard className="w-5 h-5" />
          </button>
          {IN_ANDROID_APP && eye}
          <div data-testid="assist-orb" data-phase={phase} className="-my-3 shrink-0">
            <button type="button" onClick={tapOrb} aria-label={label} title={label} data-testid="voice-globe" data-phase={phase}
              className="grid place-items-center rounded-full focus:outline-none" style={{ width: 84, height: 84 }}>
              <EmmaAvatar size={62} level={level} state={error ? "error" : phase === "idle" ? "ready" : phase} />
            </button>
          </div>
          <div className={`flex-1 text-[12px] leading-snug ${error ? "text-danger-300" : "text-fg-muted"}`} data-testid="assist-status">{label}</div>
        </div>
      )}
    </Sheet>
  );
};
