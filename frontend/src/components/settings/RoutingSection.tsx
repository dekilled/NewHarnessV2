import { useEffect, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import type { ModelCaps, RouteTarget, Sampling } from "@/lib/types";
import { ModelCombo } from "./ModelCombo";

const PARAMS: { key: keyof Sampling; label: string; min: number; max: number; step: number; hint: string }[] = [
  { key: "temperature", label: "temperature", min: 0, max: 2, step: 0.05, hint: "criatividade; mais baixo = mais coerente" },
  { key: "top_p", label: "top_p", min: 0, max: 1, step: 0.05, hint: "corta as palavras improváveis" },
  { key: "frequency_penalty", label: "frequency_penalty", min: -2, max: 2, step: 0.1, hint: "evita repetir palavras" },
  { key: "presence_penalty", label: "presence_penalty", min: -2, max: 2, step: 0.1, hint: "puxa assuntos novos" },
];
const SUGGESTED: Sampling = { temperature: 0.6, top_p: 0.9, frequency_penalty: 0, presence_penalty: 0 };
const TOOL_MODES = [
  { v: "", label: "automático" },
  { v: "native", label: "nativas (function calling)" },
  { v: "text", label: "escritas no texto" },
];
const detected = (c?: ModelCaps) =>
  !c ? "ainda não detectado: use “Buscar modelos” ou \u201cTestar capacidades\u201d em Providers"
    : `detectado: ${c.native_tools ? "nativas \u2713" : "s\u00f3 no texto"} (${c.source})`;
const has = (v: unknown) => v !== null && v !== undefined && v !== "";
// The button's summary: just the values, in the order of the fields ("0.6 · 0.9 · 0 · 0"; – = default).
const summary = (s?: Sampling, refused: string[] = []) => {
  const sent = PARAMS.map((p) => (has(s?.[p.key]) && !refused.includes(p.key) ? String(s![p.key]) : "–"));
  return sent.some((v) => v !== "–") ? sent.join(" · ") : "padrão";
};

/** The four sampling knobs of one model (empty = the provider's default). */
const ParamsPanel = ({ value, onChange, caps, refused }: { value: Sampling; onChange: (s: Sampling) => void; caps?: ModelCaps; refused: string[] }) => (
  <div className="mt-2.5 pt-2.5 border-t border-line/70 space-y-2" data-testid="routing-params">
    <label className="flex flex-wrap items-center gap-2">
      <span className="text-[11px] font-mono text-fg-soft w-28">ferramentas</span>
      <select value={value.tools_mode || ""} onChange={(e) => onChange({ ...value, tools_mode: (e.target.value || null) as Sampling["tools_mode"] })}
        className="bg-surface-sunken border border-line rounded px-2 py-1.5 text-xs" data-testid="routing-param-tools_mode">
        {TOOL_MODES.map((m) => <option key={m.v} value={m.v}>{m.label}</option>)}
      </select>
      <span className={`text-[10.5px] ${caps ? (caps.native_tools ? "text-ok-300" : "text-warn-300") : "text-fg-subtle"}`} data-testid="routing-tools-detected">{detected(caps)}</span>
    </label>
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
      {PARAMS.map((p) => (
        <label key={p.key} className="block">
          <span className="block text-[11px] font-mono text-fg-soft">{p.label}</span>
          <input type="number" inputMode="decimal" min={p.min} max={p.max} step={p.step} placeholder={refused.includes(p.key) ? "não aceita" : "padrão"} disabled={refused.includes(p.key)} data-testid={`routing-param-${p.key}`}
            value={has(value[p.key]) && !refused.includes(p.key) ? String(value[p.key]) : ""}
            onChange={(e) => onChange({ ...value, [p.key]: e.target.value === "" ? null : Number(e.target.value) })}
            className="mt-0.5 w-full bg-surface-sunken border border-line rounded px-2 py-1.5 text-xs font-mono focus:outline-none focus:border-brand-500 disabled:opacity-50" />
          <span className="block text-[10.5px] text-fg-subtle mt-0.5 leading-tight">{p.hint}</span>
        </label>
      ))}
    </div>
    {refused.length > 0 && <p className="text-[11px] text-fg-muted" data-testid="routing-params-refused">Este modelo não aceita {refused.join(", ")}: o app não envia, mesmo que haja um valor salvo.</p>}
    <div className="flex flex-wrap items-center gap-2 text-[11px]">
      <button type="button" onClick={() => onChange(SUGGESTED)} className="px-2 py-1 rounded border border-line text-fg-soft hover:bg-surface-raised" data-testid="routing-params-suggested">Usar 0.6 · 0.9 · 0 · 0</button>
      <button type="button" onClick={() => onChange({})} className="px-2 py-1 rounded text-fg-subtle hover:text-fg">Voltar ao padrão</button>
      <span className="text-fg-subtle">Valem para este modelo em todas as rotas. Vazio = padrão do provedor.</span>
    </div>
  </div>
);

const TASKS = [
  { key: "chat", label: "Chat", hint: "Conversa fora dos projetos" },
  { key: "planner", label: "Planner", hint: "Planos num projeto e extração de memória" },
  { key: "rag", label: "RAG", hint: "Conversa dentro de um projeto" },
  { key: "coder", label: "Coder", hint: "Trabalho: criar, mudar, consertar e testar" },
  { key: "vision", label: "Visão", hint: "Mensagens com imagem (opcional; sem ele usa a tarefa do modo)" },
];

const DUO = [
  { key: "talker", label: "Quem conversa", hint: "Fala com você do jeito da Emma. Pode ser um modelo no seu PC." },
  { key: "hot", label: "Trabalho adulto", hint: "Faz o trabalho com conteúdo adulto, que nunca vai para a Anthropic (opcional)." },
];

export const RoutingSection = () => {
  const { settings, providers, refreshConfig } = useApp();
  const [routing, setRouting] = useState<Record<string, RouteTarget>>({});
  const [params, setParams] = useState<Record<string, Sampling>>({});
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => {
    if (settings) {
      setRouting(settings.routing);
      setParams(settings.model_params || {});
    }
  }, [settings]);

  // Another provider has other models: keeping the old one left a route that could only fail.
  const pickProvider = (task: string, id: string) => {
    const models = providers.find((p) => p.id === id)?.models || [];
    const now = routing[task]?.model || "";
    set(task, { provider_id: id, model: models.includes(now) ? now : models[0] || "" });
  };
  const applyToAll = (r: RouteTarget) => setRouting({ ...routing, ...Object.fromEntries(TASKS.map((t) => [t.key, { ...r }])) });
  const set = (task: string, patch: Partial<RouteTarget>) => setRouting({ ...routing, [task]: { ...(routing[task] || { provider_id: "", model: "" }), ...patch } });
  const save = async () => {
    try {
      await api.put("/settings", { routing, model_params: params });
      toast.success("Roteamento salvo");
      refreshConfig();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const ready = !!routing.talker?.provider_id && !!routing.talker?.model;
  const turnDuo = async (on: boolean) => {
    try {
      await api.put("/settings", { duo: on, routing, model_params: params });
      toast.success(on ? "Conversa e trabalho em modelos separados" : "Um modelo só, como antes");
      refreshConfig();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <div className="space-y-3" data-testid="routing-section">
      <div className="border border-line rounded-lg p-3 bg-surface/50 space-y-3" data-testid="duo-card">
        <label className="flex items-center gap-3 cursor-pointer">
          <span className="flex-1 min-w-0">
            <span className="block text-sm text-fg-strong font-medium">Conversa e trabalho em modelos separados <span className="ml-1 text-[10px] uppercase tracking-wider text-brand-300">teste</span></span>
            <span className="block text-[11.5px] text-fg-muted mt-0.5">Um modelo conversa com você. Quando há trabalho, ele passa só a tarefa, sem a conversa, para o modelo das rotas abaixo e depois conta o resultado. Se quem conversa não responder, volta a ser um modelo só.</span>
            {!ready && <span className="block text-[11.5px] text-warn-300 mt-1">Para ligar, escolha quem conversa.</span>}
          </span>
          <Switch checked={!!settings?.duo} disabled={!ready && !settings?.duo} onCheckedChange={turnDuo} data-testid="duo-switch" />
        </label>
        {DUO.map((t) => {
          const r = routing[t.key] || { provider_id: "", model: "" };
          return (
            <div key={t.key} className="grid sm:flex items-center gap-2 sm:gap-3 pt-3 border-t border-line/70">
              <div className="min-w-0 sm:w-36 sm:shrink-0">
                <div className="text-sm text-fg-strong font-medium">{t.label}</div>
                <div className="text-[11px] text-fg-subtle">{t.hint}</div>
              </div>
              <select data-testid={`routing-provider-${t.key}`} value={r.provider_id} onChange={(e) => pickProvider(t.key, e.target.value)} className="w-full sm:w-auto sm:max-w-[12rem] bg-surface-sunken border border-line rounded px-2 py-1.5 text-xs">
                <option value="">— provider —</option>
                {providers.filter((p) => t.key !== "hot" || !/anthropic\.com/i.test(p.base_url)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <ModelCombo testId={`routing-model-${t.key}`} value={r.model} models={providers.find((p) => p.id === r.provider_id)?.models || []} onChange={(m) => set(t.key, { model: m })} className="sm:flex-1" />
            </div>
          );
        })}
        {DUO.some((t) => JSON.stringify(routing[t.key]) !== JSON.stringify(settings?.routing[t.key])) && settings?.duo && (
          <Button onClick={save} data-testid="duo-save" className="bg-brand-500 hover:bg-brand-400 text-white">Salvar estes modelos</Button>
        )}
        <p className="text-[11px] text-fg-subtle">Modelo no seu PC: em Providers, adicione um personalizado com o endereço dele na rede (ex.: http://192.168.0.10:11434/v1), sem chave. O PC precisa estar ligado e na mesma rede.</p>
      </div>
      {TASKS.map((t) => {
        const r = routing[t.key] || { provider_id: "", model: "" };
        const prov = providers.find((p) => p.id === r.provider_id);
        const key = r.provider_id && r.model ? `${r.provider_id}::${r.model}` : "";
        return (
          <div key={t.key} className="border border-line rounded-lg p-3 bg-surface/50">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:flex items-center gap-2 sm:gap-3">
              <div className="min-w-0 sm:w-36 sm:shrink-0">
                <div className="text-sm text-fg-strong font-medium">{t.label}</div>
                <div className="text-[11px] text-fg-subtle">{t.hint}</div>
              </div>
              <select data-testid={`routing-provider-${t.key}`} value={r.provider_id} onChange={(e) => pickProvider(t.key, e.target.value)} className="col-span-2 w-full sm:w-auto sm:max-w-[12rem] bg-surface-sunken border border-line rounded px-2 py-1.5 text-xs">
                <option value="">— provider —</option>
                {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <ModelCombo testId={`routing-model-${t.key}`} value={r.model} models={prov?.models || []} onChange={(m) => set(t.key, { model: m })} className="col-span-2 sm:flex-1" />
              <button type="button" disabled={!key} onClick={() => setOpened(opened === t.key ? null : t.key)} data-testid={`routing-params-btn-${t.key}`}
                title="Parâmetros do modelo: temperature · top_p · frequency_penalty · presence_penalty"
                className={`row-start-1 col-start-2 sm:order-last shrink-0 max-w-[11rem] inline-flex items-center gap-1.5 px-2 py-1.5 rounded border text-[11px] font-mono disabled:opacity-40 ${opened === t.key ? "border-brand-500/60 text-brand-200" : "border-line text-fg-muted hover:text-fg"}`}>
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">{summary(key ? params[key] : undefined, prov?.refused_params?.[r.model])}</span>
              </button>
            </div>
            {opened === t.key && key && <ParamsPanel refused={prov?.refused_params?.[r.model] || []} value={params[key] || {}} caps={settings?.model_caps?.[key]} onChange={(v) => setParams({ ...params, [key]: v })} />}
            {t.key === "chat" && key && (
              <button type="button" onClick={() => applyToAll(r)} data-testid="routing-use-everywhere" className="mt-2 text-[11.5px] text-brand-300 hover:text-brand-200">Usar este modelo em todas as rotas</button>
            )}
          </div>
        );
      })}
      <Button data-testid="routing-save-btn" onClick={save} className="bg-brand-500 hover:bg-brand-400 text-white">Salvar roteamento</Button>
    </div>
  );
};
