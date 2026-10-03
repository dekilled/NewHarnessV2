import { IN_ANDROID_APP, onNativeMessage, runNativeAction } from "@/lib/nativeApp";

// The Lumna's phone tools (Modo Full) run in the Android app (DeviceTools.kt): the backend asks
// through the chat stream, this page hands the call to the app and posts the result back.
let available: string[] = [];
if (IN_ANDROID_APP) {
  onNativeMessage((m) => {
    if (m.type === "tools") available = m.names;
  });
  runNativeAction("tools-query");
}

/** Phone tools this app can run (none in a browser, or in an older app without them). */
export const clientTools = () => available;

/** clientTools(), asking the app again first when the list is still empty: its first reply can be
 * lost when the native channel reconnects (the assistant panel), and then every answer went out
 * without the phone tools. Waits at most a moment; an older app without tools never answers. */
export const readyClientTools = () =>
  new Promise<string[]>((resolve) => {
    if (!IN_ANDROID_APP || available.length) return resolve(available);
    const timer = setTimeout(() => {
      off();
      resolve(available);
    }, 1200);
    const off = onNativeMessage((m) => {
      if (m.type !== "tools") return;
      clearTimeout(timer);
      off();
      resolve(m.names);
    });
    runNativeAction("tools-query");
  });

// Tools that put another screen in front of the LUMNA.
export const LAUNCHERS = new Set(["open_app", "open_link", "add_calendar_event", "open_settings"]);

/** What to say/show right before a launcher takes the screen ("Abrindo o Spotify…"). */
export const launchCue = (name: string, args: Record<string, unknown>) => {
  if (name === "open_app") {
    const app = String(args.name ?? "").trim();
    return app ? `Abrindo o ${app.replace(/^./, (c) => c.toUpperCase())}…` : "Abrindo…";
  }
  return { open_link: "Abrindo o link…", add_calendar_event: "Abrindo a agenda…", open_settings: "Abrindo as configurações…" }[name] ?? "";
};

/** A moment for the user to see what's about to happen before the other app covers the screen. */
export const LAUNCH_DELAY_MS = 700;

export type DeviceResult = { ok: boolean; summary: string; content: string };

export const runDeviceTool = (id: string, name: string, args: Record<string, unknown>) =>
  new Promise<DeviceResult>((resolve) => {
    if (!IN_ANDROID_APP) return resolve({ ok: false, summary: "Só funciona no app do celular", content: "Esta ação só funciona no app LUMNA do celular." });
    const timer = setTimeout(() => {
      off();
      resolve({ ok: false, summary: "O app não respondeu", content: "O app do celular não respondeu." });
    }, 40000);
    const off = onNativeMessage((m) => {
      if (m.type !== "tool-result" || m.id !== id) return;
      clearTimeout(timer);
      off();
      resolve({ ok: m.ok, summary: m.summary, content: m.content });
    });
    runNativeAction(`tool:${JSON.stringify({ id, name, args })}`);
  });

/** "sexta-feira, 03/10/2026 14:05 (UTC-03:00)": the model needs it for alarms and "amanhã". */
export const localNow = () => {
  const d = new Date();
  const off = -d.getTimezoneOffset();
  const tz = `UTC${off >= 0 ? "+" : "-"}${String(Math.floor(Math.abs(off) / 60)).padStart(2, "0")}:${String(Math.abs(off) % 60).padStart(2, "0")}`;
  const date = d.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return `${date} ${time} (${tz})`;
};
