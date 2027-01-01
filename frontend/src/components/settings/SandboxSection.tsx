import { useEffect, useState } from "react";
import { Lock, ShieldCheck, Smartphone, Wrench, Monitor, ChevronDown, Globe } from "lucide-react";
import { TOOL_ICONS } from "@/components/chat/ToolTrail";
import { ToolsDiagnostics } from "./ToolsDiagnostics";
import { toast } from "@/components/ui/sonner";
import { IN_ANDROID_APP } from "@/lib/nativeApp";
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
          <div key={p.key} onClick={() => p.enabled && !active && choose(p.key)} className={`border rounded-lg p-4 transition-colors ${p.enabled && !active ? "cursor-pointer hover:border-line-bold" : ""} ${active ? "border-ok-500/50 bg-ok-500/5" : "border-line bg-surface/40"} ${p.enabled ? "" : "opacity-60"}`} data-testid={`sandbox-profile-${p.key}`}>
            <div className="flex flex-wrap items-center gap-x-2">
              {p.enabled ? <ShieldCheck className="w-4 h-4 text-ok-400" /> : <Lock className="w-4 h-4 text-fg-subtle" />}
              <span className="font-display font-bold text-fg-strong">{p.label}</span>
              {active && <span className="text-[10px] uppercase tracking-wider text-ok-300">ativo</span>}
              {!p.enabled && <span className="text-[10px] uppercase tracking-wider text-fg-subtle">em breve</span>}
              {p.enabled && !active && <span className="text-[10px] uppercase tracking-wider text-brand-300" data-testid={`sandbox-activate-${p.key}`}>clique para ativar</span>}
              <span className="basis-full sm:basis-auto sm:ml-auto text-[11px] font-mono text-fg-subtle">rede: {p.network ? "liberada" : "não usada"} · timeout {p.timeout}s</span>
            </div>
            <p className="text-xs text-fg-muted mt-1.5">{p.description}</p>
            {p.shell && (
              <p className={`text-xs mt-2 rounded-md border px-2.5 py-1.5 ${p.shell.backend ? "border-ok-500/30 bg-ok-500/5 text-ok-200" : "border-line-strong text-fg-muted"}`} data-testid="full-shell-status">
                <b>Terminal{p.shell.backend ? ` isolado (${p.shell.backend === "docker" ? "Docker" : "bubblewrap"})` : ""}:</b> {p.shell.text}
              </p>
            )}
            {!!p.commands.length && !p.shell?.backend && (
              <div className="flex flex-wrap gap-1 mt-2">
                {p.commands.map((c) => <code key={c} className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-surface-sunken border border-line text-fg-soft">{c}</code>)}
              </div>
            )}
          </div>
        );
      })}
      <ToolsPanel full={settings?.sandbox_profile === "full"} />
      <ToolsDiagnostics />
      <p className="text-xs text-fg-subtle leading-relaxed">Sempre bloqueado: operadores de shell, caminhos fora da pasta do projeto, rm/sudo/curl/wget/chmod, git de escrita, find -exec/-delete. Observar: CPU 10s, memória 512MB, sem escrita. Dupla: scripts de instalação npm/yarn desativados, pip só wheels e só em .venv, arquivos até 500MB, HOME isolado, apps em portas 4100-4199 (máx. 3, pelo tempo escolhido acima). Observação: neste host a rede não é isolada por namespace — o perfil Observar não a usa porque só permite comandos de leitura.</p>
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
// Grouped by where they run: only what works on this device is shown (the phone's tools exist only in
// the Android app; the computer's only when the backend runs directly on a PC).
const GROUPS = [
  { key: "any", label: "Em qualquer aparelho", where: ["server"], icon: Globe, color: "text-brand-300" },
  { key: "android", label: "Neste celular", where: ["android"], icon: Smartphone, color: "text-ok-300" },
  { key: "pc", label: "Neste computador", where: ["pc"], icon: Monitor, color: "text-sky-300" },
] as const;
const CLOSED_KEY = "lumna.tools.closed";

