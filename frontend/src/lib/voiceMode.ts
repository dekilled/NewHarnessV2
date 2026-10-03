import { useEffect, useState } from "react";
import { IN_ANDROID_APP, onNativeMessage, runNativeAction } from "@/lib/nativeApp";
import { speak as fishSpeak, stopSpeaking as fishStop, transcribe, untilQuiet } from "@/lib/voice";

// Voice mode ("fala → resposta falada → volta a ouvir"). Listening uses, in order of preference:
//  - native:  the Android app's system recognizer (live text, end of speech detected by itself);
//  - browser: the browser's SpeechRecognition (Chrome/Edge, live text);
//  - fish:    recording until silence, then Fish Audio speech-to-text (needs the voice key).
// Speaking uses Fish Audio when it has a key, otherwise the phone's or the browser's own voice.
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
}
const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
const CAN_RECORD = typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

export const pickEngine = (fishKey: boolean): Engine | null =>
  IN_ANDROID_APP && nativeStt ? "native" : !IN_ANDROID_APP && SR ? "browser" : fishKey && CAN_RECORD ? "fish" : null;

/** The engine voice mode would use now (re-renders when the Android app answers). */
export const useVoiceEngine = (fishKey: boolean) => {
  const [, tick] = useState(0);
  useEffect(() => {
    const w = () => tick((n) => n + 1);
    watchers.add(w);
    return () => {
      watchers.delete(w);
    };
  }, []);
  return pickEngine(fishKey);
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

export const listen = (engine: Engine, h: Hooks): Listening =>
  engine === "native" ? listenNative(h) : engine === "browser" ? listenBrowser(h) : listenFish(h);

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

let stopCurrent: (() => void) | null = null;

/** Reads an answer and resolves when it ends (or is stopped). */
export const speakReply = async (id: string, markdown: string, fishKey: boolean) => {
  const text = plainSpeech(markdown);
  if (!text) return;
  if (fishKey) {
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
      runNativeAction(`tts:${JSON.stringify({ id, text })}`);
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
