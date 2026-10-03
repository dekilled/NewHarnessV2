import { api } from "@/lib/api";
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

// Tools that put another screen in front of the LUMNA. The page asks the backend to defer them
// (defer_launch): during the answer the phone only checks them, and they run after the answer (after
// it was spoken, in the assistant panel and in voice mode), so the app doesn't cover the Lumna.
export const LAUNCHERS = new Set(["open_app", "open_link", "add_calendar_event", "open_settings"]);

export type DeviceResult = { ok: boolean; summary: string; content: string };

/** check: only confirm it can run (the app exists…), without opening anything. */
export const runDeviceTool = (id: string, name: string, args: Record<string, unknown>, check = false) =>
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
    runNativeAction(`tool:${JSON.stringify({ id, name, args, check })}`);
  });

/** Runs the actions deferred by the answer (checked during it); the first failure stops the rest.
 * What really happened is recorded on the answer ("Abriu Spotify"), for the chat and the command log. */
export const runDeferred = async (sessionId: string | null, tools: { id: string; name: string; args: Record<string, unknown>; deferred?: boolean }[]) => {
  for (const t of tools.filter((x) => x.deferred)) {
    const r = await runDeviceTool(`${t.id}-go`, t.name, t.args);
    if (sessionId) api.post(`/sessions/${sessionId}/deferred-result`, { tool_id: t.id, ok: r.ok, summary: r.summary }).catch(() => {});
    if (!r.ok) return r;
  }
  return null;
};

/** "sexta-feira, 03/10/2026 14:05 (UTC-03:00)": the model needs it for alarms and "amanhã". */
export const localNow = () => {
  const d = new Date();
  const off = -d.getTimezoneOffset();
  const tz = `UTC${off >= 0 ? "+" : "-"}${String(Math.floor(Math.abs(off) / 60)).padStart(2, "0")}:${String(Math.abs(off) % 60).padStart(2, "0")}`;
  const date = d.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return `${date} ${time} (${tz})`;
};
