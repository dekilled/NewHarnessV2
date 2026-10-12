import { useEffect, useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { useNsfw } from "@/lib/profile";

export const PersonaSection = () => {
  const { settings, refreshConfig } = useApp();
  // Each profile has its own Emma: here only the current profile's texts (the other one's never
  // reach the page — someone may be looking).
  const nsfw = useNsfw();
  // Settings read in the other profile have this one's texts blank: never show nor save those.
  const ready = !!settings && settings.profile_nsfw === nsfw;
  const [f, setF] = useState({ personality: "", system_prompt: "" });
  useEffect(() => {
    if (settings && ready) setF(nsfw ? { personality: settings.personality, system_prompt: settings.system_prompt }
      : { personality: settings.personality_sfw, system_prompt: settings.system_prompt_sfw });
  }, [settings, nsfw, ready]);

  const save = async () => {
    if (!ready) return;
    try {
      await api.put("/settings", nsfw ? f : { personality_sfw: f.personality, system_prompt_sfw: f.system_prompt });
      toast.success("Personalidade salva");
      refreshConfig();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <div className="space-y-4 max-w-2xl" data-testid="persona-section">
      <p className="text-sm text-slate-400">Camadas de prompt: base de segurança → modo → <b className="text-slate-200">personalidade global</b> → <b className="text-slate-200">diretrizes globais</b> → projeto → sessão → memória → RAG.</p>
      <div>
        <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-1.5">Personalidade</div>
        <Textarea data-testid="persona-personality-input" rows={3} placeholder={nsfw ? "" : "Vazio: a Emma carinhosa e bem-humorada, mas apropriada para qualquer pessoa ver a tela."} value={f.personality} onChange={(e) => setF({ ...f, personality: e.target.value })} />
      </div>
      <div>
        <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-1.5">System prompt / diretrizes globais</div>
        <Textarea data-testid="persona-system-prompt-input" rows={8} className="font-mono text-xs" value={f.system_prompt} onChange={(e) => setF({ ...f, system_prompt: e.target.value })} placeholder="Ex.: Prefira TypeScript. Explique trade-offs em bullets. Nunca use emojis." />
      </div>
      <Button data-testid="persona-save-btn" onClick={save} disabled={!ready} className="bg-indigo-600 hover:bg-indigo-500 text-white">Salvar</Button>
    </div>
  );
};
