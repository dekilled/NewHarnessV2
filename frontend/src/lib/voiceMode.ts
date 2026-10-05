import { useEffect, useState } from "react";
import { IN_ANDROID_APP, onNativeMessage, runNativeAction, DESKTOP } from "@/lib/nativeApp";
import { fishAudio, speak as fishSpeak, stopSpeaking as fishStop, transcribe, untilQuiet } from "@/lib/voice";

// Voice mode ("fala → resposta falada → volta a ouvir"). Listening uses, in order of preference:
//  - native:  the Android app's system recognizer (live text, end of speech detected by itself);
//  - browser: the browser's SpeechRecognition (Chrome/Edge, live text);
//  - fish:    recording until silence, then Fish Audio speech-to-text (needs the voice key).
// Speaking uses Fish Audio when it has a key, otherwise the phone's or the browser's own voice; on the
// phone the voice can also be a speech engine installed there (e.g. PocketTTS with a cloned voice),
// chosen in Configurações → Voz and kept per device (voicePref).
export type Engine = "native" | "browser" | "fish";
export type Heard = { text: string; cancelled?: boolean };
export type Listening = { done: Promise<Heard>; finish: () => void; cancel: () => void };
type Hooks = { onPartial?: (t: string) => void; onLevel?: (l: number) => void; onTranscribing?: () => void };

let nativeStt: boolean | null = null;
const watchers = new Set<() => void>();
if (IN_ANDROID_APP) {
  onNativeMessage((m) => {
    if (m.type !== "voice") return;
    nativeStt = m.stt;
    watchers.forEach((w) => w());
  });
  runNativeAction("voice-query");
  // The answer can be lost when the native channel reconnects: ask again until it comes.
  for (const ms of [1000, 3000]) setTimeout(() => nativeStt === null && runNativeAction("voice-query"), ms);
}
const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
const CAN_RECORD = typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

/** In the Android app the system recognizer, unless the app said it has none (not merely "not
 * answered yet": then null, and the page waits); in a browser its own recognition; the server
 * (Fish, or Whisper on the PC) otherwise. "fish" = recorded here, transcribed by the server.
 * preferServer: the local Whisper was chosen, or the PC app (whose browser recognition doesn't work). */
export const pickEngine = (serverStt: boolean, preferServer = false): Engine | null => {
  if (IN_ANDROID_APP) {
    if (nativeStt) return "native";
    return nativeStt === false && serverStt && CAN_RECORD ? "fish" : null;
  }
  if ((preferServer || DESKTOP) && serverStt && CAN_RECORD) return "fish";
  if (DESKTOP) return null;
  return SR ? "browser" : serverStt && CAN_RECORD ? "fish" : null;
};

/** The engine voice mode would use now (re-renders when the Android app answers). */
export const useVoiceEngine = (serverStt: boolean, preferServer = false) => {
  const [, tick] = useState(0);
  useEffect(() => {
    const w = () => tick((n) => n + 1);
    watchers.add(w);
    return () => {
      watchers.delete(w);
    };
  }, []);
  return pickEngine(serverStt, preferServer);
};

const listenNative = (h: Hooks): Listening => {
  let settle!: (r: Heard) => void;
  let fail!: (e: Error) => void;
  const done = new Promise<Heard>((res, rej) => ((settle = res), (fail = rej)));
  let last = "";
  const off = onNativeMessage((m) => {
    if (m.type === "stt-level") h.onLevel?.(m.level);
    else if (m.type === "stt-partial") h.onPartial?.((last = m.text));
    else if (m.type === "stt-final") (off(), settle({ text: m.text || last }));
    else if (m.type === "stt-cancelled") (off(), settle({ text: "", cancelled: true }));
    else if (m.type === "stt-error") (off(), fail(new Error(m.message)));
  });
  runNativeAction("stt-start");
  return {
    done,
    finish: () => runNativeAction("stt-stop"),
    cancel: () => {
      off();
      runNativeAction("stt-cancel");
      settle({ text: "", cancelled: true });
    },
  };
};

const listenBrowser = (h: Hooks): Listening => {
  const rec = new SR();
  rec.lang = "pt-BR";
  rec.interimResults = true;
  rec.continuous = false;
  let final = "";
  let interim = "";
  let cancelled = false;
  const done = new Promise<Heard>((resolve, reject) => {
    rec.onresult = (e: any) => {
      interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) final += r[0].transcript;
        else interim += r[0].transcript;
      }
      h.onPartial?.((final + interim).trim());
    };
    rec.onerror = (e: any) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      reject(new Error(e.error === "not-allowed" ? "Permita o uso do microfone para conversar por voz." : `Reconhecimento de voz: ${e.error}`));
    };
    rec.onend = () => resolve({ text: (final || interim).trim(), cancelled });
  });
  rec.start();
  return { done, finish: () => rec.stop(), cancel: () => ((cancelled = true), rec.abort()) };
};

