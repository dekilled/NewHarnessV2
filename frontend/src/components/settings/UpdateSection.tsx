import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, DownloadCloud, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, errMsg } from "@/lib/api";
import { DESKTOP, onNativeMessage, runNativeAction } from "@/lib/nativeApp";

// Android app and PC app: "Atualizar" — a newer build from GitHub, downloaded and installed by the app
// itself (backend app_update.py + AppUpdater.kt), with the real reason when Android refuses.
type Job = { state: "idle" | "downloading" | "extracting" | "ready" | "error"; run: number | null; progress: number; error: string; file: string | null };
type Info = {
  current: { run: number | null; sha: string | null; build: string; repo: string | null; branch: string | null };
  available: boolean; latest: { run: number; sha: string; size_mb: number; created_at: string } | null;
  changes: string[]; free_mb: number | null; reason?: string; job: Job;
};

export const UpdateSection = () => {
  const [info, setInfo] = useState<Info | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [job, setJob] = useState<Job | null>(null);
  const [native, setNative] = useState<{ state: string; message: string } | null>(null);
  const [showChanges, setShowChanges] = useState(false);
  const installed = useRef<string | null>(null);

  const check = useCallback(async () => {
    setChecking(true);
    setError("");
    try {
      const { data } = await api.get<Info>("/app-update");
      setInfo(data);
      setJob(data.job);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setChecking(false);
    }
  }, []);
  useEffect(() => {
    check();
    return onNativeMessage((m) => {
      if (m.type === "update") setNative({ state: m.state, message: m.message });
    });
  }, [check]);

  const install = (file: string) => {
    installed.current = file;
    setNative({ state: "installing", message: "" });
    if (DESKTOP) {
      // The PC app replaces itself and opens again (desktop/main.js).
      DESKTOP.installUpdate(file).catch((e: Error) => setNative({ state: "error", message: e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") }));
      return;
    }
    runNativeAction(`update-install:${JSON.stringify({ file })}`);
  };

  // While downloading: follow the progress; when ready, hand it to Android once.
  useEffect(() => {
    if (!job || (job.state !== "downloading" && job.state !== "extracting")) {
      if (job?.state === "ready" && job.file && installed.current !== job.file) install(job.file);
      return;
    }
    const t = setInterval(() => api.get<Job>("/app-update/status").then(({ data }) => setJob(data)).catch(() => {}), 1000);
    return () => clearInterval(t);
  }, [job]);

  const download = async () => {
    setError("");
    setNative(null);
    try {
      const { data } = await api.post<Job>("/app-update/download");
      setJob(data);
    } catch (e) {
      setError(errMsg(e));
    }
  };
  const discard = async () => {
    const { data } = await api.post<Job>("/app-update/clear");
    setJob(data);
    setNative(null);
    installed.current = null;
  };

  const busy = job?.state === "downloading" || job?.state === "extracting";
  return (
    <div className="space-y-3 border-t border-slate-800 pt-6" data-testid="app-update">
      <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2"><DownloadCloud className="w-4 h-4 text-indigo-300" /> Atualizar o app</h3>
      <div className="flex items-center gap-2 text-sm text-slate-400">
        <span className="flex-1">Versão instalada: <b className="text-slate-200">{info?.current.run != null ? `#${info.current.run}` : info?.current.build ?? "…"}</b>{info?.current.sha ? ` · ${info.current.sha}` : ""}</span>
        <Button size="sm" variant="ghost" onClick={check} disabled={checking || busy} className="text-indigo-300" data-testid="update-check">
          {checking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} <span className="ml-1">Procurar</span>
        </Button>
      </div>
      {error && <p className="text-xs text-rose-300" data-testid="update-error">{error}</p>}
      {info?.reason && <p className="text-xs text-slate-500">{info.reason}</p>}
      {info && !info.reason && !info.available && !busy && job?.state !== "ready" && !error && <p className="text-xs text-emerald-300" data-testid="update-latest">Você está na versão mais nova.</p>}

      {info?.available && info.latest && (
        <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/5 p-3 space-y-2 text-sm" data-testid="update-available">
          <div className="flex items-center gap-2">
            <span className="flex-1 text-slate-100">Nova versão <b>#{info.latest.run}</b> · {info.latest.size_mb} MB</span>
            {!busy && job?.state !== "ready" && (
              <Button size="sm" onClick={download} className="bg-indigo-600 hover:bg-indigo-500 text-white" data-testid="update-download">Baixar e instalar</Button>
            )}
          </div>
          {!!info.changes.length && (
            <div>
              <button onClick={() => setShowChanges(!showChanges)} className="text-xs text-indigo-300 inline-flex items-center gap-1">
                <ChevronDown className={`w-3 h-3 transition-transform ${showChanges ? "rotate-180" : ""}`} /> O que mudou ({info.changes.length})
              </button>
              {showChanges && (
                <ul className="mt-1.5 space-y-1 text-xs text-slate-400 list-disc pl-4 max-h-56 overflow-y-auto thin-scroll" data-testid="update-changes">
                  {info.changes.map((c, i) => <li key={i}>{c}</li>)}
                </ul>
              )}
            </div>
          )}
          {info.free_mb != null && <p className="text-[11px] text-slate-500">Espaço livre: {(info.free_mb / 1024).toFixed(1)} GB</p>}
        </div>
      )}

      {busy && (
        <div className="space-y-1" data-testid="update-progress">
          <div className="h-1.5 rounded bg-slate-800 overflow-hidden"><div className="h-full bg-indigo-500 transition-[width]" style={{ width: `${job?.progress ?? 0}%` }} /></div>
          <p className="text-xs text-slate-400">{job?.state === "extracting" ? "Preparando o instalador…" : `Baixando… ${job?.progress ?? 0}%`}</p>
        </div>
      )}
      {job?.state === "error" && (
        <div className="flex items-center gap-2 text-xs text-rose-300">
          <span className="flex-1">Download falhou: {job.error}</span>
          <Button size="sm" variant="ghost" onClick={download} className="text-indigo-300">Tentar de novo</Button>
        </div>
      )}
      {job?.state === "ready" && job.file && (
        <div className="space-y-2" data-testid="update-ready">
          {native?.state === "installing" && <p className="text-xs text-slate-300 flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Instalando…</p>}
          {native?.state === "confirm" && <p className="text-xs text-amber-200">{native.message}</p>}
          {native?.state === "done" && <p className="text-xs text-emerald-300">{native.message}</p>}
          {(native?.state === "error" || native?.state === "permission") && (
            <p className={`text-xs ${native.state === "error" ? "text-rose-300" : "text-amber-200"}`} data-testid="update-native-message">{native.message}</p>
          )}
          {(!native || native.state === "error" || native.state === "permission") && (
            <div className="flex gap-2">
              <Button size="sm" onClick={() => install(job.file!)} className="bg-indigo-600 hover:bg-indigo-500 text-white" data-testid="update-install">Instalar</Button>
              <Button size="sm" variant="ghost" onClick={discard} className="text-slate-400">Descartar</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
