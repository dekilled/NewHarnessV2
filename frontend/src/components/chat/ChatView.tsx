import { useNavigate } from "react-router-dom";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { remindersChanged } from "@/lib/reminders";
import { readyClientTools, localNow, runDeferred, runDeviceTool } from "@/lib/deviceTools";
import { Brain } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg, followLive, streamChat, type StreamEvent } from "@/lib/api";
import { MODES } from "@/lib/modes";
import { editingFiles } from "@/lib/editing";
import { useLook } from "@/lib/modeLook";
import { speakable } from "@/lib/speakable";
import { speak, stopSpeaking } from "@/lib/voice";
import { speechQueue, voicePref, type SpeechQueue } from "@/lib/voiceMode";
import { MessageItem, type PlanHandlers } from "./MessageItem";
import { modeIcon } from "@/lib/modeIcons";
import { useVoiceEngine } from "@/lib/voiceMode";
import { AgentsCard } from "./AgentsCard";
import { OPEN, useAgents } from "@/lib/agents";
import { Composer, IMAGE_CMD } from "./Composer";

// "desfaz isso", "reverte", "volta como estava": the one thing the gate (backend intent.py) still reads.
const UNDO_RE = /\b(desfa[zç]\w*|reverte\w*|volta (como|do jeito que) (era|estava))\b/i;
import { ModeBanner } from "./ModeBanner";
import { ExtractMemoryDialog } from "./ExtractMemoryDialog";
import { FluidAsk } from "./FluidAsk";
import { FluidApproval } from "./FluidApproval";
import { AskAction } from "./AskCard";
import { calling } from "./FluidFlow";
import { running } from "./ToolTrail";
import { EmmaAvatar, useAnswerState } from "@/components/common/EmmaAvatar";
import { setEmmaNow } from "@/lib/emmaNow";
import { conversationMoved } from "@/lib/moved";
import { onSeedChat, takeSeed } from "@/lib/seed";
import { fluidOn, useFluid, usePen, type Intent, type IntentOption } from "@/lib/fluid";
import type { Action, AskAnswer, Message, Mode } from "@/lib/types";

const NOTHING: Message = { id: "", role: "assistant", content: "", mode: "chat" };
/** What the pill says while she answers: the tool running, the file being written, or what is left to say. */
const doing = (m: Message): string => {
  const t = [...(m.tools ?? [])].reverse();
  if (t.some((x) => x.status === "confirm")) return "Esperando você responder";
  const now = t.find((x) => x.status === "running");
  if (now) return running(now).replace(/…$/, "");
  const between = m.paused_at === m.content.length;
  if (m.calling && between) return calling(m.calling).replace(/^p/, "P");
  return m.content.length > (m.paused_at || 0) ? "Escrevendo" : t.length ? "Pensando no próximo passo" : "Pensando";
};

/** …and beside it, as it happens: the last line of the command, or how many files are ready. */
const detail = (m: Message): { line?: string; files?: string } => {
  const tools = m.tools ?? [];
  const now = [...tools].reverse().find((x) => x.status === "running");
  const n = new Set(tools.filter((t) => (t.name === "write_file" || t.name === "edit_file") && t.status === "ok").map((t) => t.args.caminho ?? t.args.path)).size;
  return { line: now?.line, files: !n ? undefined : (now ?? m.calling)?.name === "write_file" ? `${n + 1}º arquivo` : n === 1 ? "1 arquivo pronto" : `${n} arquivos prontos` };
};

