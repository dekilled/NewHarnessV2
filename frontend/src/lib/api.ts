import axios from "axios";

// Without REACT_APP_BACKEND_URL: the dev server (port 3000) talks to the backend on port 8001 of the same
// host; a production build served by the backend itself (e.g. the Android app) uses its own origin.
const BACKEND_URL = process.env.REACT_APP_BACKEND_URL
  || (window.location.port === "3000" ? `${window.location.protocol}//${window.location.hostname}:8001` : window.location.origin);
export const API = `${BACKEND_URL}/api`;
export const api = axios.create({ baseURL: API, withCredentials: true });

const ACCESS_KEY = "harness_access";
const REFRESH_KEY = "harness_refresh";
export const getAccessToken = () => localStorage.getItem(ACCESS_KEY);
export const setTokens = (access: string, refresh?: string) => {
  localStorage.setItem(ACCESS_KEY, access);
  if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
};
export const clearTokens = () => { localStorage.removeItem(ACCESS_KEY); localStorage.removeItem(REFRESH_KEY); };
export const authHeader = (): Record<string, string> => {
  const t = getAccessToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
};

api.interceptors.request.use((cfg) => {
  const t = getAccessToken();
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});

let refreshing: Promise<boolean> | null = null;
export const tryRefresh = () => {
  refreshing ??= axios
    .post(`${API}/auth/refresh`, { refresh_token: localStorage.getItem(REFRESH_KEY) }, { withCredentials: true })
    .then((r) => { setTokens(r.data.access_token); return true; }, () => false)
    .finally(() => { setTimeout(() => (refreshing = null), 0); });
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

// Images behind auth: <img src> cannot send the Bearer token, so they are fetched as blobs and shown
// through object URLs (cached per path for the page's lifetime).
const blobUrls = new Map<string, Promise<string>>();
export const authBlobUrl = (path: string) => {
  if (!blobUrls.has(path)) {
    const p = api.get(path, { responseType: "blob" }).then(({ data }) => URL.createObjectURL(data as Blob));
    p.catch(() => blobUrls.delete(path));
    blobUrls.set(path, p);
  }
  return blobUrls.get(path)!;
};
export const forgetBlobUrl = (path: string) => blobUrls.delete(path);

export type AttachmentMeta = { id: string; mime: string; name: string; size: number; type: "image" | "text" | "pdf" };

// Attachment metadata (is it an image or a document?), cached for the page's lifetime.
const metas = new Map<string, Promise<AttachmentMeta>>();
export const attachmentMeta = (id: string) => {
  if (!metas.has(id)) {
    const p = api.get(`/attachments/${id}/meta`).then(({ data }) => data as AttachmentMeta);
    p.catch(() => metas.delete(id));
    metas.set(id, p);
  }
  return metas.get(id)!;
};

export const uploadAttachment = async (file: File) => {
  const form = new FormData();
  form.append("file", file);
  const { data } = await api.post("/attachments", form);
  metas.set(data.id, Promise.resolve(data));
  return data as AttachmentMeta;
};

export const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${Math.round(n / 1024)} KB` : `${(n / (1 << 20)).toFixed(1)} MB`);

export const errMsg = (e: any): string => {
  const d = e?.response?.data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((x) => x?.msg || JSON.stringify(x)).join(" ");
  return e?.message || "Erro inesperado";
};

export type StreamEvent = { type: "meta" | "delta" | "error" | "done" | "calling" | "tool_start" | "tool_confirm" | "tool_client" | "tool_end" | "tool_progress" | "app_open" | "rewrite" | "moved"; [k: string]: any };

export async function streamChat(sid: string, body: object, onEvent: (ev: StreamEvent) => void, signal?: AbortSignal) {
  return readStream(() => fetch(`${API}/sessions/${sid}/chat`, {
    method: "POST",
    signal,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...authHeader() },
    body: JSON.stringify(body),
  }), onEvent);
}

/** The answer being made right now in a conversation, from its start (the page came back: screen off, reload,
 *  another conversation in between). false: there is none. */
export const followLive = (sid: string, onEvent: (ev: StreamEvent) => void, signal?: AbortSignal) =>
  readStream(() => fetch(`${API}/sessions/${sid}/live`, { signal, credentials: "include", headers: authHeader() }), onEvent);

async function readStream(send: () => Promise<Response>, onEvent: (ev: StreamEvent) => void): Promise<boolean> {
  let res = await send();
  if (res.status === 401 && (await tryRefresh())) res = await send();
  if (res.status === 401) window.dispatchEvent(new Event("harness:unauthorized"));
  if (res.status === 204) return false;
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
      if (!line.startsWith("data: ")) continue;
      const ev: StreamEvent = JSON.parse(line.slice(6));
      if (ev.type === "app_open") window.dispatchEvent(new CustomEvent("harness:app-open", { detail: ev })); // AppEye.tsx
      else onEvent(ev);
    }
  }
  return true;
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

/** Starts a download from a short-lived /api/dl/... link (works in browsers and, through the native
 * download handler, in the Android app). */
export const startDownload = (url: string, name: string) => {
  const a = document.createElement("a");
  a.href = `${BACKEND_URL}${url}`;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
};

export const downloadAttachment = async (id: string, name: string) => {
  const { data } = await api.get(`/attachments/${id}/download-token`);
  startDownload(data.url, name);
};
