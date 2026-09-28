import axios from "axios";

export const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
export const api = axios.create({ baseURL: API, withCredentials: true });

let refreshing: Promise<boolean> | null = null;
export const tryRefresh = () => {
  refreshing ??= axios.post(`${API}/auth/refresh`, {}, { withCredentials: true }).then(() => true, () => false).finally(() => { setTimeout(() => (refreshing = null), 0); });
  return refreshing;
};

api.interceptors.response.use(undefined, async (error) => {
  const cfg = error.config;
  if (error.response?.status === 401 && cfg && !cfg._retried && !cfg.url?.startsWith("/auth/")) {
    cfg._retried = true;
    if (await tryRefresh()) return api(cfg);
    window.dispatchEvent(new Event("harness:unauthorized"));
  }
  return Promise.reject(error);
});

export const errMsg = (e: any): string => {
  const d = e?.response?.data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((x) => x?.msg || JSON.stringify(x)).join(" ");
  return e?.message || "Erro inesperado";
};

export type StreamEvent = { type: "meta" | "delta" | "error" | "done"; [k: string]: any };

export async function streamChat(sid: string, body: object, onEvent: (ev: StreamEvent) => void) {
  const send = () => fetch(`${API}/sessions/${sid}/chat`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  let res = await send();
  if (res.status === 401 && (await tryRefresh())) res = await send();
  if (res.status === 401) window.dispatchEvent(new Event("harness:unauthorized"));
  if (!res.ok || !res.body) {
    let detail = "";
    try {
      detail = (await res.json()).detail;
    } catch {}
    throw new Error(detail || `HTTP ${res.status}`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (line.startsWith("data: ")) onEvent(JSON.parse(line.slice(6)));
    }
  }
}

const LANGS: Record<string, string> = {
  js: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript", py: "python", json: "json", html: "html",
  css: "css", scss: "scss", md: "markdown", yml: "yaml", yaml: "yaml", sh: "shell", sql: "sql", go: "go", rs: "rust",
  java: "java", rb: "ruby", php: "php", xml: "xml", toml: "ini",
};
export const langOf = (path: string) => LANGS[(path.split(".").pop() || "").toLowerCase()] || "plaintext";

export const extractVars = (template: string): string[] =>
  Array.from(new Set(Array.from(template.matchAll(/\{\{\s*([\w\u00C0-\u017F]+)\s*\}\}/g)).map((m) => m[1])));

export const renderTemplate = (template: string, vals: Record<string, string>) =>
  template.replace(/\{\{\s*([\w\u00C0-\u017F]+)\s*\}\}/g, (_, k) => vals[k] ?? "");
