import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Play, RefreshCw, RotateCw, Square } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { API, api, errMsg } from "@/lib/api";
import { LogActions } from "@/components/bottom/LogActions";
import { STATUS_CLS, useProcessControls } from "@/components/bottom/ProcessLogs";

type Health = { ok: boolean; status: number | null; detail: string; port?: number };

const RunBar = ({ onHealth }: { onHealth: (h: Health | null) => void }) => {
  const { activeProject, settings, liveProcess, refreshProcesses, setBottomTab, processes } = useApp();
  const [cmd, setCmd] = useState("");
  const [sugs, setSugs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);
  const control = useProcessControls();
  // Build and Full run apps (Full is Build with more); only Safe, read-only, doesn't.
  const safe = settings?.sandbox_profile === "safe";
  // A Node project without node_modules: "Instalar e rodar" installs (a task), then starts the app.
  const [deps, setDeps] = useState<{ missing: boolean; install: string | null }>({ missing: false, install: null });
  const [installing, setInstalling] = useState<{ id: string; then: string | null } | null>(null);
  const install = installing && processes.find((p) => p.id === installing.id);

  useEffect(() => {
    if (!activeProject) return;
    api.get(`/projects/${activeProject.id}/run-suggestions`).then(({ data }) => {
      setSugs(data);
      setCmd((c) => c || data.find((s: string) => s.includes("{PORT}") || / (dev|start)$/.test(s)) || "");
    });
  }, [activeProject]);

  useEffect(() => {
    if (!activeProject) return;
    api.get(`/projects/${activeProject.id}/deps-status`).then(({ data }) => setDeps(data)).catch(() => {});
  }, [activeProject, processes.length, install?.status]);

  // The install ended: on success start the app it was for; on failure the crashed bar says so.
  useEffect(() => {
    if (!installing || !install || install.status === "running" || install.status === "starting") return;
    const then = installing.then;
    setInstalling(null);
    if (install.status === "exited" && then) launch(then);
    else if (install.status !== "exited") toast.error("A instalação das dependências falhou — veja o log");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [install?.status]);

  const installDeps = async (then: string | null) => {
    if (!activeProject || !deps.install) return;
    try {
      const { data } = await api.post(`/projects/${activeProject.id}/tasks`, { command: deps.install });
      setInstalling({ id: data.id, then });
      toast.message(`Instalando as dependências (${deps.install})…`);
      await refreshProcesses();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  useEffect(() => {
    setHealth(null);
    onHealth(null);
    if (!liveProcess) return;
    let t: ReturnType<typeof setTimeout>;
    let alive = true;
    // Every 2s until the app answers (dev servers are slow to boot on phones), then every 6s.
    const check = () =>
      api.get(`/processes/${liveProcess.id}/health`)
        .then(({ data }) => { if (alive) { setHealth(data); onHealth(data); } return data.ok; })
        .catch(() => false)
        .then((ok) => { if (alive) t = setTimeout(check, ok ? 6000 : 2000); });
    t = setTimeout(check, 1200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [liveProcess?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const launch = async (command: string) => {
    if (!activeProject || !command.trim()) return;
    setBusy(true);
    try {
      await api.post(`/projects/${activeProject.id}/processes`, { command });
      toast.success("App iniciando…");
      await refreshProcesses();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const start = () => (deps.missing ? installDeps(cmd) : launch(cmd));

  if (installing) {
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-line text-[11.5px]" data-testid="run-bar-installing">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-brand2-300" />
        <span className="text-fg-soft">Instalando as dependências</span>
        <code className="font-mono text-fg-subtle truncate">{deps.install}</code>
        {installing.then && <span className="text-fg-subtle hidden sm:inline">· depois roda o app</span>}
        <button onClick={() => setBottomTab("processes")} className="ml-auto text-fg-subtle underline">ver log</button>
      </div>
    );
  }

  if (liveProcess) {
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-line text-[11.5px]" data-testid="run-bar-live">
        <span className={`inline-flex items-center gap-1 ${STATUS_CLS[liveProcess.status]}`}><span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" /> {liveProcess.status}</span>
        <code className="font-mono text-fg-soft truncate max-w-[40%]">{liveProcess.command}</code>
        <span className="font-mono text-fg-subtle">:{health?.port ?? liveProcess.port}</span>
        {health && (
          <span className={`inline-flex items-center gap-1 ${health.ok ? "text-ok-300" : "text-danger-300"}`} data-testid="run-bar-health">
            {health.ok ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />} {health.detail}
          </span>
        )}
        {liveProcess.errors > 0 && (
          <button data-testid="run-bar-errors" onClick={() => setBottomTab("processes")} className="text-danger-300 underline">{liveProcess.errors} erros nos logs</button>
        )}
        <div className="ml-auto flex gap-1.5">
          <button data-testid="run-bar-restart-btn" onClick={() => control(liveProcess, "restart")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-line-strong text-fg-soft hover:bg-surface-raised"><RotateCw className="w-3 h-3" /> reiniciar</button>
          <button data-testid="run-bar-stop-btn" onClick={() => control(liveProcess, "stop")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-danger-700/50 text-danger-200 hover:bg-danger-900/40"><Square className="w-3 h-3" /> parar</button>
        </div>
      </div>
    );
  }

  // The last app stopped with an error: it leaves the bar, so say so here, with its log one tap away.
  const crashed = processes.find((p) => p.project_id === activeProject?.id);
  return (
    <>
    {crashed?.status === "crashed" && (
      <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-danger-900/50 bg-danger-950/30 text-[11.5px]" data-testid="run-bar-crashed">
        <AlertTriangle className="w-3.5 h-3.5 text-danger-300 shrink-0" />
        <span className="text-danger-200">O app parou com erro{crashed.exit_code !== null && crashed.exit_code !== undefined ? ` (código ${crashed.exit_code})` : ""}</span>
        <code className="font-mono text-fg-subtle truncate max-w-[40%]">{crashed.command}</code>
        <span className="ml-auto inline-flex gap-1.5">
          {deps.missing && (
            <button onClick={() => installDeps(crashed.kind === "task" ? null : crashed.command)} data-testid="run-bar-install-deps"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-brand2-500/50 text-brand2-200 hover:bg-brand2-500/10">Instalar dependências</button>
          )}
          <LogActions process={crashed} compact />
        </span>
      </div>
    )}
    <div className="flex items-center gap-2 px-3 py-1.5 border-b border-line" data-testid="run-bar">
      <Play className="w-3.5 h-3.5 text-brand2-400 shrink-0" />
      <input data-testid="run-command-input" list="run-sugs" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="comando do app — use {PORT}" className="flex-1 bg-transparent font-mono text-xs text-fg focus:outline-none" />
      <datalist id="run-sugs">{sugs.map((s) => <option key={s} value={s} />)}</datalist>
      {safe ? (
        <span className="text-[11px] text-warn-300" data-testid="run-bar-safe-note">Ative o perfil Build ou Full em Ajustes → Sandbox para rodar apps</span>
      ) : (
        <button data-testid="run-start-btn" disabled={busy || !cmd.trim()} onClick={start} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-brand2-600 hover:bg-brand2-500 text-white text-xs disabled:opacity-40">
          {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />} {deps.missing ? "Instalar e rodar" : "Rodar app"}
        </button>
      )}
    </div>
    </>
  );
};

// When the Harness itself runs on this device (Android app, PC offline), the preview loads the app
// straight from its port: dev servers such as Vite use absolute paths and a websocket that a path
// prefix proxy cannot carry. A different port is a different origin, so the app stays isolated
// from the Harness even with allow-same-origin (needed for module scripts and HMR).
const LOCAL_HARNESS = ["127.0.0.1", "localhost"].includes(window.location.hostname);

export const PreviewPane = () => {
  const { activeProject, actionsVersion, liveProcess, activeFile } = useApp();
  const [source, setSource] = useState<"static" | "live">("static");
  const [appHealth, setAppHealth] = useState<Health | null>(null);
  // Static preview follows the file open in the editor: an .html file shows itself, anything
  // else the nearest index.html of its folder (or above). The address bar still accepts any path.
  const [staticPath, setStaticPath] = useState("index.html");
  const [livePathInput, setLivePathInput] = useState("");
  const [key, setKey] = useState(0);

  const [token, setToken] = useState("");

  useEffect(() => {
    setSource(liveProcess ? "live" : "static");
  }, [liveProcess?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!activeProject) return;
    const load = () => api.get(`/projects/${activeProject.id}/preview-token`).then(({ data }) => setToken(data.token));
    load();
    const t = setInterval(load, 6 * 3600 * 1000);
    return () => clearInterval(t);
  }, [activeProject]);

  useEffect(() => {
    if (!activeProject) return;
    let cancelled = false;
    const pick = async () => {
      if (!activeFile) return "index.html";
      if (/\.html?$/i.test(activeFile)) return activeFile;
      const parts = activeFile.split("/").slice(0, -1);
      for (let i = parts.length; i >= 0; i--) {
        const candidate = [...parts.slice(0, i), "index.html"].join("/");
        try {
          await api.get(`/projects/${activeProject.id}/file`, { params: { path: candidate } });
          return candidate;
        } catch {}
      }
      return "index.html";
    };
    pick().then((p) => !cancelled && setStaticPath(p));
    return () => { cancelled = true; };
  }, [activeProject, activeFile]);

  if (!activeProject || !token) return null;
  const live = source === "live" && liveProcess;
  const appReady = !!appHealth?.ok;
  const appPort = appHealth?.port ?? liveProcess?.port;
  const path = source === "live" ? livePathInput : staticPath;
  const setPath = source === "live" ? setLivePathInput : setStaticPath;
  const livePath = livePathInput.replace(/^\/+/, "");
  const direct = !!live && LOCAL_HARNESS && String(appPort) !== window.location.port;
  const src = live
    ? direct ? `http://127.0.0.1:${appPort}/${livePath}` : `${API}/px/${token}/${livePath}`
    : `${API}/pv/${token}/${staticPath.replace(/^\/+/, "")}?v=${key}-${actionsVersion}`;

  return (
    <div className="h-full flex flex-col" data-testid="preview-pane">
      <RunBar onHealth={setAppHealth} />
      <div className="h-9 flex items-center gap-2 px-3 border-b border-line shrink-0">
        <div className="flex rounded border border-line overflow-hidden text-[11px]">
          {(["static", "live"] as const).map((s) => (
            <button key={s} data-testid={`preview-source-${s}`} disabled={s === "live" && !liveProcess} onClick={() => setSource(s)} className={`px-2 py-0.5 transition-colors disabled:opacity-40 ${source === s ? "bg-brand2-500/15 text-brand2-300" : "text-fg-muted"}`}>
              {s === "static" ? "Estático" : "App ao vivo"}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-fg-subtle font-mono">/</span>
        <input data-testid="preview-path-input" value={path} placeholder={source === "live" ? "(raiz do app)" : "index.html"} onChange={(e) => setPath(e.target.value)} className="flex-1 bg-transparent font-mono text-xs text-fg focus:outline-none" />
        <button data-testid="preview-reload-btn" onClick={() => setKey((k) => k + 1)} className="text-fg-muted hover:text-fg-strong"><RefreshCw className="w-3.5 h-3.5" /></button>
        <a data-testid="preview-open-external" href={src} target="_blank" rel="noreferrer" className="text-fg-muted hover:text-fg-strong"><ExternalLink className="w-3.5 h-3.5" /></a>
      </div>
      {live && !appReady ? (
        <div className="flex-1 grid place-items-center text-sm text-fg-muted" data-testid="preview-waiting">
          <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Aguardando o app responder na porta {appPort}…</span>
        </div>
      ) : (
        <iframe
          key={`${key}-${source}-${live ? appPort : ""}`}
          title="preview"
          src={src}
          sandbox={direct ? "allow-scripts allow-forms allow-same-origin allow-modals" : "allow-scripts allow-forms"}
          className="flex-1 w-full bg-white"
          data-testid="preview-iframe"
        />
      )}
    </div>
  );
};
