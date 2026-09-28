import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Play, RefreshCw, RotateCw, Square } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { API, api, errMsg } from "@/lib/api";
import { STATUS_CLS, useProcessControls } from "@/components/bottom/ProcessLogs";

type Health = { ok: boolean; status: number | null; detail: string };

const RunBar = () => {
  const { activeProject, settings, liveProcess, refreshProcesses, setBottomTab } = useApp();
  const [cmd, setCmd] = useState("");
  const [sugs, setSugs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);
  const control = useProcessControls();
  const safe = settings?.sandbox_profile !== "build";

  useEffect(() => {
    if (!activeProject) return;
    api.get(`/projects/${activeProject.id}/run-suggestions`).then(({ data }) => {
      setSugs(data);
      setCmd((c) => c || data.find((s: string) => s.includes("{PORT}") || / (dev|start)$/.test(s)) || "");
    });
  }, [activeProject]);

  useEffect(() => {
    setHealth(null);
    if (!liveProcess) return;
    const check = () => api.get(`/processes/${liveProcess.id}/health`).then(({ data }) => setHealth(data)).catch(() => {});
    const first = setTimeout(check, 1200);
    const t = setInterval(check, 6000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [liveProcess]);

  const start = async () => {
    if (!activeProject || !cmd.trim()) return;
    setBusy(true);
    try {
      await api.post(`/projects/${activeProject.id}/processes`, { command: cmd });
      toast.success("App iniciando…");
      await refreshProcesses();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  if (liveProcess) {
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-slate-800 text-[11.5px]" data-testid="run-bar-live">
        <span className={`inline-flex items-center gap-1 ${STATUS_CLS[liveProcess.status]}`}><span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" /> {liveProcess.status}</span>
        <code className="font-mono text-slate-300 truncate max-w-[40%]">{liveProcess.command}</code>
        <span className="font-mono text-slate-500">:{liveProcess.port}</span>
        {health && (
          <span className={`inline-flex items-center gap-1 ${health.ok ? "text-emerald-300" : "text-rose-300"}`} data-testid="run-bar-health">
            {health.ok ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />} {health.detail}
          </span>
        )}
        {liveProcess.errors > 0 && (
          <button data-testid="run-bar-errors" onClick={() => setBottomTab("processes")} className="text-rose-300 underline">{liveProcess.errors} erros nos logs</button>
        )}
        <div className="ml-auto flex gap-1.5">
          <button data-testid="run-bar-restart-btn" onClick={() => control(liveProcess, "restart")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 text-slate-300 hover:bg-slate-800"><RotateCw className="w-3 h-3" /> reiniciar</button>
          <button data-testid="run-bar-stop-btn" onClick={() => control(liveProcess, "stop")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-700/50 text-rose-200 hover:bg-rose-900/40"><Square className="w-3 h-3" /> parar</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 px-3 py-1.5 border-b border-slate-800" data-testid="run-bar">
      <Play className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
      <input data-testid="run-command-input" list="run-sugs" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="comando do app — use {PORT}" className="flex-1 bg-transparent font-mono text-xs text-slate-200 focus:outline-none" />
      <datalist id="run-sugs">{sugs.map((s) => <option key={s} value={s} />)}</datalist>
      {safe ? (
        <span className="text-[11px] text-amber-300" data-testid="run-bar-safe-note">Ative o perfil Build em Config → Sandbox para rodar apps</span>
      ) : (
        <button data-testid="run-start-btn" disabled={busy || !cmd.trim()} onClick={start} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-xs disabled:opacity-40">
          {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />} Rodar app
        </button>
      )}
    </div>
  );
};

export const PreviewPane = () => {
  const { activeProject, actionsVersion, liveProcess } = useApp();
  const [source, setSource] = useState<"static" | "live">("static");
  const [path, setPath] = useState("index.html");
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

  if (!activeProject || !token) return null;
  const live = source === "live" && liveProcess;
  const src = live
    ? `${API}/px/${token}/${path === "index.html" ? "" : path}`
    : `${API}/pv/${token}/${path}?v=${key}-${actionsVersion}`;

  return (
    <div className="h-full flex flex-col" data-testid="preview-pane">
      <RunBar />
      <div className="h-9 flex items-center gap-2 px-3 border-b border-slate-800 shrink-0">
        <div className="flex rounded border border-slate-800 overflow-hidden text-[11px]">
          {(["static", "live"] as const).map((s) => (
            <button key={s} data-testid={`preview-source-${s}`} disabled={s === "live" && !liveProcess} onClick={() => setSource(s)} className={`px-2 py-0.5 transition-colors disabled:opacity-40 ${source === s ? "bg-cyan-500/15 text-cyan-300" : "text-slate-400"}`}>
              {s === "static" ? "Estático" : "App ao vivo"}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-slate-500 font-mono">/</span>
        <input data-testid="preview-path-input" value={path} onChange={(e) => setPath(e.target.value)} className="flex-1 bg-transparent font-mono text-xs text-slate-200 focus:outline-none" />
        <button data-testid="preview-reload-btn" onClick={() => setKey((k) => k + 1)} className="text-slate-400 hover:text-slate-100"><RefreshCw className="w-3.5 h-3.5" /></button>
        <a data-testid="preview-open-external" href={src} target="_blank" rel="noreferrer" className="text-slate-400 hover:text-slate-100"><ExternalLink className="w-3.5 h-3.5" /></a>
      </div>
      <iframe key={`${key}-${source}`} title="preview" src={src} sandbox="allow-scripts allow-forms" className="flex-1 w-full bg-white" data-testid="preview-iframe" />
    </div>
  );
};
