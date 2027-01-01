// "Abrir o app": what she built, on the whole screen, to be used. The button comes with her answer, and only
// when she opened the app and it worked (backend routes_chat._opened). If it breaks in his hands, one tap sends her the error.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Loader2, Play, RefreshCw, Square, X } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { appFrame } from "@/lib/appView";
import type { AppProcess, Message } from "@/lib/types";

const alive = (p?: AppProcess) => !!p && (p.status === "running" || p.status === "starting");

export const AppButton = ({ app }: { app: NonNullable<Message["app"]> }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} data-testid="open-app-btn"
        className="mt-3 inline-flex items-center gap-2 h-11 px-5 rounded-full bg-brand2-600 hover:bg-brand2-500 text-white text-[13.5px] font-medium transition-colors">
        <Play className="w-4 h-4" /> Abrir o app
      </button>
      {open && <AppScreen app={app} onClose={() => setOpen(false)} />}
    </>
  );
};

export const AppScreen = ({ app, onClose }: { app: NonNullable<Message["app"]>; onClose: () => void }) => {
  const { setQueuedPrompt, refreshProcesses } = useApp();
  const [proc, setProc] = useState<AppProcess | null>(null);
  const [token, setToken] = useState("");
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState("");
  const [key, setKey] = useState(0);
  const seen = useRef<number | null>(null); // the errors it already had when he opened it
  const [errors, setErrors] = useState<string[]>([]);
  const closing = useRef(onClose);
  closing.current = onClose;

  // The phone's back button closes it (Android goes back in the page's history).
  useEffect(() => {
    window.history.pushState({ ...window.history.state, app: app.id }, "");
    const back = () => { if (window.history.state?.app !== app.id) closing.current(); };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [app.id]);
  const close = () => {
    onClose();
    if (window.history.state?.app === app.id) window.history.back();
  };

  const load = useCallback(async () => {
    const { data } = await api.get<AppProcess[]>(`/projects/${app.project_id}/processes`);
    return data.find((p) => p.kind === "app" && alive(p));
  }, [app.project_id]);

  // The same app if it is still up (it stops by itself after an hour); otherwise it goes up again.
  useEffect(() => {
    let here = true;
    (async () => {
      try {
        const [tk, up] = await Promise.all([api.get(`/projects/${app.project_id}/preview-token`), load()]);
        const p = up ?? (await api.post<AppProcess>(`/projects/${app.project_id}/processes`, { command: app.command, folder: app.folder })).data;
        if (!here) return;
        setToken(tk.data.token);
        setProc(p);
        refreshProcesses();
      } catch (e) {
        if (here) setFailed(errMsg(e));
      }
    })();
    return () => { here = false; };
  }, [app, load, refreshProcesses]);

  const id = proc?.id;
  useEffect(() => {
    if (!id) return;
    let here = true;
    let t: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        if (!ready) {
          const { data } = await api.get(`/processes/${id}/health`);
          if (here && data.status && typeof data.status === "number") setReady(true);
        }
        const { data } = await api.get<AppProcess[]>(`/projects/${app.project_id}/processes`);
        const p = data.find((x) => x.id === id);
        if (!here || !p) return;
        if (!alive(p)) return setFailed(p.status === "stopped" ? "O app foi parado." : `O app parou com erro (código ${p.exit_code}).`);
        if (seen.current === null) seen.current = p.page_total ?? 0;
        const fresh = (p.page_total ?? 0) - seen.current;
        setErrors(fresh > 0 ? (p.page_errors ?? []).slice(-fresh) : []);
      } catch {
        /* the next one tells */
      } finally {
        if (here) t = setTimeout(check, ready ? 2500 : 1000);
      }
    };
    check();
    return () => {
      here = false;
      clearTimeout(t);
    };
  }, [id, ready, app.project_id]);

  const askFix = () => {
    const what = errors.length ? `O app deu erro enquanto eu usava: ${errors[errors.length - 1].split("\n")[0].slice(0, 200)}. Conserta e confere.` : `${failed} Vê o que aconteceu, conserta e confere.`;
    setQueuedPrompt({ content: what, mode: "chat" });
    close();
  };
  const stop = async () => {
    if (!id) return close();
    await api.post(`/processes/${id}/stop`).catch((e) => toast.error(errMsg(e)));
    refreshProcesses();
    close();
  };
  const frame = proc && appFrame(proc, token);
  const bar = "w-11 h-11 grid place-items-center text-fg-muted hover:text-fg-strong shrink-0";
  return createPortal(
    <div className="fixed inset-0 z-[60] flex flex-col bg-tone-app pt-[env(safe-area-inset-top)]" role="dialog" aria-label="App aberto" data-testid="app-screen">
      <div className="flex items-center h-11 border-b border-line shrink-0">
        <button type="button" onClick={close} className={bar} aria-label="Fechar o app" data-testid="app-close"><X className="w-5 h-5" /></button>
        <span className="flex-1 min-w-0 truncate text-[12.5px] text-fg-subtle">{ready && !failed ? "rodando" : failed ? "parado" : "subindo…"}</span>
        <button type="button" onClick={() => { seen.current = null; setErrors([]); setKey((k) => k + 1); }} className={bar} aria-label="Recarregar" data-testid="app-reload"><RefreshCw className="w-[18px] h-[18px]" /></button>
        <button type="button" onClick={stop} className={bar} aria-label="Parar o app" data-testid="app-stop"><Square className="w-4 h-4" /></button>
      </div>
      {ready && frame && !failed ? (
        <iframe key={key} title="O app" src={frame.src} sandbox={frame.sandbox} className="flex-1 w-full border-0 bg-white" data-testid="app-frame" />
      ) : (
        <div className="flex-1 grid place-items-center px-6 text-center text-sm text-fg-muted">
          {failed || <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> O app está subindo…</span>}
        </div>
      )}
      {(errors.length > 0 || failed) && (
        <div className="flex items-center gap-2 px-3 py-2 border-t border-line text-[12.5px] shrink-0 pb-[max(0.5rem,env(safe-area-inset-bottom))]" data-testid="app-broke">
          <AlertTriangle className="w-4 h-4 text-danger-300 shrink-0" />
          <span className="flex-1 min-w-0 line-clamp-2 break-words text-fg-soft">{errors.length ? errors[errors.length - 1].split("\n")[0] : failed}</span>
          <button type="button" onClick={askFix} data-testid="app-fix-btn" className="shrink-0 h-9 px-3.5 rounded-full border border-line-strong text-fg hover:bg-surface-raised">Emma, conserta</button>
        </div>
      )}
    </div>,
    document.body,
  );
};