const RECORD_TYPE = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((t) => CAN_RECORD && MediaRecorder.isTypeSupported(t));

// Records until the user stops talking (silence after speech), then transcribes with Fish Audio.
const listenFish = (h: Hooks): Listening => {
  let stopNow: (() => void) | null = null;
  let cancelled = false;
  const done = (async (): Promise<Heard> => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const recorder = new MediaRecorder(stream, RECORD_TYPE ? { mimeType: RECORD_TYPE } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise<void>((r) => (recorder.onstop = () => r()));
    recorder.start(250);
    const buf = new Float32Array(analyser.fftSize);
    const started = Date.now();
    let floor = 0.01;
    let spokeAt = 0;
    let quietSince = 0;
    let spoke = false;
    await new Promise<void>((resolve) => {
      stopNow = resolve;
      const timer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        const rms = Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length);
        const now = Date.now();
        if (now - started < 400) floor = Math.max(floor, rms); // room noise at the start
        h.onLevel?.(Math.min(1, rms * 8));
        const loud = rms > Math.max(0.02, floor * 2.5);
        if (loud) {
          spoke = true;
          spokeAt = now;
          quietSince = 0;
        } else if (spoke && !quietSince) quietSince = now;
        const silenceAfterSpeech = spoke && quietSince && now - quietSince > 1300;
        const nothingSaid = !spoke && now - started > 7000;
        if (silenceAfterSpeech || nothingSaid || now - started > 30000 || (spoke && now - spokeAt > 30000)) {
          clearInterval(timer);
          resolve();
        }
      }, 60);
      stopNow = () => (clearInterval(timer), resolve());
    });
    recorder.stop();
    await stopped;
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
    if (cancelled || !spoke) return { text: "", cancelled };
    h.onTranscribing?.();
    const text = await transcribe(new Blob(chunks, { type: recorder.mimeType || RECORD_TYPE || "audio/webm" }));
    return { text: cancelled ? "" : text.trim(), cancelled };
  })();
  return { done, finish: () => stopNow?.(), cancel: () => ((cancelled = true), stopNow?.()) };
};

/** The recognizers' usual mistakes on her name ("Oh iema", "oi ema") → "Oi Emma". */
export const fixHeard = (text: string) =>
  text
    .replace(/^\s*(?:oh?|oi|hi|hey)[,!]?\s+(?=(?:i?e|h?e|ê|é)mm?a(?!\p{L}))/iu, "Oi ")
    .replace(/(?<!\p{L})(?:i?ema|iemma|hema|emma|êma|éma)(?!\p{L})/giu, "Emma");

export const listen = (engine: Engine, h: Hooks): Listening => {
  const hooks = { ...h, onPartial: h.onPartial && ((t: string) => h.onPartial!(fixHeard(t))) };
  const l = engine === "native" ? listenNative(hooks) : engine === "browser" ? listenBrowser(hooks) : listenFish(hooks);
  return { ...l, done: l.done.then((r) => ({ ...r, text: fixHeard(r.text) })) };
};

