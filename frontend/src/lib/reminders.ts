import { useEffect } from "react";
import { api } from "@/lib/api";
import { IN_ANDROID_APP, runNativeAction } from "@/lib/nativeApp";
import { toast } from "@/components/ui/sonner";

// The Lumna's reminders (G5). The backend keeps them; the device delivers them:
//  - Android app: each pending one is handed to the app, which schedules a notification (works with
//    the app closed and after a reboot, see Reminders.kt);
//  - browser/PWA: a timer per reminder of the next 24 h shows a notification (or at least a toast)
//    while the LUMNA is open.
export type Reminder = { id: string; text: string; at: string; label: string; status: "pending" | "done" | "cancelled" };
export const REMINDER_TOOLS = new Set(["create_reminder", "list_reminders", "cancel_reminder"]);
const CHANGED = "lumna:reminders";

export const fetchReminders = async () => (await api.get<{ items: Reminder[] }>("/reminders")).data.items;

const timers = new Map<string, number>();
const DAY = 24 * 3600 * 1000;

const notifyHere = (r: Reminder) => {
  toast(`⏰ ${r.text}`, { description: "Lembrete da Lumna", duration: 60_000 });
  try {
    if ("Notification" in window && Notification.permission === "granted") new Notification("Lembrete da Lumna", { body: r.text, tag: r.id });
  } catch {
    /* the toast is enough */
  }
};

let syncing: Promise<void> | null = null;
/** Hands the pending reminders to whoever delivers them on this device. */
export const syncReminders = () =>
  (syncing ??= (async () => {
    try {
      const pending = (await fetchReminders()).filter((r) => r.status === "pending");
      if (IN_ANDROID_APP) {
        runNativeAction(`reminders:${JSON.stringify(pending.map((r) => ({ id: r.id, text: r.text, at: Date.parse(r.at) })))}`);
      } else {
        timers.forEach((t) => clearTimeout(t));
        timers.clear();
        for (const r of pending) {
          const wait = Date.parse(r.at) - Date.now();
          if (wait < DAY) timers.set(r.id, window.setTimeout(() => notifyHere(r), Math.max(0, wait)));
        }
      }
      window.dispatchEvent(new Event(CHANGED));
    } catch {
      /* next sync */
    } finally {
      syncing = null;
    }
  })());

/** Reminders changed (a tool ran, one was cancelled): sync again. */
export const remindersChanged = (toolName?: string) => {
  if (toolName && !REMINDER_TOOLS.has(toolName)) return;
  syncReminders();
  // On a computer, ask once to show notifications (the toast still works without them).
  if (!IN_ANDROID_APP && toolName === "create_reminder" && "Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
};

/** Keeps the delivery in sync while the LUMNA is open (on start and every 30 min). */
export const useReminderSync = () =>
  useEffect(() => {
    syncReminders();
    const t = window.setInterval(syncReminders, 30 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

/** Re-renders a list when reminders change. */
export const onRemindersChanged = (f: () => void) => {
  window.addEventListener(CHANGED, f);
  return () => window.removeEventListener(CHANGED, f);
};
