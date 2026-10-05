// Bridge to the Android app (android/). The app tags its WebView user agent and, after every load
// of this page, hands the top frame a MessagePort (see MainActivity.connectNativeChannel); menu
// actions are sent through it. Messages from iframes (e.g. the app in the preview) are ignored.
export const IN_ANDROID_APP = /\bHarnessAndroid\//.test(navigator.userAgent);

/** Where the PC app's floating assistant sits on the screen. */
export type OverlayPos = "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right";
export type DesktopPrefs = { overlayPos: OverlayPos; overlayShortcut: string };

/** The PC app (desktop/, Electron): its bridge from preload.js, or null in a browser. */
export const DESKTOP: {
  installUpdate: (file: string) => Promise<boolean>;
  info: () => Promise<{ platform: string; version: string }>;
  /** The floating assistant: show it, hide it, open the main window from it, fit its height. */
  overlay: (action: "show" | "hide" | "open-app" | "resize", height?: number) => void;
  prefs: () => Promise<DesktopPrefs & { shortcutOk: boolean }>;
  setPrefs: (p: Partial<DesktopPrefs>) => Promise<DesktopPrefs & { shortcutOk: boolean }>;
  onMessage: (f: (m: unknown) => void) => void;
} | null = (window as any).lumnaDesktop ?? null;

export type NativeAction =
  | "login" | "logs" | "restart" | "reload" | "password-changed" | "reset-password" | `bg:#${string}`
  | "bio-query" | "bio-login" | "bio-clear" | `bio-offer:${string}` | `bio-enroll:${string}`
  | "tools-query" | `tool:${string}` | `reminders:${string}`
  | "voice-query" | "stt-start" | "stt-stop" | "stt-cancel" | `tts:${string}` | "tts-stop" | "tts-engines"
  | `barge-start:${number}` | "barge-stop"
  | "wake-query" | "wake-on" | "wake-off" | "assistant-settings"
  | "assist-close" | "assist-open-app"
  | "keep-alive-query" | "keep-alive-on" | "keep-alive-off" | "battery-exemption" | "app-settings"
  | `update-install:${string}` | "screen-get";

/** Replies from the app, as JSON objects with a "type". */
export type NativeMessage =
  | { type: "bio"; supported: boolean; enrolled: boolean }
  | { type: "bio-credentials"; email: string; password: string }
  | { type: "bio-cancel" }
  | { type: "bio-error"; message: string }
  | { type: "tools"; names: string[] }
  | { type: "tool-result"; id: string; ok: boolean; summary: string; content: string }
  | { type: "voice"; stt: boolean }
  | { type: "stt-ready" } | { type: "stt-cancelled" }
  | { type: "stt-level"; level: number }
  | { type: "stt-partial" | "stt-final"; text: string }
  | { type: "stt-error"; message: string }
  | { type: "barge-in" }
  | { type: "wake"; on: boolean; running: boolean; model: boolean; assistant: boolean; progress: number; error: string }
  | { type: "tts-start"; id: string }
  | { type: "tts-end"; id: string; error?: boolean }
  | { type: "tts-engines"; engines: { name: string; label: string }[]; default: string }
  | { type: "assist-shown" }
  | { type: "keep-alive"; on: boolean; battery_exempt: boolean }
  | { type: "screen"; available: boolean; text: string; url: string; image: string }
  | { type: "update"; state: "installing" | "permission" | "confirm" | "done" | "error"; message: string };

const listeners = new Set<(m: NativeMessage) => void>();
export const onNativeMessage = (f: (m: NativeMessage) => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};

const HELLO = "harness-app-port";
let port: MessagePort | null = null;
const pending: NativeAction[] = [];

if (IN_ANDROID_APP) {
  window.addEventListener("message", (e) => {
    // Native messages have no source window; only this window itself is also trusted.
    if (e.data !== HELLO || !e.ports[0] || (e.source !== null && e.source !== window)) return;
    port = e.ports[0];
    port.onmessage = (m) => {
      let msg: NativeMessage;
      try {
        msg = JSON.parse(m.data);
      } catch {
        return;
      }
      listeners.forEach((f) => f(msg));
    };
    pending.splice(0).forEach((a) => port!.postMessage(a));
  });
}

// In the PC app the assistant panel talks to Electron instead (desktop/main.js): the same page, a floating window.
DESKTOP?.onMessage((m) => listeners.forEach((f) => f(m as NativeMessage)));

export const runNativeAction = (action: NativeAction) => {
  if (DESKTOP) {
    if (action === "assist-close") DESKTOP.overlay("hide");
    else if (action === "assist-open-app") DESKTOP.overlay("open-app");
    return;
  }
  if (port) port.postMessage(action);
  else if (action.startsWith("bg:")) pending.splice(0, pending.length, ...pending.filter((a) => !a.startsWith("bg:")), action);
  else pending.push(action);
};