/** Markdown read aloud by a plain voice: no symbols, code or URLs. */
export const plainSpeech = (md: string) =>
  md
    .replace(/```[\s\S]*?```/g, " (trecho de código) ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "link")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*~|#]+/g, "")
    .replace(/(^|[^\p{L}\d])_+|_+(?=[^\p{L}\d]|$)/gu, "$1") // _emphasis_ markers
    .replace(/_/g, " ") // snake_case reads as words
    .replace(/\n{2,}/g, ". ")
    .replace(/([.!?:;])(\s*\.)+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

// ---- which voice speaks (per device: the engines installed differ from phone to phone) ----
export type VoicePref = { engine: "fish" | "device"; pkg: string };
const PREF_KEY = "lumna.voice.engine";
export const voicePref = (): VoicePref => {
  try {
    const v = JSON.parse(localStorage.getItem(PREF_KEY) || "null");
    if (v && (v.engine === "fish" || v.engine === "device")) return { engine: v.engine, pkg: String(v.pkg || "") };
  } catch {
    /* default below */
  }
  return { engine: "fish", pkg: "" };
};
export const setVoicePref = (p: VoicePref) => {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    /* only for this session, then */
  }
};
// ---- talking over her (Android): off, or how loud you must be above her echo ----
export type BargePref = "off" | "low" | "mid" | "high";
const BARGE_KEY = "lumna.voice.barge";
/** dB above what the microphone hears of her: higher sensitivity = smaller margin. */
export const BARGE_MARGIN: Record<Exclude<BargePref, "off">, number> = { low: 16, mid: 12, high: 8 };
export const bargePref = (): BargePref => {
  try {
    const v = localStorage.getItem(BARGE_KEY);
    if (v === "off" || v === "low" || v === "mid" || v === "high") return v;
  } catch {
    /* default below */
  }
  return "mid";
};
export const setBargePref = (p: BargePref) => {
  try {
    localStorage.setItem(BARGE_KEY, p);
  } catch {
    /* only for this session, then */
  }
};

/** Fish Audio speaks only with a key and unless this device chose its own voice. */
const usesFish = (fishKey: boolean) => fishKey && voicePref().engine !== "device";
/** The Android speech engine to ask for ("" = the system's default). */
const nativeEngine = () => (voicePref().engine === "device" ? voicePref().pkg : "");

let ttsSeq = 0;
/** One utterance with the device's voice (Android engine or the browser's); resolves when it ends.
 * onSound: when the sound actually starts (what the "Testar e medir" button measures). */
const sayLocal = (text: string, onStop: (f: () => void) => void, onSound: () => void) =>
  new Promise<void>((resolve) => {
    if (IN_ANDROID_APP) {
      const id = `say-${++ttsSeq}`;
      const off = onNativeMessage((m) => {
        if (m.type === "tts-start" && m.id === id) onSound();
        else if (m.type === "tts-end" && m.id === id) (off(), resolve());
      });
      onStop(() => (off(), runNativeAction("tts-stop"), resolve()));
      runNativeAction(`tts:${JSON.stringify({ id, text, engine: nativeEngine() })}`);
    } else if ("speechSynthesis" in window) {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "pt-BR";
      u.onstart = onSound;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      onStop(() => (speechSynthesis.cancel(), resolve()));
      speechSynthesis.speak(u);
    } else resolve();
  });

/** Plays a Fish Audio clip; resolves when it ends. */
// ---- how loud her voice is right now (0..1), for the Live Speech crystal's pulse ----
// Her voice from the server (Fish / Pocket TTS) plays in the page, so an AnalyserNode can listen to it.
// Only when the page's audio is already running: routing a sound through a suspended AudioContext would
// mute it. The phone's own speech engine plays outside the page: there is no level then (null).
let voiceCtx: AudioContext | null = null;
let voiceAnalyser: AnalyserNode | null = null;
let voiceBuf: Float32Array | null = null;
let voicePlaying = 0;
const tapVoice = (audio: HTMLAudioElement) => {
  try {
    voiceCtx ??= new AudioContext();
    if (voiceCtx.state !== "running") {
      voiceCtx.resume().catch(() => {});
      return;
    }
    if (!voiceAnalyser) {
      voiceAnalyser = voiceCtx.createAnalyser();
      voiceAnalyser.fftSize = 512;
      voiceAnalyser.connect(voiceCtx.destination);
      voiceBuf = new Float32Array(voiceAnalyser.fftSize);
    }
    voiceCtx.createMediaElementSource(audio).connect(voiceAnalyser);
  } catch {
    /* no level: the crystal keeps its own rhythm */
  }
};
/** Her voice's level now (0..1), or null when it can't be measured (nothing playing in the page). */
export const speechLevel = (): number | null => {
  if (!voiceAnalyser || !voiceBuf || !voicePlaying) return null;
  voiceAnalyser.getFloatTimeDomainData(voiceBuf);
  let sum = 0;
  for (let i = 0; i < voiceBuf.length; i++) sum += voiceBuf[i] * voiceBuf[i];
  return Math.min(1, Math.sqrt(sum / voiceBuf.length) * 5);
};

const playBlob = (blob: Blob, onStop: (f: () => void) => void, onSound: () => void) =>
  new Promise<void>((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    tapVoice(audio);
    voicePlaying++;
    audio.onplaying = onSound;
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      voicePlaying--;
      URL.revokeObjectURL(url);
      resolve();
    };
    audio.onended = end;
    audio.onerror = end;
    onStop(() => (audio.pause(), end()));
    audio.play().catch(end);
  });

