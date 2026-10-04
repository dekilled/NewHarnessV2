import { useEffect, useState } from "react";
import { Lock, ShieldCheck, Smartphone, Wrench, Monitor } from "lucide-react";
import { TOOL_ICONS } from "@/components/chat/ToolTrail";
import { ToolsDiagnostics } from "./ToolsDiagnostics";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";

type Profile = { key: string; label: string; description: string; enabled: boolean; network: boolean; timeout: number; commands: string[];
  shell?: { backend: "docker" | "bwrap" | null; image: string | null; text: string } };

export const SandboxSection = () => {
  const { settings, refreshConfig } = useApp();
  const choose = async (key: string) => {
    try {
      await api.put("/settings", { sandbox_profile: key });
      toast.success(`Perfil ${key} ativado`);
      refreshConfig();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const [profiles, setProfiles] = useState<Profile[]>([]);
  useEffect(() => {
    api.get("/sandbox/profiles").then(({ data }) => setProfiles(data));
  }, []);

  return (
    <div className="space-y-3" data-testid="sandbox-section">
      {profiles.map((p) => {
        const active = settings?.sandbox_profile === p.key;
        return (
          <div key={p.key} onClick={() => p.enabled && !active && choose(p.key)} className={`border rounded-lg p-4 transition-colors ${p.enabled && !active ? "cursor-pointer hover:border-slate-600" : ""} ${active ? "border-emerald-500/50 bg-emerald-500/5" : "border-slate-800 bg-slate-900/40"} ${p.enabled ? "" : "opacity-60"}`} data-testid={`sandbox-profile-${p.key}`}>
            <div className="flex items-center gap-2">
              {p.enabled ? <ShieldCheck className="w-4 h-4 text-emerald-400" /> : <Lock className="w-4 h-4 text-slate-500" />}
              <span className="font-display font-bold text-slate-100">{p.label}</span>
              {active && <span className="text-[10px] uppercase tracking-wider text-emerald-300">ativo</span>}
              {!p.enabled && <span className="text-[10px] uppercase tracking-wider text-slate-500">em breve</span>}
              {p.enabled && !active && <span className="text-[10px] uppercase tracking-wider text-indigo-300" data-testid={`sandbox-activate-${p.key}`}>clique para ativar</span>}
              <span className="ml-auto text-[11px] font-mono text-slate-500">rede: {p.network ? "liberada" : "não usada"} · timeout {p.timeout}s</span>
            </div>
            <p className="text-xs text-slate-400 mt-1.5">{p.description}</p>
            {p.shell && (
              <p className={`text-xs mt-2 rounded-md border px-2.5 py-1.5 ${p.shell.backend ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-200" : "border-slate-700 text-slate-400"}`} data-testid="full-shell-status">
                <b>Terminal{p.shell.backend ? ` isolado (${p.shell.backend === "docker" ? "Docker" : "bubblewrap"})` : ""}:</b> {p.shell.text}
              </p>
            )}
            {!!p.commands.length && !p.shell?.backend && (
              <div className="flex flex-wrap gap-1 mt-2">
                {p.commands.map((c) => <code key={c} className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300">{c}</code>)}
              </div>
            )}
          </div>
        );
      })}
      <ToolsPanel full={settings?.sandbox_profile === "full"} />
      <ToolsDiagnostics />
      <p className="text-xs text-slate-500 leading-relaxed">Sempre bloqueado: operadores de shell, caminhos fora da pasta do projeto, rm/sudo/curl/wget/chmod, git de escrita, find -exec/-delete. Safe: CPU 10s, memória 512MB, sem escrita. Build: scripts de instalação npm/yarn desativados, pip só wheels e só em .venv, arquivos até 500MB, HOME isolado, apps em portas 4100-4199 (máx. 3, 1h). Observação: neste host a rede não é isolada por namespace — o perfil Safe não a usa porque só permite comandos de leitura.</p>
    </div>
  );
};

type ToolInfo = { name: string; label: string; description: string; risk: "read" | "act"; default: "auto" | "ask" | "off"; where: "server" | "android" | "pc" };
const PERMS = [["auto", "Automático"], ["ask", "Perguntar"], ["off", "Desligada"]] as const;
const PROTOCOLS = [
  ["auto", "Automático", "Usa as tools nativas do provider; se o modelo não aceitar, troca sozinho para o protocolo de texto."],
  ["native", "Nativo", "Sempre tools nativas (falha se o modelo não suportar)."],
  ["text", "Texto", "A Lumna pede ferramentas escrevendo um bloco no texto. Funciona com qualquer modelo."],
] as const;

/** Lumna's tools in the Full profile: how they are offered to the model, and each one's permission. */
const ToolsPanel = ({ full }: { full: boolean }) => {
  const { settings, refreshConfig } = useApp();
  const [tools, setTools] = useState<ToolInfo[]>([]);
  useEffect(() => {
    api.get("/tools").then(({ data }) => setTools(data)).catch(() => {});
  }, []);
  if (!settings) return null;
  const cfg = settings.tools;
  const save = async (patch: Partial<typeof cfg>) => {
    try {
      await api.put("/settings", { tools: { ...cfg, ...patch } });
      refreshConfig();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  return (
    <div className={`border rounded-lg p-4 space-y-4 ${full ? "border-indigo-500/40 bg-indigo-500/5" : "border-slate-800 bg-slate-900/40"}`} data-testid="tools-panel">
      <div>
        <div className="flex items-center gap-2">
          <Wrench className="w-4 h-4 text-indigo-300" />
          <span className="font-display font-bold text-slate-100">Ferramentas da Lumna</span>
          <span className={`text-[10px] uppercase tracking-wider ${full ? "text-emerald-300" : "text-slate-500"}`}>{full ? "ativas" : "ativas só no perfil Full"}</span>
        </div>
        <p className="text-xs text-slate-400 mt-1.5">No perfil Full a Lumna decide sozinha quando usar cada ferramenta. Tudo que vem da internet chega a ela como conteúdo não confiável.</p>
      </div>
      <div className="space-y-2">
        {tools.map((t) => {
          const Icon = TOOL_ICONS[t.name] ?? Wrench;
          const value = cfg.permissions[t.name] ?? t.default;
          return (
            <div key={t.name} className="flex flex-col sm:flex-row sm:items-center gap-2" data-testid={`tool-perm-${t.name}`}>
              <div className="flex items-start gap-2 flex-1 min-w-0">
                <Icon className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm text-slate-200 flex items-center gap-1.5">
                    {t.label}
                    {t.where === "android" && <span className="inline-flex items-center gap-0.5 text-[10px] uppercase tracking-wider text-emerald-300/80"><Smartphone className="w-3 h-3" /> celular</span>}
                    {t.where === "pc" && <span className="inline-flex items-center gap-0.5 text-[10px] uppercase tracking-wider text-sky-300/80"><Monitor className="w-3 h-3" /> computador</span>}
                  </div>
                  <div className="text-[11px] text-slate-500 leading-snug">{t.description}</div>
                </div>
              </div>
              <div className="flex rounded-md border border-slate-700 overflow-hidden shrink-0 self-start sm:self-center">
                {PERMS.map(([k, label]) => (
                  <button key={k} data-testid={`tool-perm-${t.name}-${k}`} onClick={() => value !== k && save({ permissions: { ...cfg.permissions, [t.name]: k } })}
                    className={`px-2.5 h-8 text-xs transition-colors ${value === k ? (k === "off" ? "bg-slate-700 text-slate-100" : "bg-indigo-600 text-white") : "text-slate-400 hover:bg-slate-800"}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div>
        <div className="text-xs text-slate-300 mb-1.5">Como oferecer as ferramentas ao modelo</div>
        <div className="grid sm:grid-cols-3 gap-2">
          {PROTOCOLS.map(([k, label, desc]) => (
            <button key={k} data-testid={`tools-protocol-${k}`} onClick={() => cfg.protocol !== k && save({ protocol: k })}
              className={`text-left rounded-md border px-3 py-2 transition-colors ${cfg.protocol === k ? "border-indigo-500/60 bg-indigo-500/10" : "border-slate-800 hover:border-slate-600"}`}>
              <div className="text-xs font-medium text-slate-200">{label}</div>
              <div className="text-[11px] text-slate-500 leading-snug mt-0.5">{desc}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
