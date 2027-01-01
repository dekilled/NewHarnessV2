import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Plus, Trash2, XCircle, Zap } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ModelCombo } from "./ModelCombo";
import { ProviderOptions, type Opts } from "./ProviderOptions";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import type { Provider } from "@/lib/types";

type Preset = { preset: string; name: string; base_url: string; models: string[] };

const Cap = ({ ok, label }: { ok?: boolean; label: string }) => (
  <span className={`inline-flex items-center gap-1 text-[11px] ${ok ? "text-ok-300" : "text-danger-300"}`}>
    {ok ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />} {label}
  </span>
);

const ProviderCard = ({ p, onSaved }: { p: Provider; onSaved: () => void }) => {
  const [f, setF] = useState({ name: p.name, base_url: p.base_url, api_key: "", models: p.models.join(", ") });
  const [model, setModel] = useState(p.models[0] || "");
  const [opts, setOpts] = useState<{ options: Opts; extra: string }>({ options: p.options || {}, extra: p.extra_json || "" });
  const [report, setReport] = useState<any>(null);
  const [testing, setTesting] = useState(false);
  const [listing, setListing] = useState(false);

  // What is on the card goes to the server first: testing or listing models used to run with the key and
  // address saved before, and the list that came back was lost unless "Salvar" was pressed again.
  const store = async (models = f.models) => {
    const { data } = await api.patch<Provider>(`/providers/${p.id}`, { name: f.name, preset: p.preset, base_url: f.base_url, api_key: f.api_key || undefined, models: models.split(",").map((s) => s.trim()).filter(Boolean), options: opts.options, extra_json: opts.extra });
    setF({ name: data.name, base_url: data.base_url, api_key: "", models: data.models.join(", ") });
    onSaved();
    return data;
  };
  const save = async () => {
    try {
      await store();
      toast.success("Provider salvo");
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const test = async () => {
    setTesting(true);
    setReport(null);
    try {
      await store();
      const { data } = await api.post(`/providers/${p.id}/test`, { model });
      setReport(data);
      onSaved();  // what was detected (native tools) shows in Roteamento
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setTesting(false);
    }
  };
  const fetchModels = async () => {
    setListing(true);
    try {
      await store();
      const { data } = await api.get(`/providers/${p.id}/models`);
      if (!data.ok) {
        toast.error(data.error || "Endpoint não suporta /models");
        return;
      }
      const saved = await store(data.models.join(", "));
      if (!saved.models.includes(model)) setModel(saved.models[0] || "");
      toast.success(`${saved.models.length} modelos: já estão em Roteamento`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setListing(false);
    }
  };
  const remove = async () => {
    if (!window.confirm(`Apagar o provedor "${p.name}"? A chave dele vai junto.`)) return;
    await api.delete(`/providers/${p.id}`);
    onSaved();
  };

  return (
    <div className="border border-line rounded-lg p-4 bg-surface/50" data-testid={`provider-card-${p.id}`}>
      <div className="flex items-center gap-2 mb-3">
        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-surface-raised text-fg-muted">{p.preset}</span>
        <span className="text-xs text-fg-subtle">{p.has_key ? `chave ${p.api_key_masked}` : "sem chave"}</span>
        <button data-testid={`provider-delete-${p.id}`} onClick={remove} className="ml-auto text-fg-subtle hover:text-danger-300"><Trash2 className="w-3.5 h-3.5" /></button>
      </div>
      <div className="grid sm:grid-cols-2 gap-2">
        <Input data-testid={`provider-name-${p.id}`} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Nome" />
        <Input data-testid={`provider-base-url-${p.id}`} value={f.base_url} onChange={(e) => setF({ ...f, base_url: e.target.value })} placeholder="Base URL" className="font-mono text-xs" />
        <Input data-testid={`provider-api-key-${p.id}`} type="password" value={f.api_key} onChange={(e) => setF({ ...f, api_key: e.target.value })} placeholder={p.has_key ? "manter chave atual" : "API key"} />
        <div className="flex gap-1">
          <Input data-testid={`provider-models-${p.id}`} value={f.models} onChange={(e) => setF({ ...f, models: e.target.value })} placeholder="modelos, separados, por vírgula" className="font-mono text-xs" />
          <Button variant="ghost" onClick={fetchModels} disabled={listing} data-testid={`provider-fetch-models-${p.id}`} className="shrink-0 text-xs text-brand-300">{listing && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}Buscar modelos</Button>
        </div>
      </div>
      <ProviderOptions kind={p.kind || "custom"} options={opts.options} extraJson={opts.extra} onChange={(options, extra) => setOpts({ options, extra })} />
      <div className="flex flex-wrap items-center gap-2 mt-3">
        <ModelCombo testId={`provider-test-model-${p.id}`} value={model} models={p.models} onChange={setModel} className="w-full sm:w-64" />
        <Button data-testid={`provider-test-btn-${p.id}`} variant="ghost" onClick={test} disabled={testing || !model} className="text-xs text-warn-300">
          {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <Zap className="w-3.5 h-3.5 mr-1" />} Testar capacidades
        </Button>
        <Button data-testid="provider-config-save" onClick={save} className="ml-auto bg-brand-500 hover:bg-brand-400 text-white text-xs">Salvar</Button>
      </div>
      {report && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs border-t border-line pt-3" data-testid={`provider-test-report-${p.id}`}>
          <Cap ok={report.chat} label="chat" />
          <Cap ok={report.streaming} label="streaming" />
          <Cap ok={report.json_mode} label="JSON mode" />
          {report.tools !== undefined && report.tools !== null && <Cap ok={report.tools} label={report.tools ? "ferramentas nativas" : "ferramentas só no texto"} />}
          {report.latency_ms && <span className="font-mono text-fg-subtle">{report.latency_ms}ms</span>}
          {report.error && <span className="text-danger-300 w-full">{report.error}</span>}
          {report.chat && !report.json_mode && <span className="text-warn-300 w-full text-[11px]">Compatibilidade parcial: o LUMNA usa blocos de texto (não tool calling), então Build continua funcionando.</span>}
        </div>
      )}
    </div>
  );
};

const CustomForm = ({ onDone }: { onDone: (added: boolean) => void }) => {
  const [f, setF] = useState({ name: "", base_url: "", api_key: "", models: "" });
  const [busy, setBusy] = useState(false);
  const ok = f.name.trim() && /^https?:\/\/.+/.test(f.base_url.trim());
  const create = async () => {
    setBusy(true);
    try {
      await api.post("/providers", { name: f.name.trim(), preset: "custom", base_url: f.base_url.trim(), api_key: f.api_key || undefined, models: f.models.split(",").map((s) => s.trim()).filter(Boolean) });
      toast.success(`${f.name.trim()} adicionado`);
      onDone(true);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="border border-brand-500/40 rounded-lg p-4 bg-surface/50 space-y-2" data-testid="provider-custom-form">
      <p className="text-xs text-fg-muted">Qualquer endpoint compatível com a API da OpenAI (Venice, OpenRouter, Groq, Together, DeepSeek…).</p>
      <div className="grid sm:grid-cols-2 gap-2">
        <Input data-testid="custom-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Nome (ex.: Venice)" />
        <Input data-testid="custom-base-url" value={f.base_url} onChange={(e) => setF({ ...f, base_url: e.target.value })} placeholder="https://api.exemplo.com/v1" className="font-mono text-xs" />
        <Input data-testid="custom-api-key" type="password" value={f.api_key} onChange={(e) => setF({ ...f, api_key: e.target.value })} placeholder="API key" />
        <Input data-testid="custom-models" value={f.models} onChange={(e) => setF({ ...f, models: e.target.value })} placeholder="modelos, separados, por vírgula" className="font-mono text-xs" />
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => onDone(false)} className="text-xs text-fg-muted">Cancelar</Button>
        <Button data-testid="custom-create" onClick={create} disabled={!ok || busy} className="bg-brand-500 hover:bg-brand-400 text-white text-xs">
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />} Adicionar
        </Button>
      </div>
    </div>
  );
};

export const ProvidersSection = () => {
  const { providers, refreshConfig } = useApp();
  const [presets, setPresets] = useState<Preset[]>([]);
  const [custom, setCustom] = useState(false);
  useEffect(() => {
    api.get("/providers/presets").then(({ data }) => setPresets(data)).catch((e) => toast.error(errMsg(e)));
  }, []);

  const add = async (pr: Preset) => {
    if (pr.preset === "custom") {
      setCustom(true);
      return;
    }
    try {
      await api.post("/providers", { name: pr.name, preset: pr.preset, base_url: pr.base_url, models: pr.models });
      toast.success(`${pr.name} adicionado — configure a API key`);
      refreshConfig();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <div className="space-y-4" data-testid="providers-section">
      <div className="flex flex-wrap gap-2">
        {presets.map((pr) => (
          <button key={pr.preset} data-testid={`add-preset-${pr.preset}`} onClick={() => add(pr)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-line-strong text-xs text-fg-soft hover:border-brand-500 hover:text-brand-300 transition-colors">
            <Plus className="w-3 h-3" /> {pr.name}
          </button>
        ))}
      </div>
      {custom && <CustomForm onDone={(added) => { setCustom(false); if (added) refreshConfig(); }} />}
      {providers.map((p) => <ProviderCard key={p.id} p={p} onSaved={refreshConfig} />)}
    </div>
  );
};
