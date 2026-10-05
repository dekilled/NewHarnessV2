import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { DESKTOP, IN_ANDROID_APP } from "@/lib/nativeApp";

export type WakeStatus = {
  available: boolean; enabled: boolean; running: boolean; error: string; model: boolean; model_name: string;
  deps: Record<string, boolean>; phrases: string[]; count: number; last_heard: number | null;
  download: { state: "downloading" | "done" | "error"; progress: number; error?: string } | null;
};

/** Settings turned it on or off: the listener below re-checks at once. */
export const wakeChanged = () => window.dispatchEvent(new Event("lumna:wake-changed"));

/** A short rising chime: "I heard you". */
const chime = () => {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(660, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(990, ctx.currentTime + 0.14);
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.32);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.34);
    o.onended = () => ctx.close();
  } catch {
    /* no sound, then */
  }
};

/**
 * "Oi Emma" on the PC (backend/wake.py): while a LUMNA page is open (browser tab or installed app),
 * a long poll waits for the computer's microphone to hear her name; then the Live Speech opens,
 * already listening. Not in the Android app (the phone gets its own detector later).
 */
export const WakeWord = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    if (IN_ANDROID_APP || pathname === "/conversa" || pathname === "/assistant") return;
    let alive = true;
    let ctrl: AbortController | null = null;
    let wake: () => void = () => {};
    const pause = (ms: number) => new Promise<void>((r) => {
      const t = setTimeout(r, ms);
      wake = () => (clearTimeout(t), r());
    });
    const onChange = () => (ctrl?.abort(), wake());
    window.addEventListener("lumna:wake-changed", onChange);
    (async () => {
      while (alive) {
        ctrl = new AbortController();
        try {
          const { data: s } = await api.get<WakeStatus>("/wake", { signal: ctrl.signal });
          if (!s.enabled || !s.running) {
            await pause(60000);
            continue;
          }
          let seen = s.count;
          while (alive) {
            const { data } = await api.get<{ count: number; heard: boolean }>("/wake/wait", { params: { seen, timeout: 25 }, signal: ctrl.signal, timeout: 40000 });
            if (!alive) return;
            if (data.heard) {
              chime();
              if (DESKTOP) {
                // The PC app: the floating assistant opens over whatever is on screen.
                DESKTOP.overlay("show");
                seen = data.count;
                continue;
              }
              if (document.hidden && "Notification" in window && Notification.permission === "granted") new Notification("LUMNA", { body: "Oi! Pode falar." });
              window.focus();
              navigate("/conversa");
              return; // the page changed: this effect starts again when leaving the conversation
            }
            seen = data.count;
          }
        } catch {
          if (alive && !ctrl?.signal.aborted) await pause(5000); // backend restarting: try again shortly (settings changes retry at once)
        }
      }
    })();
    return () => {
      alive = false;
      ctrl?.abort();
      wake();
      window.removeEventListener("lumna:wake-changed", onChange);
    };
  }, [pathname, navigate]);

  return null;
};