const ToolsPanel = ({ full }: { full: boolean }) => {
  const { settings, refreshConfig } = useApp();
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [closed, setClosed] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(CLOSED_KEY) || "[]"));
    } catch {
      return new Set();
    }
  });
  const toggle = (key: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      try {
        localStorage.setItem(CLOSED_KEY, JSON.stringify([...next]));
      } catch {
        /* remembered for this visit only */
      }
      return next;
    });
  const hasPc = tools.some((t) => t.where === "pc");
  const hiddenNote = [
    !IN_ANDROID_APP && tools.some((t) => t.where === "android") ? "As ferramentas do celular (abrir apps, lanterna, alarmes…) aparecem no app LUMNA do celular." : "",
    !hasPc ? (IN_ANDROID_APP ? "As do computador (desligar, abrir programas…) aparecem quando o LUMNA roda direto no PC." : "As do computador aparecem quando o LUMNA roda direto no PC (não num servidor ou container).") : "",
  ].filter(Boolean).join(" ");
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
    <div className={`border rounded-lg p-4 space-y-4 ${full ? "border-brand-500/40 bg-brand-500/5" : "border-line bg-surface/40"}`} data-testid="tools-panel">
      <div>
        <div className="flex items-center gap-2">
          <Wrench className="w-4 h-4 text-brand-300" />
          <span className="font-display font-bold text-fg-strong">Ferramentas da Lumna</span>
          <span className={`text-[10px] uppercase tracking-wider ${full ? "text-ok-300" : "text-fg-subtle"}`}>{full ? "ativas" : "só as de ler o projeto"}</span>
        </div>
        <p className="text-xs text-fg-muted mt-1.5">Ler e procurar no projeto funciona em todos os perfis; as outras, no Full. A Lumna decide sozinha quando usar cada ferramenta. Tudo que vem da internet chega a ela como conteúdo não confiável.</p>
      </div>
      <label className="flex items-center gap-3 text-xs text-fg-muted">
        <span className="flex-1">Passos por resposta num projeto: depois disso ela para e conta o que falta.</span>
        <input type="number" min={5} max={200} defaultValue={cfg.max_steps} data-testid="tools-max-steps"
          onBlur={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 5 && n <= 200) { if (n !== cfg.max_steps) save({ max_steps: n }); } else e.target.value = String(cfg.max_steps); }}
          className="w-20 rounded-md border border-line bg-surface-sunken px-2 py-1.5 text-sm text-fg text-right" />
      </label>
      <label className="flex items-center gap-3 text-xs text-fg-muted">
        <span className="flex-1">Limite de gasto por trabalho, em dólares (0: sem limite). Ela só para quando chega nele, sem aviso antes. Para modelos que não são Claude, a conta é uma estimativa.</span>
        <input type="number" min={0} max={500} step={0.5} defaultValue={cfg.max_cost ?? 2} data-testid="tools-max-cost"
          onBlur={(e) => { const n = Number(e.target.value); if (e.target.value !== "" && n >= 0 && n <= 500) { if (n !== cfg.max_cost) save({ max_cost: n }); } else e.target.value = String(cfg.max_cost ?? 2); }}
          className="w-20 rounded-md border border-line bg-surface-sunken px-2 py-1.5 text-sm text-fg text-right" />
      </label>
      <label className="flex items-center gap-3 text-xs text-fg-muted">
        <span className="flex-1">Quanto tempo um app que ela deixou rodando fica ligado. No celular, mais tempo gasta mais bateria.</span>
        <select value={String(cfg.app_hours ?? 1)} onChange={(e) => save({ app_hours: Number(e.target.value) })} data-testid="tools-app-hours"
          className="w-36 rounded-md border border-line bg-surface-sunken px-2 py-1.5 text-sm text-fg">
          {[[1, "1 hora"], [4, "4 horas"], [12, "12 horas"], [24, "1 dia"], [0, "Até eu parar"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      {GROUPS.map((g) => {
        const list = tools.filter((t) => (g.where as readonly string[]).includes(t.where));
        if (!list.length || (g.key === "android" && !IN_ANDROID_APP)) return null;
        const open = !closed.has(g.key);
        const values = new Set(list.map((t) => cfg.permissions[t.name] ?? t.default));
        const all = values.size === 1 ? [...values][0] : null;
        const GroupIcon = g.icon;
        return (
          <div key={g.key} className="rounded-lg border border-line" data-testid={`tools-group-${g.key}`}>
            <div className="flex flex-wrap items-center gap-2 px-3 py-2">
              <button onClick={() => toggle(g.key)} className="flex items-center gap-2 basis-full sm:basis-auto sm:flex-1 min-w-0 text-left" aria-expanded={open}>
                <ChevronDown className={`w-4 h-4 text-fg-subtle transition-transform ${open ? "" : "-rotate-90"}`} />
                <GroupIcon className={`w-4 h-4 ${g.color}`} />
                <span className="text-sm font-medium text-fg">{g.label}</span>
                <span className="text-[11px] text-fg-subtle">{list.length}</span>
              </button>
              {/* The whole block at once */}
              <div className="cfg-seg flex rounded-md border border-line-strong overflow-hidden shrink-0 ml-6 sm:ml-0" title="Aplicar a todas deste bloco">
                {PERMS.map(([k, label]) => (
                  <button key={k} data-testid={`tools-group-${g.key}-${k}`}
                    onClick={() => all !== k && save({ permissions: { ...cfg.permissions, ...Object.fromEntries(list.map((t) => [t.name, k])) } })}
                    className={`px-2 h-7 text-[11px] transition-colors ${all === k ? (k === "off" ? "bg-surface-hover text-fg-strong" : "bg-brand-500/80 text-white") : "text-fg-muted hover:bg-surface-raised"}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {open && (
              <div className="space-y-2 px-3 pb-3 pt-1 border-t border-line/80">
                {list.map((t) => {
                  const Icon = TOOL_ICONS[t.name] ?? Wrench;
                  const value = cfg.permissions[t.name] ?? t.default;
                  return (
                    <div key={t.name} className="flex flex-col sm:flex-row sm:items-center gap-2" data-testid={`tool-perm-${t.name}`}>
                      <div className="flex items-start gap-2 flex-1 min-w-0">
                        <Icon className="w-4 h-4 mt-0.5 text-fg-muted shrink-0" />
                        <div className="min-w-0">
                          <div className="text-sm text-fg">{t.label}</div>
                          <div className="text-[11px] text-fg-subtle leading-snug">{t.description}</div>
                        </div>
                      </div>
                      <div className="cfg-seg flex rounded-md border border-line-strong overflow-hidden shrink-0 self-start sm:self-center">
                        {PERMS.map(([k, label]) => (
                          <button key={k} data-testid={`tool-perm-${t.name}-${k}`} onClick={() => value !== k && save({ permissions: { ...cfg.permissions, [t.name]: k } })}
                            className={`px-2.5 h-8 text-xs transition-colors ${value === k ? (k === "off" ? "bg-surface-hover text-fg-strong" : "bg-brand-500 text-white") : "text-fg-muted hover:bg-surface-raised"}`}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {hiddenNote && <p className="text-[11px] text-fg-subtle leading-snug" data-testid="tools-hidden-note">{hiddenNote}</p>}
      <div>
        <div className="text-xs text-fg-soft mb-1.5">Como oferecer as ferramentas ao modelo</div>
        <div className="grid sm:grid-cols-3 gap-2">
          {PROTOCOLS.map(([k, label, desc]) => (
            <button key={k} data-testid={`tools-protocol-${k}`} onClick={() => cfg.protocol !== k && save({ protocol: k })}
              className={`text-left rounded-md border px-3 py-2 transition-colors ${cfg.protocol === k ? "border-brand-500/60 bg-brand-500/10" : "border-line hover:border-line-bold"}`}>
              <div className="text-xs font-medium text-fg">{label}</div>
              <div className="text-[11px] text-fg-subtle leading-snug mt-0.5">{desc}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
