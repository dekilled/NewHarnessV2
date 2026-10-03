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