export type SpeechQueue = {
  /** More of the answer's text, as it streams in. */
  push: (text: string) => void;
  /** The answer is complete: speak what is left. */
  finish: () => void;
  /** Stops speaking now (a tap): `done` resolves. */
  stop: () => void;
  /** Resolves when everything was spoken (or stopped). */
  done: Promise<void>;
};

/**
 * Speaks an answer while it streams in: each sentence goes to the voice as soon as it is complete, so
 * the first one is heard while the rest is still being written. With Fish Audio the following
 * sentences are fetched while the current one plays. onStart fires when the first sound is heard.
 */
export const speechQueue = (fishKey: boolean, onStart?: () => void): SpeechQueue => {
  const fish = usesFish(fishKey);
  const items: { text: string; audio?: Promise<Blob | null> }[] = [];
  let buffer = "";
  let finished = false;
  let stopped = false;
  let started = false;
  let pieces = 0;
  let stopCurrent: (() => void) | null = null;
  let wake: (() => void) | null = null;
  const poke = () => (wake?.(), (wake = null));

  const add = (chunk: string) => {
    const text = plainSpeech(chunk.replace(/^\s+/, ""));
    if (!text) return;
    // Fish: start generating right away; a failure falls back to the device's voice for that piece.
    pieces++;
    items.push({ text, audio: fish ? fishAudio(text).catch(() => null) : undefined });
    poke();
  };
  // A piece ends at a sentence end or line break; the first piece goes as soon as it ends (to be heard
  // early), the next ones gather a little (fewer requests) — but never so long that the voice would run
  // dry while the answer is still being written: when it pauses, what is complete goes (idle flush).
  const MIN_NEXT = 28;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const cut = (final: boolean, force = false) => {
    for (;;) {
      if ((buffer.match(/```/g) || []).length % 2) break; // inside a code block that hasn't closed yet
      const re = /[.!?…]+["'”)\]]*\s+|\n+/g;
      let m: RegExpExecArray | null;
      let at = -1;
      while ((m = re.exec(buffer))) {
        const end = m.index + m[0].length;
        if (pieces === 0 || force ? end >= 2 : end >= MIN_NEXT) {
          at = end;
          break;
        }
      }
      if (at < 0) break;
      add(buffer.slice(0, at));
      buffer = buffer.slice(at);
    }
    if (final && buffer.trim()) {
      add(buffer);
      buffer = "";
    }
  };

  const done = (async () => {
    for (;;) {
      if (stopped) return;
      const item = items.shift();
      if (!item) {
        if (finished) return;
        await new Promise<void>((r) => (wake = r));
        continue;
      }
      const blob = item.audio ? await item.audio : null;
      if (stopped) return;
      const register = (f: () => void) => (stopCurrent = f);
      const sound = () => {
        if (!started) ((started = true), onStart?.());
      };
      await (blob ? playBlob(blob, register, sound) : sayLocal(item.text, register, sound));
      stopCurrent = null;
    }
  })();

  return {
    push: (text) => {
      if (stopped || finished) return;
      buffer += text;
      cut(false);
      clearTimeout(idle);
      idle = setTimeout(() => !stopped && !finished && cut(false, true), 600);
    },
    finish: () => {
      if (finished) return;
      clearTimeout(idle);
      cut(true);
      finished = true;
      poke();
    },
    stop: () => {
      stopped = true;
      clearTimeout(idle);
      stopCurrent?.();
      poke();
    },
    done,
  };
};

let stopCurrent: (() => void) | null = null;

/** Reads an answer and resolves when it ends (or is stopped). */
export const speakReply = async (id: string, markdown: string, fishKey: boolean) => {
  const text = plainSpeech(markdown);
  if (!text) return;
  if (usesFish(fishKey)) {
    stopCurrent = fishStop;
    await fishSpeak(id, markdown); // the backend cleans the markdown for Fish itself
    await untilQuiet(id);
    return;
  }
  if (IN_ANDROID_APP) {
    await new Promise<void>((resolve) => {
      const off = onNativeMessage((m) => {
        if (m.type === "tts-end" && m.id === id) (off(), resolve());
      });
      stopCurrent = () => runNativeAction("tts-stop");
      runNativeAction(`tts:${JSON.stringify({ id, text, engine: nativeEngine() })}`);
    });
    return;
  }
  if ("speechSynthesis" in window) {
    await new Promise<void>((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "pt-BR";
      u.onend = () => resolve();
      u.onerror = () => resolve();
      stopCurrent = () => (speechSynthesis.cancel(), resolve());
      speechSynthesis.speak(u);
    });
  }
};

export const stopReply = () => {
  stopCurrent?.();
  stopCurrent = null;
};
