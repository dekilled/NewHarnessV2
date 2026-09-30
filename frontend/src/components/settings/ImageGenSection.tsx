import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";

export const ImageGenSection = () => {
  const { settings, refreshConfig } = useApp();
  const [f, setF] = useState({ enabled: false, base_url: "", model: "", size: "", api_key: "" });
  const [testing, setTesting] = useState(false);
  useEffect(() => {
    if (settings) {
      const g = settings.image_gen;
      setF({ enabled: g.enabled, base_url: g.base_url, model: g.model, size: g.size, api_key: "" });
    }
  }, [settings]);

  const save = async () => {
    try {
      await api.put("/settings", { image_gen: f });
      toast.success("Geração de imagens salva");
      refreshConfig();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const test = async () => {
    setTesting(true);
    try {
      const { data } = await api.post("/settings/image/test");
      data.ok ? toast.success(`OK — recebi uma imagem (${Math.round(data.size / 1024)} KB)`) : toast.error(data.error);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setTesting(false);
    }
  };

  const field = (label: string, el: React.ReactNode) => (
    <label className="block space-y-1">
      <span className="text-xs text-slate-400">{label}</span>
      {el}
    </label>
  );
  return (
    <div className="space-y-4 max-w-xl" data-testid="image-gen-section">
      <p className="text-sm text-slate-400 leading-relaxed">
        Qualquer API compatível com OpenAI em <code className="font-mono text-xs">/images/generations</code> (OpenAI, OpenRouter, Together, um servidor local…). No chat, use o botão
        de imagem do composer ou comece a mensagem com <code className="font-mono text-xs">/imagem</code>.
      </p>
      <label className="flex items-center gap-3 text-sm">
        <Switch data-testid="image-gen-enabled-switch" checked={f.enabled} onCheckedChange={(v: boolean) => setF({ ...f, enabled: v })} /> Ativar geração de imagens
      </label>
      {field("URL base", <Input data-testid="image-gen-base-url" value={f.base_url} onChange={(e) => setF({ ...f, base_url: e.target.value })} className="font-mono text-xs" />)}
      <div className="grid grid-cols-2 gap-3">
        {field("Modelo", <Input data-testid="image-gen-model" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} className="font-mono text-xs" />)}
        {field("Tamanho (vazio = padrão da API)", <Input data-testid="image-gen-size" value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })} placeholder="1024x1024" className="font-mono text-xs" />)}
      </div>
      {field("API key", <Input data-testid="image-gen-api-key" type="password" value={f.api_key} onChange={(e) => setF({ ...f, api_key: e.target.value })} placeholder={settings?.image_gen.has_key ? `manter ${settings.image_gen.api_key_masked}` : "API key"} />)}
      <div className="flex gap-2">
        <Button data-testid="image-gen-test-btn" variant="ghost" onClick={test} disabled={testing} className="text-amber-300">
          {testing && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />} Testar (gera 1 imagem)
        </Button>
        <Button data-testid="image-gen-save-btn" onClick={save} className="bg-indigo-600 hover:bg-indigo-500 text-white">Salvar</Button>
      </div>
    </div>
  );
};
