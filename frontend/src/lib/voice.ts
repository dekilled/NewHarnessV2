import { useEffect, useState } from "react";
import { api } from "@/lib/api";

// One answer read aloud at a time; components follow which one through useSpeaking().
type State = { id: string | null; loading: boolean };
let state: State = { id: null, loading: false };
let audio: HTMLAudioElement | null = null;
let url: string | null = null;
let seq = 0;
const listeners = new Set<(s: State) => void>();
const set = (s: State) => {
  state = s;
  listeners.forEach((l) => l(s));
};

export const stopSpeaking = () => {
  seq++;
  audio?.pause();
  audio = null;
  if (url) URL.revokeObjectURL(url);
  url = null;
  set({ id: null, loading: false });
};

export const speak = async (id: string, text: string) => {
  stopSpeaking();
  const mine = seq;
  set({ id, loading: true });
  try {
    const { data } = await api.post("/tts", { text }, { responseType: "blob" });
    if (mine !== seq) return;
    url = URL.createObjectURL(data as Blob);
    audio = new Audio(url);
    audio.onended = () => mine === seq && stopSpeaking();
    set({ id, loading: false });
    await audio.play();
  } catch (e: any) {
    if (mine !== seq) return;
    stopSpeaking();
    // Errors come back as a JSON blob because of responseType.
    const blob = e?.response?.data;
    const detail = blob instanceof Blob ? await blob.text().then((t) => { try { return JSON.parse(t).detail; } catch { return t; } }) : e?.message;
    throw new Error(detail || "Falha ao gerar o áudio");
  }
};

/** Just the Fish Audio speech for `text` (no playback): the speech queue fetches ahead with it. */
export const fishAudio = async (text: string) => (await api.post("/tts", { text }, { responseType: "blob" })).data as Blob;

/** Resolves once answer `id` is no longer being read (finished, stopped or failed). */
export const untilQuiet = (id: string) =>
  new Promise<void>((resolve) => {
    const check = (s: State) => {
      if (s.id === id) return;
      listeners.delete(check);
      resolve();
    };
    listeners.add(check);
    check(state);
  });

export const useSpeaking = () => {
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS);
    return () => { listeners.delete(setS); };
  }, []);
  return s;
};

export const transcribe = async (blob: Blob) => {
  const form = new FormData();
  const ext = blob.type.includes("ogg") ? "ogg" : blob.type.includes("mp4") ? "m4a" : "webm";
  form.append("audio", blob, `fala.${ext}`);
  const { data } = await api.post("/stt", form);
  return data.text as string;
};
