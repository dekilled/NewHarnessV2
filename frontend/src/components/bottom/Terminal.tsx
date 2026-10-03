import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";

type Entry = { command: string; ok: boolean; denied: boolean; reason: string; stdout: string; stderr: string; exit_code: number | null; duration_ms: number };

const QUICK = ["ls -la", "git status", "cat README.md", "npm install", "git log --oneline"];

export const Terminal = ({ mobile = false }: { mobile?: boolean }) => {
  const { activeProject, settings } = useApp();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [cmd, setCmd] = useState("");
  const [hist, setHist] = useState<string[]>([]);
  const [hi, setHi] = useState(-1);
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setEntries([]);
  }, [activeProject?.id]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [entries]);

  const run = async () => {
    if (!cmd.trim() || !activeProject) return;
    setBusy(true);
    const c = cmd;
    setCmd("");
    setHist((h) => [c, ...h]);
    setHi(-1);
    try {
      const { data } = await api.post(`/projects/${activeProject.id}/terminal`, { command: c });
      setEntries((e) => [...e, data]);
    } catch (e) {
      setEntries((x) => [...x, { command: c, ok: false, denied: true, reason: errMsg(e), stdout: "", stderr: "", exit_code: null, duration_ms: 0 }]);
    } finally {
      setBusy(false);
    }
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") run();
    if (e.key === "ArrowUp" && hist.length) {
      const n = Math.min(hi + 1, hist.length - 1);
      setHi(n);
      setCmd(hist[n]);
    }
    if (e.key === "ArrowDown") {
      const n = hi - 1;
      setHi(n);
      setCmd(n >= 0 ? hist[n] : "");
    }
  };

  return (
    <div className="h-full flex flex-col font-mono text-[12px]" data-testid="terminal-panel">
      <div className="flex-1 overflow-y-auto thin-scroll px-3 py-2 space-y-2">
        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          perfil <span className={`uppercase ${settings?.sandbox_profile === "build" ? "text-amber-300" : "text-emerald-300"}`} data-testid="terminal-profile">{settings?.sandbox_profile || "safe"}</span> ·{" "}
          {settings?.sandbox_profile === "build" ? "leitura + build (npm/yarn/python/pip em .venv) · timeout 300s" : "somente leitura · sem escrita"} · sem operadores de shell · cwd: {activeProject?.folder}/
        </div>
        {entries.map((e, i) => (
          <div key={i} data-testid={`terminal-entry-${i}`}>
            <div className="text-slate-300"><span className="text-emerald-400">❯</span> {e.command}</div>
            {e.denied ? (
              <div className="text-rose-300" data-testid={`terminal-denied-${i}`}>✕ negado: {e.reason}</div>
            ) : (
              <>
                {e.stdout && <pre className="text-slate-400 whitespace-pre-wrap">{e.stdout}</pre>}
                {e.stderr && <pre className="text-amber-300/80 whitespace-pre-wrap">{e.stderr}</pre>}
                <div className="text-[10.5px] text-slate-600">exit {e.exit_code} · {e.duration_ms}ms {e.reason}</div>
              </>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>
      {mobile && (
        <div className="flex gap-1.5 overflow-x-auto px-2 py-1.5 border-t border-slate-800 shrink-0" data-testid="terminal-shortcut-bar">
          <button data-testid="terminal-shortcut-history" onClick={() => hist.length && (setHi(Math.min(hi + 1, hist.length - 1)), setCmd(hist[Math.min(hi + 1, hist.length - 1)]))} className="shrink-0 h-9 px-3 rounded-lg bg-slate-800 text-slate-200">↑</button>
          <button data-testid="terminal-shortcut-clear" onClick={() => { setEntries([]); setCmd(""); }} className="shrink-0 h-9 px-3 rounded-lg bg-slate-800 text-slate-200">limpar</button>
          {QUICK.map((q) => <button key={q} onClick={() => setCmd(q)} className="shrink-0 h-9 px-3 rounded-lg border border-slate-700 text-slate-300">{q}</button>)}
        </div>
      )}
      <div className={`flex items-center gap-2 border-t border-slate-800 px-3 ${mobile ? "py-2.5" : "py-1.5"}`}>
        <span className="text-emerald-400">❯</span>
        <input
          data-testid="terminal-input"
          value={cmd}
          disabled={busy}
          onChange={(e) => setCmd(e.target.value)}
          onKeyDown={onKey}
          placeholder={settings?.sandbox_profile === "build" ? "npm install · python3 -m venv .venv · .venv/bin/pip install flask" : "ls -la · cat README.md · grep -rn TODO . · git status"}
          autoCapitalize="off"
          autoCorrect="off"
          enterKeyHint="send"
          className={`flex-1 bg-transparent text-slate-100 placeholder:text-slate-600 focus:outline-none ${mobile ? "text-base" : ""}`}
        />
      </div>
    </div>
  );
};
