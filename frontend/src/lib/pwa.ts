import { useEffect, useState } from "react";
import { IN_ANDROID_APP } from "@/lib/nativeApp";

// The installable desktop app (PWA). The Android app ships its own interface, so it skips this.
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

export const registerPwa = () => {
  if (IN_ANDROID_APP || process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator) || !window.isSecureContext) return;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    notify();
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
};

/** Whether the browser offers installing LUMNA right now, and the action that asks it. */
export const useInstallPrompt = () => {
  const [, rerender] = useState(0);
  useEffect(() => {
    const f = () => rerender((n) => n + 1);
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  }, []);
  const install = async () => {
    const p = deferred;
    if (!p) return;
    await p.prompt();
    await p.userChoice.catch(() => null);
    deferred = null;
    notify();
  };
  return { canInstall: !!deferred, install };
};