/** slim: the phone's drawing (MobileShell has her photo and name on top). empty: what a new conversation shows there. */
export const ChatView = ({ compact = false, slim = false, empty }: { compact?: boolean; slim?: boolean; empty?: ReactNode }) => {
  const { activeSessionId, setActiveSessionId, activeProject, setActiveProjectId, projects, mode, modeId, setMode, recipes, projectMode, actionDefs, wsAction, setWsAction, queuedPrompt, setQueuedPrompt, refreshSessions, refreshProjects, setLastRun, bumpActions, activeFile, sessions, actionsVersion, settings, focusMessageId, setFocusMessageId } = useApp();
  const [messages, setMessages] = useState<Message[]>([]);
  const [actions, setActions] = useState<Record<string, Action>>({});
  const [busy, setBusy] = useState(false);
  const [useRag, setUseRag] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const skipLoad = useRef(false);
  // The wave button opens the full-screen voice conversation (pages/ConversationPage) on this session.
  const voiceEngine = useVoiceEngine(!!settings?.voice.server_stt, settings?.voice.stt_engine === "local");
  const navigate = useNavigate();
  const endRef = useRef<HTMLDivElement>(null);
  const leave = useRef<(() => void) | null>(null);  // stops following the answer on screen, without stopping it
  const followRef = useRef<(sid: string) => void>(() => {});
  const session = sessions.find((s) => s.id === activeSessionId);

  const loadActions = useCallback(async (msgs: Message[]) => {
    const ids = msgs.flatMap((m) => m.action_ids || []);
    if (!ids.length) return;
    const { data } = await api.get<Action[]>("/actions", { params: { ids: ids.join(",") } });
    setActions((prev) => ({ ...prev, ...Object.fromEntries(data.map((a) => [a.id, a])) }));
  }, []);

  useEffect(() => {
    if (skipLoad.current) {
      skipLoad.current = false;
      return;
    }
    // Another conversation: the page stops following this answer, and the answer goes on by itself (backend Job).
    leave.current?.();
    if (!activeSessionId) {
      setMessages([]);
      return;
    }
    let here = true;
    api.get<Message[]>(`/sessions/${activeSessionId}/messages`).then(({ data }) => {
      if (!here) return;
      setMessages(data);
      loadActions(data);
      if (data.length && data[data.length - 1].role === "user") followRef.current(activeSessionId);
    });
    return () => { here = false; };
  }, [activeSessionId, loadActions]);

  useEffect(() => {
    if (messages.length) loadActions(messages);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionsVersion]);

  // The agents of this conversation; when one ends, its report is a new message here.
  const [agents, reloadAgents] = useAgents(activeProject ? activeSessionId : null, busy);
  const reports = agents.map((a) => a.message_id).filter(Boolean).join();
  useEffect(() => {
    if (busy || !activeSessionId || !reports || reports.split(",").every((id) => messages.some((m) => m.id === id))) return;
    let here = true;
    api.get<Message[]>(`/sessions/${activeSessionId}/messages`).then(({ data }) => {
      if (!here || abortRef.current) return;
      setMessages(data);
      loadActions(data);
      bumpActions();
    }).catch(() => {});
    return () => { here = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reports, busy, activeSessionId]);
  // The card grew over the end of the talk: what was being read stays in sight.
  const cardSize = `${agents.filter((a) => OPEN.has(a.status)).length}${agents.some((a) => a.ask)}`;
  useEffect(() => { if (!focusMessageId) endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [cardSize]);  // eslint-disable-line react-hooks/exhaustive-deps

  // Search result: center the message and make it glow; otherwise follow the newest message.
  const focusLoaded = !!focusMessageId && messages.some((m) => m.id === focusMessageId);
  useEffect(() => {
    if (focusLoaded || !messages.length) return;  // (an empty conversation opens at its top)
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);
  useEffect(() => {
    if (!focusLoaded || !focusMessageId) return;
    const el = document.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(focusMessageId)}"]`);
    setFocusMessageId(null);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.classList.remove("search-flash");
    void el.offsetWidth; // restart the animation when the same message is picked again
    el.classList.add("search-flash");
    const t = setTimeout(() => el.classList.remove("search-flash"), 2600);
    return () => clearTimeout(t);
  }, [focusLoaded, focusMessageId, setFocusMessageId]);

  // Placeholder ids are unique per send: a failed turn stays on screen with its own ids, so the
  // next turn's updates don't also land on it (which used to repeat the answer).
  const tmpSeq = useRef(0);
  // "Parar": aborts the request in flight; the server then stops the model and keeps the partial answer.
  const abortRef = useRef<AbortController | null>(null);
  const following = useRef<string | null>(null);  // the conversation whose answer goes on without the page
  const stopping = useRef<Promise<unknown> | null>(null);
  const stop = () => {
    // The answer lives on the server: it has to hear the stop (the command running there goes down too).
    if (following.current) stopping.current = api.post(`/sessions/${following.current}/stop`).catch(() => {});
    abortRef.current?.abort();
  };
  const patch = (id: string, fn: (m: Message) => Message) => setMessages((prev) => prev.map((m) => (m.id === id ? fn(m) : m)));

  // Automatic reading: the answer is read while it streams in (each sentence as soon as it is complete),
  // so she starts speaking at the first sentence instead of after the whole answer.
  const reader = useRef<SpeechQueue | null>(null);
  const readingSession = useRef<string | null>(null);
  const stopReading = () => {
    reader.current?.stop();
    reader.current = null;
  };
  // Reading stops when leaving the session being read (not when a new conversation gets its id on the
  // first message: that is the same conversation) and when the chat closes.
  useEffect(() => {
    if (readingSession.current && readingSession.current !== activeSessionId) {
      stopReading();
      readingSession.current = null;
    }
    stopSpeaking();
  }, [activeSessionId]);
  useEffect(() => () => {
    stopSpeaking();
    stopReading();
    leave.current?.();
  }, []);

  const look = useLook();
  // The file open in the Workspace goes along with a build (a chip in the composer; ✕ leaves it out).
  // In the Workspace's own chat (PC) it always goes.
  const engineNow = mode === "workspace" ? "workspace" : recipes.find((r) => r.key === modeId)?.engine ?? mode;
  const [dropped, setDropped] = useState<string | null>(null);
  const chipFile = activeFile && activeProject && (compact || engineNow === "build") && dropped !== activeFile ? activeFile : null;
  const [seed, setSeed] = useState<{ text: string; n: number } | undefined>();

  /** Follows an answer as it is made (sent now, or already going when the page arrived) in the placeholder `aId`. */
  const consume = async (sid: string, uId: string, aId: string, ctrl: AbortController, open: (onEvent: (ev: StreamEvent) => void) => Promise<boolean>) => {
    const patchTmp = (fn: (m: Message) => Message) => patch(aId, fn);
    const stopped = (e: any) => ctrl.signal.aborted || e?.name === "AbortError" || e?.name === "CanceledError";
    // The text that streams in is drawn once per frame, not once per token (a fast model sends dozens a second).
    let pending = "";
    let frame = 0;
    const flush = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (!pending) return;
      const piece = pending;
      pending = "";
      patchTmp((x) => ({ ...x, content: x.content + piece }));
    };
    stopReading();
    const hasVoice = !!settings?.voice.auto_read && (!!settings.voice.server_tts || voicePref().engine === "device");
    const voice = hasVoice ? speechQueue(!!settings?.voice.server_tts) : null;
    reader.current = voice;
    readingSession.current = sid ?? null;
    let began = false, ended = false, gone = false;
    const left = () => gone;  // he went to another conversation: this one goes on by itself
    following.current = sid;
    leave.current = () => {
      gone = true;
      leave.current = null;
      following.current = null;
      if (abortRef.current === ctrl) abortRef.current = null;
      ctrl.abort();
      setBusy(false);
    };
    let spoken = 0; // how much of the answer was handed to the voice
    const say = speakable();  // the voice skips the special blocks (files, commands, questions)
    try {
      const onEvent = (ev: StreamEvent) => {
        if (ev.type !== "delta" && ev.type !== "rewrite") flush();  // anything else lands after the text so far
        if (ev.type === "meta") {
          began = true;
          patchTmp((x) => ({ ...x, content: "", tools: [], calling: undefined, error: undefined }));  // (again from the start, when the page comes back)
          setLastRun({ citations: ev.citations, model: ev.model, provider: ev.provider, task: ev.task, mode: ev.mode, memories_used: ev.memories_used, summary: ev.summary });
          setMessages((prev) => prev.map((x) => (x.id === uId ? ev.user_message : x.id === aId ? { ...x, model: ev.model, task: ev.task, tools_offered: ev.tools } : x)));
        } else if (ev.type === "tool_progress") {
          patchTmp((x) => ({ ...x, tools: (x.tools || []).map((o) => (o.id === ev.id ? { ...o, status: "running", line: ev.line || o.line } : o)) }));
        } else if (ev.type === "calling") {
          patchTmp((x) => ({ ...x, calling: { name: ev.name, path: ev.path }, paused_at: x.content.length }));
        } else if (ev.type === "delta") {
          pending += ev.content;
          if (!frame) frame = requestAnimationFrame(flush);
          const words = say(ev.content);
          if (words) voice?.push(words);
          spoken += ev.content.length;
        }
        else if (ev.type === "rewrite") {
          pending = "";  // the rewrite already has everything that arrived
          if (frame) cancelAnimationFrame(frame);
          frame = 0;
          patchTmp((x) => ({ ...x, content: ev.content }));
        }  // (a cut tool call: not re-read)
        else if (ev.type === "tool_start") patchTmp((x) => ({ ...x, tools: [...(x.tools || []), ev.tool], calling: undefined, paused_at: x.content.length }));
        else if (ev.type === "tool_client") {
          // Actions that open another screen come with check: only confirmed now, run after the answer.
          const t = ev.tool;
          runDeviceTool(t.id, t.name, t.args, !!t.check).then((r) =>
            api.post(`/sessions/${sid}/tool-result`, { call_id: t.id, ...r }).catch(() => {}));
        }
        else if (ev.type === "moved") {
          // She made a project out of this conversation: it goes to live there, and the screen goes along.
          patchTmp((x) => ({ ...x, moved: { project_id: ev.project_id, name: ev.name, after: ev.after } }));
          refreshProjects().then(() => {
            if (left()) return;
            setActiveProjectId(ev.project_id);
            setActiveSessionId(sid);
            conversationMoved();
          });
        }
        else if (ev.type === "tool_confirm" || ev.type === "tool_end") {
          if (ev.type === "tool_end" && ev.tool.status === "ok") {
            remindersChanged(ev.tool.name);
            if (ev.tool.name === "create_project") refreshProjects();
          }
          const t = ev.type === "tool_confirm" ? { ...ev.tool, status: "confirm", confirm: { label: ev.label, reason: ev.reason, always: ev.always, danger: ev.danger, shown: ev.shown } } : ev.tool;
          patchTmp((x) => ({ ...x, tools: (x.tools || []).map((o) => (o.id === t.id ? t : o)), paused_at: x.content.length }));
        }
        else if (ev.type === "error") {
          ended = true;
          patchTmp((x) => ({ ...x, error: ev.error }));
          toast.error("Falha no provider — veja detalhes na mensagem");
        } else if (ev.type === "done") {
          ended = true;
          setActions((prev) => ({ ...prev, ...Object.fromEntries(ev.actions.map((a: Action) => [a.id, a])) }));
          setMessages((prev) => prev.map((x) => (x.id === aId ? { ...ev.message, ended_now: true } : x)));
          if (ev.message.handoff) setHandoff(ev.message.handoff);  // the Chat passed the turn to the Planner
          // Fluid "pode construir" with no plan yet: the plan just came, build it (they already asked to).
          if (autoBuild.current) {
            autoBuild.current = false;
            if (ev.message.plan_doc) setAutoPlan(ev.message);
          }
          // The plan is built (every file written, nothing waiting for approval): back to the Chat.
          const b = ev.message.build;
          if (b && !b.missing.length && !ev.actions.some((a: Action) => a.status === "pending")) setBuilt(true);
          // An app/link to open: now that the text is complete (in voice mode, after it was spoken).
          runDeferred(sid, ev.message.tools ?? []).then((r) => r && toast.error(r.summary));
          // Whatever did not stream (a command answered at once, a rewrite) is read now; then the queue closes.
          if (voice && !spoken && ev.message.content.trim()) voice.push(speakable()(ev.message.content));
          voice?.finish();
          if (ev.actions.length) {
            bumpActions();
            const waiting = ev.actions.filter((a: Action) => a.status === "pending").length;
            if (waiting && !fluidOn()) toast.message(`${waiting} ação(ões) aguardando aprovação`);  // fluid: the approval floats already
          }
        }
      };
      // The screen went off or the network dropped: the answer went on, and the page catches up from its start.
      for (let tries = 0, source = open; ;) {
        try {
          const there = await source(onEvent);
          if (ended) break;
          if (!there) {  // it finished while the page was away
            const { data } = await api.get<Message[]>(`/sessions/${sid}/messages`);
            setMessages(data);
            loadActions(data);
            bumpActions();
            break;
          }
          throw new Error("A conexão caiu antes do fim da resposta.");
        } catch (e) {
          if (left() || stopped(e) || ended || !began || ++tries > 8) throw e;
          voice?.stop();
          await new Promise((r) => setTimeout(r, Math.min(500 * 2 ** tries, 8000)));
          if (ctrl.signal.aborted) throw e;
          source = (f) => followLive(sid, f, ctrl.signal);
        }
      }
    } catch (e) {
      if (left()) return;
      flush();  // what arrived before "Parar" or the failure stays
      if (stopped(e)) {
        patchTmp((x) => ({ ...x, interrupted: true }));
        voice?.stop();  // "Parar" also silences her
      } else patchTmp((x) => ({ ...x, error: errMsg(e) }));
    } finally {
      if (left()) voice?.stop();
      else {
        flush();
        leave.current = null;
        following.current = null;
        voice?.finish();  // (a no-op if already closed or stopped)
        if (abortRef.current === ctrl) abortRef.current = null;
        setMessages((prev) => prev.map((x) => (x.id === aId ? { ...x, streaming: false } : x)));
        setBusy(false);
        refreshSessions();
      }
    }
  };
  // Opening a conversation she is still working on (the screen was off, the app was reloaded, he was elsewhere).
  followRef.current = async (sid) => {
    if (abortRef.current) return;
    const n = ++tmpSeq.current;
    const aId = `tmp-a-${n}`;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let first = true;
    await consume(sid, `tmp-u-${n}`, aId, ctrl, (onEvent) => followLive(sid, (ev) => {
      if (first) {
        first = false;
        setBusy(true);
        setMessages((prev) => [...prev.filter((x) => x.id !== aId), { id: aId, role: "assistant", content: "", mode: ev.mode ?? "chat", mode_id: ev.mode_id, streaming: true }]);
      }
      onEvent(ev);
    }, ctrl.signal));
  };

  const send = useCallback(async (content: string, opts: { mode?: Mode; mode_id?: string | null; skill_id?: string; attachments?: string[]; replace_from?: string; approved_plan?: string; marker?: Message["marker"]; offer_of?: string } = {}) => {
    const m = opts.mode || mode;
    // The action (modes.py): the one asked for, the chosen one, or the one the resent turn had.
    // The Workspace's chat uses its own action (wsAction): the whole mode in a smaller window.
    const mid = opts.mode_id !== undefined ? opts.mode_id : m === "workspace" ? wsAction : !opts.mode || opts.mode === mode ? modeId : opts.mode;
    let sid = activeSessionId;
    try {
      await stopping.current;
      stopping.current = null;
      if (!sid) {
        const { data } = await api.post("/sessions", { project_id: activeProject?.id ?? null, mode: m });
        sid = data.id;
        skipLoad.current = true;
        setActiveSessionId(sid);
      }
    } catch (e) {
      return toast.error(errMsg(e));
    }
    if (busyRef.current && leave.current) {  // with agents he talks over her: the server stops that answer, and she takes both messages
      leave.current();
      setMessages((prev) => prev.map((x) => (x.streaming ? { ...x, streaming: false, interrupted: true } : x)));
    }
    const n = ++tmpSeq.current;
    const uId = `tmp-u-${n}`, aId = `tmp-a-${n}`;
    const patchTmp = (fn: (m: Message) => Message) => patch(aId, fn);
    // Edit / retry / regenerate: the old turn leaves the screen; the server drops it too, unless it
    // never got stored (a placeholder id: the request failed before reaching the history).
    const replace_from = opts.replace_from && !opts.replace_from.startsWith("tmp-") ? opts.replace_from : undefined;
    if (opts.replace_from) setMessages((prev) => {
      const i = prev.findIndex((x) => x.id === opts.replace_from);
      return i >= 0 ? prev.slice(0, i) : prev;
    });
    setMessages((prev) => [...prev, { id: uId, role: "user", content, mode: m, mode_id: mid, skill_id: opts.skill_id, attachments: opts.attachments, marker: opts.marker }, { id: aId, role: "assistant", content: "", mode: m, mode_id: mid, streaming: true }]);
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const stopped = (e: any) => ctrl.signal.aborted || e?.name === "AbortError" || e?.name === "CanceledError";
    if (IMAGE_CMD.test(content) && !opts.attachments?.length) {
      try {
        const { data } = await api.post(`/sessions/${sid}/image`, { prompt: content.replace(IMAGE_CMD, ""), mode: m, replace_from }, { signal: ctrl.signal });
        setMessages((prev) => prev.map((x) => (x.id === uId ? data.user_message : x.id === aId ? data.message : x)));
      } catch (e) {
        if (stopped(e)) patchTmp((x) => ({ ...x, interrupted: true }));
        else patchTmp((x) => ({ ...x, error: errMsg(e) }));
      } finally {
        setMessages((prev) => prev.map((x) => (x.id === aId ? { ...x, streaming: false } : x)));
        setBusy(false);
        refreshSessions();
      }
      return;
    }
    await consume(sid!, uId, aId, ctrl, async (onEvent) => streamChat(sid!, { content, attachments: opts.attachments || [], replace_from, mode: m, mode_id: mid ?? undefined, use_rag: useRag, skill_id: opts.skill_id, active_file: chipFile ?? undefined, approved_plan: opts.approved_plan, marker: opts.marker ?? undefined, offer_of: opts.offer_of, fluid: fluidOn(), keep: true, ...editingFiles(activeProject?.id),
      client_tools: await readyClientTools(), client_now: localNow(), defer_launch: true }, onEvent, ctrl.signal));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, modeId, wsAction, activeSessionId, activeProject, useRag, chipFile, settings]);

  useEffect(() => {
    if (!queuedPrompt || busy) return;
    const q = queuedPrompt;
    setQueuedPrompt(null);
    send(q.content, { mode: q.mode, skill_id: q.skill_id });
  }, [queuedPrompt, busy, send, setQueuedPrompt]);

  // A card of questions answered: marked on her message, and the answers go as the next message.
  const answer = async (msg: Message, answers: AskAnswer[]) => {
    if (busy) return toast.message("Espere a resposta terminar para enviar");
    setMessages((prev) => prev.map((x) => (x.id === msg.id ? { ...x, answers } : x)));
    api.post(`/messages/${msg.id}/answers`, { answers }).catch(() => {});
    const text = answers.map((a, n) => `${answers.length > 1 ? `${n + 1}. ` : ""}${a.question}\n→ ${[...a.choices, a.other].filter(Boolean).join("; ")}`).join("\n\n");
    send(`Minhas respostas:\n\n${text}`, { mode: msg.mode, mode_id: msg.mode_id ?? undefined });
  };

  // The plan flow: "Aprovar e construir" approves the Planner's card and sends the build turn
  // (its files are written without asking); "Pedir ajuste" goes back to the Planner with the
  // composer ready; "Continuar construção" asks for what is still missing.
  const sendRef = useRef(send);
  sendRef.current = send;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const goTo = useCallback((m: Mode, key: string | null | undefined) => {
    if (!key) return;
    if (compact) setWsAction(key);
    else setMode(m, key);
  }, [compact, setMode, setWsAction]);
  const canBuild = !!activeProject && recipes.some((r) => r.engine === "build");
  // She passed the turn from the Chat to the Planner: once this answer is done, switch and ask for the plan.
  const [handoff, setHandoff] = useState<string | null>(null);
  const [built, setBuilt] = useState(false);
  useEffect(() => {
    if (!built || busy) return;
    setBuilt(false);
    if (projectMode?.auto_switch === false) return;  // the mode's "Trocar de ação sozinha" is off
    goTo("chat", recipes.find((r) => r.engine === "chat")?.key);
  }, [built, busy, goTo, projectMode, recipes]);
  useEffect(() => {
    if (!handoff || busy) return;
    setHandoff(null);
    goTo("plan", handoff);
    sendRef.current("Manda o plano do que conversamos.", { mode: compact ? "workspace" : "plan", mode_id: handoff, marker: "plan" });
  }, [handoff, busy, goTo, compact]);
  const plan = useMemo<PlanHandlers>(() => ({
    canBuild,
    onBuild: async (msg) => {
      if (busyRef.current) return void toast.message("Espere a resposta terminar");
      try {
        const { data } = await api.post(`/plans/${msg.id}/accept`);
        patch(msg.id, (x) => ({ ...x, plan_doc_status: "approved" }));
        goTo("build", data.build_action);
        sendRef.current("Plano aprovado. Pode construir.", { mode: compact ? "workspace" : "build", mode_id: data.build_action, approved_plan: msg.id, marker: "build" });
      } catch (e) {
        toast.error(errMsg(e));
      }
    },
    onReject: async (msg) => {
      try {
        const { data } = await api.post(`/plans/${msg.id}/decline`);
        patch(msg.id, (x) => ({ ...x, plan_doc_status: "rejected" }));
        goTo("chat", data.chat_action);
        setSeed({ text: "Rejeitei o plano porque ", n: Date.now() });
      } catch (e) {
        toast.error(errMsg(e));
      }
    },
    onRecount: (id, build) => {
      patch(id, (x) => ({ ...x, build }));
      if (!build.missing.length && !build.outside.length) setBuilt(true);  // the last file approved by hand
    },
    onContinue: (msg) => {
      if (busyRef.current || !msg.build) return void toast.message("Espere a resposta terminar");
      sendRef.current(`Continue a construção do plano. Faltam: ${msg.build.missing.join(", ")}.`, { mode: compact ? "workspace" : "build", mode_id: msg.mode_id ?? undefined, approved_plan: msg.build.plan_id, marker: "continue" });
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [canBuild, compact, goTo]);

  // ---------- fluid conversation (lib/fluid.ts, backend/intent.py) ----------
  // One chat, in a project or outside any (backend/desk.py): she reads and changes the files in the same answer.
  const fluidPref = useFluid();
  const fluid = fluidPref;
  const penPref = usePen();
  const [penArmed, setPenArmed] = useState(false);  // the next message builds, whatever its words
  const autoBuild = useRef(false);
  const buildTurn = useRef(false);  // a fluid build was sent: once it's done and nothing waits, back to talking
  const [autoPlan, setAutoPlan] = useState<Message | null>(null);
  const [ask, setAsk] = useState<{ text: string; attachments: string[]; it: Intent } | null>(null);
  useEffect(() => {
    if (!autoPlan || busy) return;
    setAutoPlan(null);
    plan.onBuild(autoPlan);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPlan, busy]);
  const keyOf = (engine: Mode) => recipes.find((r) => r.engine === engine)?.key ?? null;
  const dispatch = async (text: string, attachments: string[], it: Intent) => {
    setAsk(null);
    if (it.intent === "plan" || it.intent === "plan_build") {
      autoBuild.current = it.intent === "plan_build";
      goTo("plan", it.action);
      return send(text, { attachments, mode: "plan", mode_id: it.action });
    }
    if (it.intent === "build" || it.intent === "continue") {
      let action = it.action;
      if (it.intent === "build" && it.plan_id) {
        try {
          const { data } = await api.post(`/plans/${it.plan_id}/accept`);
          patch(it.plan_id, (x) => ({ ...x, plan_doc_status: "approved" }));
          action = data.build_action;
        } catch (e) {
          return void toast.error(errMsg(e));
        }
      }
      goTo("build", action);
      buildTurn.current = true;
      return send(text, { attachments, mode: compact ? "workspace" : "build", mode_id: action, approved_plan: it.plan_id ?? undefined, offer_of: it.offer_of });
    }
    if (it.intent === "undo" && it.build_id) {
      try {
        const { data } = await api.post(`/plans/${it.build_id}/undo`);
        (data.actions as Action[]).forEach(onAction);
        bumpActions();
        const n = ++tmpSeq.current;
        const kept: string[] = data.kept || [];
        const chat = keyOf("chat");
        setMessages((prev) => [...prev, { id: `tmp-u-${n}`, role: "user", content: text, mode: "chat", mode_id: chat },
          { id: `tmp-a-${n}`, role: "assistant", mode: "chat", mode_id: chat, content: kept.length ? `Desfeito, amor, menos ${kept.join(", ")}, que mudou depois.` : "Desfeito, amor: os arquivos voltaram a como estavam." }]);
      } catch (e) {
        toast.error(errMsg(e));
      }
      return;
    }
    const chat = it.action ?? keyOf("chat");
    if (chat) goTo("chat", chat);
    return send(text, { attachments, mode: "chat", mode_id: chat });
  };
  // One conversation (backend file_tools.py): in a project she talks and does the work with file tools
  // in the same answer; no chat/plan/build to pick. Only "desfaz isso" is still read by the gate.
  const fluidSend = async (text: string, attachments: string[]) => {
    setAsk(null);
    if (!fluid || IMAGE_CMD.test(text)) return send(text, { attachments });
    const pen = penArmed && penPref;
    setPenArmed(false);
    if (!pen && UNDO_RE.test(text)) {
      try {
        const { data: it } = await api.post<Intent>("/intent", { content: text, session_id: activeSessionId, project_id: activeProject?.id });
        if (it.intent === "undo") return dispatch(text, attachments, it);
      } catch {
        /* talking is always safe */
      }
    }
    const chat = keyOf("chat");
    if (chat) goTo("chat", chat);
    return send(text, { attachments, mode: "chat", mode_id: chat, marker: pen ? "pen" : undefined });
  };
  // "Continuar no projeto": from the Chat she worked on a project that already existed.
  const goLive = useCallback(async (pid: string) => {
    try {
      await api.patch(`/sessions/${activeSessionId}`, { project_id: pid });
      const sid = activeSessionId;
      setActiveProjectId(pid);
      setActiveSessionId(sid);
      conversationMoved();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }, [activeSessionId, setActiveProjectId, setActiveSessionId]);
  const inChat = !activeProject;
  const planView = useMemo<PlanHandlers>(() => ({ ...plan, fluid, quiet: fluidPref || slim, slim, fluidOff: !fluidPref, nameOf: (pid) => projects.find((p) => p.id === pid)?.name, onGoLive: slim && inChat ? goLive : undefined }), [plan, fluid, fluidPref, slim, projects, goLive, inChat]);
  // "Levar pro chat" (a reminder in the sidebar): the text goes into the message box.
  useEffect(() => {
    const waiting = takeSeed();
    if (waiting) setSeed({ text: waiting, n: Date.now() });
    return onSeedChat((text) => {
      takeSeed();
      setSeed({ text, n: Date.now() });
    });
  }, []);
  // A fluid build is over once nothing waits for the user any more: back to talking.
  useEffect(() => {
    if (!fluid || busy || !buildTurn.current || waitingCount.current) return;
    buildTurn.current = false;
    goTo("chat", keyOf("chat"));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fluid, busy, actions]);
  // What waits for the user in this conversation, oldest first: one floating approval at a time.
  const waiting = useMemo(() => {
    if (!fluid) return [];
    const ids = new Set(messages.flatMap((m) => m.action_ids || []));
    return Object.values(actions).filter((a) => a.status === "pending" && ids.has(a.id)).sort((x, y) => x.created_at.localeCompare(y.created_at));
  }, [fluid, messages, actions]);
  const waitingCount = useRef(0);
  waitingCount.current = waiting.length;
  const answerAsk = (o: IntentOption) => {
    if (!ask) return;
    const { text, attachments, it } = ask;
    if (o.key === "build") dispatch(text, attachments, { intent: "build", action: keyOf("build"), plan_id: it.plan_id });
    else dispatch(text, attachments, { intent: "chat", action: keyOf("chat") });
  };

  // Stable callbacks: the messages are memoized (MessageItem) and only redraw when their own props change.
  const onAction = useCallback((a: Action) => setActions((p) => ({ ...p, [a.id]: a })), []);
  const answerRef = useRef(answer);
  answerRef.current = answer;
  const onAnswer = useCallback((msg: Message, answers: AskAnswer[]) => answerRef.current(msg, answers), []);

  // Actions on the last turn: edit/retry the last user message, regenerate the answer after it.
  const lastUser = messages.map((x) => x.role).lastIndexOf("user");
  const lu = lastUser >= 0 ? messages[lastUser] : undefined;
  const after = lastUser >= 0 ? messages[lastUser + 1] : undefined;
  const resend = (text?: string) => lu && send(text ?? lu.content, { mode: lu.mode, mode_id: lu.mode_id ?? undefined, skill_id: lu.skill_id ?? undefined, marker: lu.marker === "pen" ? "pen" : undefined, attachments: text === undefined || !IMAGE_CMD.test(text) ? lu.attachments : [], replace_from: lu.id });
  const resendRef = useRef(resend);
  resendRef.current = resend;
  const hasAfter = !!after;
  // Kept the same object while streaming, so the last question doesn't redraw with every frame.
  const userTurn = useMemo(() => lu && {
    busy,
    onEdit: (t: string) => resendRef.current(t),
    onRetry: !hasAfter ? () => resendRef.current() : undefined,
  }, [lu, busy, hasAfter]);
  const answerTurn = after && { busy, onRegenerate: after.error ? undefined : () => resend(), onRetry: after.error ? () => resend() : undefined };

  const m = look;
  // Her photo is on top of the phone's screen: it shows what the newest answer is doing.
  const newest = messages[messages.length - 1];
  const answerState = useAnswerState(newest?.role === "assistant" ? newest : NOTHING);
  const working = agents.filter((a) => a.status === "running");
  const state = !busy && (waiting.length || agents.some((a) => a.ask)) ? "waiting" : !busy && working.length ? "working" : answerState;
  const label = busy ? doing(newest?.role === "assistant" ? newest : NOTHING) : state === "working" && working.length ? working.length > 1 ? `trabalhando em ${working.length} partes` : "trabalhando" : "";
  const more = busy && newest?.role === "assistant" ? detail(newest) : {};
  useEffect(() => { if (slim) setEmmaNow({ state, label }); }, [slim, state, label]);
  useEffect(() => () => { if (slim) setEmmaNow(null); }, [slim]);
  const team = !!settings?.agents && !settings.duo && settings.sandbox_profile !== "safe" && !!activeProject && fluid;
  const agentsCard = <AgentsCard agents={agents} reload={reloadAgents} quiet={!!settings?.agents_quiet} />;
  const composer = <Composer free={team} onStop={stop} onSend={(t, attachments) => fluidSend(t, attachments)} pen={fluid && penPref ? { armed: penArmed, onToggle: () => setPenArmed((v) => !v) } : undefined} file={chipFile} onDropFile={compact ? undefined : () => setDropped(activeFile)} seed={seed} compact={compact} slim={slim} onVoice={voiceEngine ? () => navigate(`/conversa${activeSessionId ? `?session=${activeSessionId}` : ""}`) : undefined} busy={busy} useRag={useRag} setUseRag={setUseRag} />;
  const list = messages.map((msg, i) => (
    <div key={msg.id} data-message-id={msg.id} className="rounded-lg">
      <MessageItem msg={msg} actions={actions} projectId={activeProject?.id} onAction={onAction} onAnswer={onAnswer}
        sessionId={activeSessionId} recipes={actionDefs} plan={planView}
        turn={i === lastUser ? userTurn : i > lastUser && i === messages.length - 1 && msg.role === "assistant" && !msg.agent ? answerTurn : undefined} />
    </div>
  ));
  if (slim) {
    return (
      <div className="flex flex-col h-full min-h-0" data-testid="chat-view">
        <div className="lm-body" data-testid="chat-messages">
          {!messages.length && !busy ? empty : list}
          {!ask && !busy && waiting.length > 0 && <AskAction key={waiting[0].id} a={waiting[0]} project={activeProject ? undefined : projects.find((p) => p.id === waiting[0].project_id)?.name} onDone={(a) => { onAction(a); bumpActions(); }} />}
          <div ref={endRef} />
        </div>
        {busy && <div className="lm-pill" data-testid="working-pill"><span className="t"><span data-testid="working-line">{label}</span>{more.files && !more.line && state !== "waiting" && <small>{more.files}</small>}{more.line && <code data-testid="running-line">{more.line}</code>}</span><button onClick={stop} data-testid="chat-stop-btn">Parar</button></div>}
        {ask && <FluidAsk text={ask.it.question?.text || "Pra quê?"} options={ask.it.question?.options || []} onPick={answerAsk} onClose={() => setAsk(null)} />}
        {agentsCard}
        {composer}
      </div>
    );
  }
  return (
    <div className="flex flex-col h-full min-h-0" data-testid="chat-view">
      <div className="h-10 shrink-0 flex items-center gap-3 px-4 md:px-5 border-b border-line/80">
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: m.hex }} />
        <span className={`text-[13px] text-fg-soft truncate ${compact && recipes.length > 1 && !fluid ? "hidden" : ""}`} data-testid="chat-session-title">{session?.title || "Nova sessão"}</span>
        {compact && recipes.length > 1 && !fluid && (
          // The Workspace's chat: the whole mode, its actions in a small switcher.
          <nav className="ml-auto flex items-center gap-0.5 p-0.5 rounded-md border border-line bg-surface-sunken/70" data-testid="ws-action-switcher">
            {recipes.map((r) => {
              const on = r.key === wsAction;
              const I = modeIcon(r.icon);
              return (
                <button key={r.key} onClick={() => setWsAction(r.key)} data-testid={`ws-action-${r.key}`} title={r.tagline || r.name}
                  className={`inline-flex items-center gap-1 h-6 px-2 rounded text-[11px] ${on ? "ring-1 ring-inset" : "text-fg-subtle hover:text-fg"}`}
                  style={on ? { color: r.color, background: `${r.color}1a`, ["--tw-ring-color" as any]: `${r.color}66` } : undefined}>
                  <I className="w-3 h-3" /> {r.name}
                </button>
              );
            })}
          </nav>
        )}
        {activeProject && activeSessionId && messages.length > 1 && !compact && (
          <button data-testid="extract-memory-btn" onClick={() => setExtracting(true)} className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-fg-muted hover:text-ok-300 transition-colors">
            <Brain className="w-3.5 h-3.5" /> Extrair memórias
          </button>
        )}
      </div>
      <div className={`flex-1 overflow-y-auto thin-scroll ${compact ? "px-4" : "px-4 md:px-8 lg:px-14"} py-6 md:py-8`} data-testid="chat-messages">
        {messages.length === 0 ? (
          compact ? <div className="text-xs text-fg-subtle">{fluid ? "O arquivo aberto vai junto em cada mensagem. É só conversar, e pedir quando quiser mexer: “constrói”, “muda esse botão”, “desfaz isso”." : "As ações do modo, aqui do lado do editor: o arquivo aberto vai junto em cada mensagem."}</div> : <ModeBanner onPick={(t) => send(t)} />
        ) : (
          <div className="max-w-3xl mx-auto space-y-7">
            {list}
            <div ref={endRef} />
          </div>
        )}
      </div>
      <div className={compact ? "" : "md:px-5 lg:px-11"}>
        <div className="max-w-3xl mx-auto">
            {!ask && !busy && waiting.length > 0 && <FluidApproval key={waiting[0].id} action={waiting[0]} index={0} total={waiting.length} onDone={onAction} />}
            {ask && <FluidAsk text={ask.it.question?.text || "Pra quê?"} options={ask.it.question?.options || []} onPick={answerAsk} onClose={() => setAsk(null)} />}
            {agentsCard}
            {composer}
        </div>
      </div>
      {extracting && activeSessionId && activeProject && <ExtractMemoryDialog sessionId={activeSessionId} projectId={activeProject.id} onClose={() => setExtracting(false)} />}
    </div>
  );
};
