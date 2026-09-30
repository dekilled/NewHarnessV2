import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import type { RouteTarget } from "@/lib/types";

const TASKS = [
  { key: "chat", label: "Chat", hint: "Modo Chat livre" },
  { key: "planner", label: "Planner", hint: "Modo Plan + extração de memória" },
  { key: "rag", label: "RAG", hint: "Chat com contexto do projeto" },
  { key: "coder", label: "Coder", hint: "Modos Build e Workspace" },
  { key: "vision", label: "Visão", hint: "Mensagens com imagem (opcional; sem ele usa a tarefa do modo)" },
];

export const RoutingSection = () => {
  const { settings, providers, refreshConfig } = useApp();
  const [routing, setRouting] = useState<Record<string, RouteTarget>>({});
  useEffect(() => {
    if (settings) setRouting(settings.routing);
  }, [settings]);

  const set = (task: string, patch: Partial<RouteTarget>) => setRouting({ ...routing, [task]: { ...(routing[task] || { provider_id: "", model: "" }), ...patch } });
  const save = async () => {
    try {
      await api.put("/settings", { routing });
      toast.success("Roteamento salvo");
      refreshConfig();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <div className="space-y-3" data-testid="routing-section">
      {TASKS.map((t) => {
        const r = routing[t.key] || { provider_id: "", model: "" };
        const prov = providers.find((p) => p.id === r.provider_id);
        return (
          <div key={t.key} className="flex items-center gap-3 border border-slate-800 rounded-lg p-3 bg-slate-900/50">
            <div className="w-36">
              <div className="text-sm text-slate-100 font-medium">{t.label}</div>
              <div className="text-[11px] text-slate-500">{t.hint}</div>
            </div>
            <select data-testid={`routing-provider-${t.key}`} value={r.provider_id} onChange={(e) => set(t.key, { provider_id: e.target.value })} className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs">
              <option value="">— provider —</option>
              {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input data-testid={`routing-model-${t.key}`} list={`models-${t.key}`} value={r.model} onChange={(e) => set(t.key, { model: e.target.value })} placeholder="modelo" className="flex-1 bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs font-mono focus:outline-none focus:border-indigo-500" />
            <datalist id={`models-${t.key}`}>{prov?.models.map((m) => <option key={m} value={m} />)}</datalist>
          </div>
        );
      })}
      <Button data-testid="routing-save-btn" onClick={save} className="bg-indigo-600 hover:bg-indigo-500 text-white">Salvar roteamento</Button>
    </div>
  );
};
