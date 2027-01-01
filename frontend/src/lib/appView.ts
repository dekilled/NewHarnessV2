// Where the app she is building opens, inside this one.
import { API } from "@/lib/api";
import type { AppProcess } from "@/lib/types";

// When the Harness itself runs on this device (Android app, PC offline), the preview loads the app
// straight from its own port: dev servers such as Vite use absolute paths and a websocket that a path
// prefix proxy cannot carry. A different port is a different origin, so the app stays isolated
// from the Harness even with allow-same-origin (needed for module scripts and HMR).
const LOCAL_HARNESS = ["127.0.0.1", "localhost"].includes(window.location.hostname);

/** The port is the app's door (backend preview_tap.py), which hears what breaks in the page. */
export const appFrame = (app: Pick<AppProcess, "port" | "view_port">, token: string, path = "") => {
  const port = app.view_port || app.port;
  const rel = path.replace(/^\/+/, "");
  const direct = LOCAL_HARNESS && String(port) !== window.location.port;
  return {
    src: direct ? `http://127.0.0.1:${port}/${rel}` : `${API}/px/${token}/${rel}`,
    sandbox: direct ? "allow-scripts allow-forms allow-same-origin allow-modals" : "allow-scripts allow-forms",
  };
};

const EVENT = "harness:app-open";
export type Opening = { app: AppProcess; path: string };
/** Emma asked to see the app (the stream's app_open, lib/api.ts): AppEye opens it, out of sight. */
export const onOpenForHer = (fn: (o: Opening) => void) => {
  const f = (e: Event) => fn((e as CustomEvent).detail);
  window.addEventListener(EVENT, f);
  return () => window.removeEventListener(EVENT, f);
};
