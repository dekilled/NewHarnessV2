import { useEffect, useRef, useState } from "react";
import { Square, RotateCw } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import type { AppProcess } from "@/lib/types";

type Line = { n: number; t: string; line: string; error: boolean };

export const STATUS_CLS: Record<string, string> = {
  running: "text-emerald-300", starting: "text-amber-300", exited: "text-slate-400", crashed: "text-rose-300", stopped: "text-slate-500",
};

export const useProcessControls = () => {
  const { refreshProcesses } = useApp();
  const call = async (p: AppProcess, op: "stop" | "restart") => {
    try {
      await api.post(`/processes/${p.id}/${op}`);
      toast.success(op === "stop" ? "Processo parado" : "Processo reiniciado");
    } catch (e) {
      toast.error(errMsg(e));
    }
    refreshProcesses();
  };
  return call;
};

export const ProcessLogs = () => {
  const { processes } = useApp();
  const [sel, setSel] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const last = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const control = useProcessControls();
  const current = processes.find((p) => p.id === sel) || processes[0];

  useEffect(() => {
    setLines([]);
    last.current = 0;
    if (!current) return;
    let alive = true;
    const tick = async () => {
      try {
        const { data } = await api.get(`/processes/${current.id}/logs`, { params: { since: last.current } });
        if (!alive || !data.lines.length) return;
        last.current = data.lines[data.lines.length - 1].n;
        setLines((l) => [...l, ...data.lines].slice(-3000));
      } catch {}
    };
    tick();
    const t = setInterval(tick, 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [lines]);

  if (!processes.length) return <div className="p-4 text-xs text-slate-500" data-testid="process-logs-empty">Nenhum app iniciado. Use o Preview (modo Workspace) ou aprove uma ação RUN — requer perfil Build.</div>;

  const shown = onlyErrors ? lines.filter((l) => l.error) : lines;
  return (
    <div className="h-full flex" data-testid="process-logs">
      <div className="w-64 shrink-0 border-r border-slate-800 overflow-y-auto thin-scroll">
        {processes.map((p) => (
          <button key={p.id} data-testid={`process-item-${p.id}`} onClick={() => setSel(p.id)} className={`w-full text-left px-3 py-2 border-b border-slate-800/60 text-xs transition-colors ${current?.id === p.id ? "bg-slate-800/60" : "hover:bg-slate-800/30"}`}>
            <div className="font-mono text-slate-200 truncate">{p.command}</div>
            <div className="flex gap-2 mt-0.5 text-[10.5px]">
              <span className={STATUS_CLS[p.status]}>{p.status}</span>
              <span className="text-slate-500">:{p.port}</span>
              {p.errors > 0 && <span className="text-rose-300">{p.errors} erros</span>}
            </div>
          </button>
        ))}
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex items-center gap-2 px-3 py-1 border-b border-slate-800 text-[11px]">
          <label className="flex items-center gap-1 text-slate-400 cursor-pointer">
            <input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} className="accent-rose-500" data-testid="process-only-errors" /> só erros
          </label>
          {current && (current.status === "running" || current.status === "starting") && (
            <div className="ml-auto flex gap-1.5">
              <button data-testid="process-restart-btn" onClick={() => control(current, "restart")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 text-slate-300 hover:bg-slate-800"><RotateCw className="w-3 h-3" /> reiniciar</button>
              <button data-testid="process-stop-btn" onClick={() => control(current, "stop")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-700/50 text-rose-200 hover:bg-rose-900/40"><Square className="w-3 h-3" /> parar</button>
            </div>
          )}
        </div>
        <div className="flex-1 overflow-y-auto thin-scroll px-3 py-2 font-mono text-[11.5px]" data-testid="process-log-lines">
          {shown.map((l) => (
            <div key={l.n} className={l.error ? "text-rose-300" : l.t === "sys" ? "text-indigo-300" : "text-slate-400"}>{l.line}</div>
          ))}
          <div ref={endRef} />
        </div>
      </div>
    </div>
  );
};
