import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";

export const EmbeddingSection = () => {
  const { settings, refreshConfig } = useApp();
  const [f, setF] = useState({ enabled: false, base_url: "", model: "", api_key: "" });
  const [testing, setTesting] = useState(false);
  useEffect(() => {
    if (settings) setF({ enabled: settings.embedding.enabled, base_url: settings.embedding.base_url, model: settings.embedding.model, api_key: "" });
  }, [settings]);

  const save = async () => {
    try {
      await api.put("/settings", { embedding: f });
      toast.success("Embeddings salvos. Reindexe os projetos para gerar vetores.");
      refreshConfig();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const test = async () => {
    setTesting(true);
    const { data } = await api.post("/settings/embedding/test");
    setTesting(false);
    data.ok ? toast.success(`OK — ${data.dimensions} dimensões`) : toast.error(data.error);
  };

  return (
    <div className="space-y-4 max-w-xl" data-testid="embedding-section">
      <p className="text-sm text-slate-400 leading-relaxed">
        Padrão: <span className="text-slate-200">Gemini free tier</span> via endpoint compatível OpenAI (<code className="font-mono text-xs">gemini-embedding-001</code>). Pegue a chave em{" "}
        <a className="text-indigo-300 underline" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>. Sem chave, o RAG usa BM25 lexical.
      </p>
      <label className="flex items-center gap-3 text-sm">
        <Switch data-testid="embedding-enabled-switch" checked={f.enabled} onCheckedChange={(v: boolean) => setF({ ...f, enabled: v })} /> Usar embeddings vetoriais
      </label>
      <Input data-testid="embedding-base-url" value={f.base_url} onChange={(e) => setF({ ...f, base_url: e.target.value })} className="font-mono text-xs" />
      <Input data-testid="embedding-model" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} className="font-mono text-xs" />
      <Input data-testid="embedding-api-key" type="password" value={f.api_key} onChange={(e) => setF({ ...f, api_key: e.target.value })} placeholder={settings?.embedding.has_key ? `manter ${settings.embedding.api_key_masked}` : "API key Gemini"} />
      <div className="flex gap-2">
        <Button data-testid="embedding-test-btn" variant="ghost" onClick={test} disabled={testing} className="text-amber-300">
          {testing && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />} Testar
        </Button>
        <Button data-testid="embedding-save-btn" onClick={save} className="bg-indigo-600 hover:bg-indigo-500 text-white">Salvar</Button>
      </div>
    </div>
  );
};
