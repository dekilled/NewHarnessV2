import { useEffect, useState } from "react";
import { Lock, ShieldCheck } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";

type Profile = { key: string; label: string; description: string; enabled: boolean; network: boolean; timeout: number; commands: string[] };

export const SandboxSection = () => {
  const { settings } = useApp();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  useEffect(() => {
    api.get("/sandbox/profiles").then(({ data }) => setProfiles(data));
  }, []);

  return (
    <div className="space-y-3" data-testid="sandbox-section">
      {profiles.map((p) => {
        const active = settings?.sandbox_profile === p.key;
        return (
          <div key={p.key} className={`border rounded-lg p-4 ${active ? "border-emerald-500/50 bg-emerald-500/5" : "border-slate-800 bg-slate-900/40"} ${p.enabled ? "" : "opacity-60"}`} data-testid={`sandbox-profile-${p.key}`}>
            <div className="flex items-center gap-2">
              {p.enabled ? <ShieldCheck className="w-4 h-4 text-emerald-400" /> : <Lock className="w-4 h-4 text-slate-500" />}
              <span className="font-display font-bold text-slate-100">{p.label}</span>
              {active && <span className="text-[10px] uppercase tracking-wider text-emerald-300">ativo</span>}
              {!p.enabled && <span className="text-[10px] uppercase tracking-wider text-slate-500">em breve</span>}
              <span className="ml-auto text-[11px] font-mono text-slate-500">rede: {p.network ? "sim" : "não"} · timeout {p.timeout}s</span>
            </div>
            <p className="text-xs text-slate-400 mt-1.5">{p.description}</p>
            {!!p.commands.length && (
              <div className="flex flex-wrap gap-1 mt-2">
                {p.commands.map((c) => <code key={c} className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300">{c}</code>)}
              </div>
            )}
          </div>
        );
      })}
      <p className="text-xs text-slate-500">Sempre bloqueado: operadores de shell, caminhos fora da pasta do projeto, rm/sudo/curl/wget/chmod, git de escrita, find -exec/-delete. Limites: CPU 10s, memória 512MB, sem escrita em disco.</p>
    </div>
  );
};
