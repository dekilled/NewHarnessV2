import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Plus, Trash2, XCircle, Zap } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import type { Provider } from "@/lib/types";

type Preset = { preset: string; name: string; base_url: string; models: string[] };

const Cap = ({ ok, label }: { ok?: boolean; label: string }) => (
  <span className={`inline-flex items-center gap-1 text-[11px] ${ok ? "text-emerald-300" : "text-rose-300"}`}>
    {ok ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />} {label}
  </span>
);

const ProviderCard = ({ p, onSaved }: { p: Provider; onSaved: () => void }) => {
  const [f, setF] = useState({ name: p.name, base_url: p.base_url, api_key: "", models: p.models.join(", ") });
  const [model, setModel] = useState(p.models[0] || "");
  const [report, setReport] = useState<any>(null);
  const [testing, setTesting] = useState(false);

  const save = async () => {
    try {
      await api.patch(`/providers/${p.id}`, { name: f.name, preset: p.preset, base_url: f.base_url, api_key: f.api_key || undefined, models: f.models.split(",").map((s) => s.trim()).filter(Boolean) });
      toast.success("Provider salvo");
      setF({ ...f, api_key: "" });
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const test = async () => {
    setTesting(true);
    setReport(null);
    try {
      const { data } = await api.post(`/providers/${p.id}/test`, { model });
      setReport(data);
    } finally {
      setTesting(false);
    }
  };
  const fetchModels = async () => {
    const { data } = await api.get(`/providers/${p.id}/models`);
    if (data.ok) setF({ ...f, models: data.models.join(", ") });
    else toast.error(data.error || "Endpoint não suporta /models");
  };
  const remove = async () => {
    await api.delete(`/providers/${p.id}`);
    onSaved();
  };

  return (
    <div className="border border-slate-800 rounded-lg p-4 bg-slate-900/50" data-testid={`provider-card-${p.id}`}>
      <div className="flex items-center gap-2 mb-3">
        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">{p.preset}</span>
        <span className="text-xs text-slate-500">{p.has_key ? `chave ${p.api_key_masked}` : "sem chave"}</span>
        <button data-testid={`provider-delete-${p.id}`} onClick={remove} className="ml-auto text-slate-500 hover:text-rose-300"><Trash2 className="w-3.5 h-3.5" /></button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Input data-testid={`provider-name-${p.id}`} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Nome" />
        <Input data-testid={`provider-base-url-${p.id}`} value={f.base_url} onChange={(e) => setF({ ...f, base_url: e.target.value })} placeholder="Base URL" className="font-mono text-xs" />
        <Input data-testid={`provider-api-key-${p.id}`} type="password" value={f.api_key} onChange={(e) => setF({ ...f, api_key: e.target.value })} placeholder={p.has_key ? "manter chave atual" : "API key"} />
        <div className="flex gap-1">
          <Input data-testid={`provider-models-${p.id}`} value={f.models} onChange={(e) => setF({ ...f, models: e.target.value })} placeholder="modelos, separados, por vírgula" className="font-mono text-xs" />
          <Button variant="ghost" onClick={fetchModels} data-testid={`provider-fetch-models-${p.id}`} className="text-xs text-slate-400">/models</Button>
        </div>
      </div>
      <div className="flex items-center gap-2 mt-3">
        <select data-testid={`provider-test-model-${p.id}`} value={model} onChange={(e) => setModel(e.target.value)} className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs font-mono">
          {p.models.map((m) => <option key={m}>{m}</option>)}
        </select>
        <Button data-testid={`provider-test-btn-${p.id}`} variant="ghost" onClick={test} disabled={testing || !model} className="text-xs text-amber-300">
          {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <Zap className="w-3.5 h-3.5 mr-1" />} Testar capacidades
        </Button>
        <Button data-testid="provider-config-save" onClick={save} className="ml-auto bg-indigo-600 hover:bg-indigo-500 text-white text-xs">Salvar</Button>
      </div>
      {report && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs border-t border-slate-800 pt-3" data-testid={`provider-test-report-${p.id}`}>
          <Cap ok={report.chat} label="chat" />
          <Cap ok={report.streaming} label="streaming" />
          <Cap ok={report.json_mode} label="JSON mode" />
          {report.latency_ms && <span className="font-mono text-slate-500">{report.latency_ms}ms</span>}
          {report.error && <span className="text-rose-300 w-full">{report.error}</span>}
          {report.chat && !report.json_mode && <span className="text-amber-300 w-full text-[11px]">Compatibilidade parcial: o LUMNA usa blocos de texto (não tool calling), então Build continua funcionando.</span>}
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
    <div className="border border-indigo-500/40 rounded-lg p-4 bg-slate-900/50 space-y-2" data-testid="provider-custom-form">
      <p className="text-xs text-slate-400">Qualquer endpoint compatível com a API da OpenAI (Venice, OpenRouter, Groq, Together, DeepSeek…).</p>
      <div className="grid grid-cols-2 gap-2">
        <Input data-testid="custom-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Nome (ex.: Venice)" />
        <Input data-testid="custom-base-url" value={f.base_url} onChange={(e) => setF({ ...f, base_url: e.target.value })} placeholder="https://api.exemplo.com/v1" className="font-mono text-xs" />
        <Input data-testid="custom-api-key" type="password" value={f.api_key} onChange={(e) => setF({ ...f, api_key: e.target.value })} placeholder="API key" />
        <Input data-testid="custom-models" value={f.models} onChange={(e) => setF({ ...f, models: e.target.value })} placeholder="modelos, separados, por vírgula" className="font-mono text-xs" />
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => onDone(false)} className="text-xs text-slate-400">Cancelar</Button>
        <Button data-testid="custom-create" onClick={create} disabled={!ok || busy} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs">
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
          <button key={pr.preset} data-testid={`add-preset-${pr.preset}`} onClick={() => add(pr)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 text-xs text-slate-300 hover:border-indigo-500 hover:text-indigo-300 transition-colors">
            <Plus className="w-3 h-3" /> {pr.name}
          </button>
        ))}
      </div>
      {custom && <CustomForm onDone={(added) => { setCustom(false); if (added) refreshConfig(); }} />}
      {providers.map((p) => <ProviderCard key={p.id} p={p} onSaved={refreshConfig} />)}
    </div>
  );
};
