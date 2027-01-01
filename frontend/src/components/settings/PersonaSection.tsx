import { ChangeEvent, useEffect, useState } from "react";
import { Camera } from "lucide-react";
import { EmmaAvatar } from "@/components/common/EmmaAvatar";
import { squarePhoto } from "@/lib/emmaPhoto";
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

  const savePhoto = async (emma_photo: string) => {
    try {
      await api.put("/settings", { emma_photo });
      await refreshConfig();
      toast.success(emma_photo ? "Foto trocada" : "Foto original de volta");
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const data = await squarePhoto(file).catch(() => "");
    data ? savePhoto(data) : toast.error("Não consegui abrir essa imagem");
  };

  return (
    <div className="space-y-4 max-w-2xl" data-testid="persona-section">
      <div className="flex items-center gap-4">
        <EmmaAvatar size={84} />
        <div className="space-y-1.5">
          <div className="text-sm text-fg">Foto da Emma</div>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-lg border border-line text-sm text-fg cursor-pointer hover:bg-surface-raised">
              <Camera className="w-4 h-4" /> Trocar foto
              <input type="file" accept="image/*" onChange={pick} className="sr-only" data-testid="persona-photo-input" />
            </label>
            {!!settings?.emma_photo && <Button variant="ghost" className="min-h-[44px] text-fg-muted" onClick={() => savePhoto("")} data-testid="persona-photo-reset">Voltar à original</Button>}
          </div>
        </div>
      </div>
      <p className="text-sm text-fg-muted">Camadas de prompt: base de segurança → modo → <b className="text-fg">personalidade global</b> → <b className="text-fg">diretrizes globais</b> → projeto → sessão → memória → RAG.</p>
      <div>
        <div className="text-[11px] uppercase tracking-wider text-fg-subtle mb-1.5">Personalidade</div>
        <Textarea data-testid="persona-personality-input" rows={3} placeholder={nsfw ? "" : "Vazio: a Emma carinhosa e bem-humorada, mas apropriada para qualquer pessoa ver a tela."} value={f.personality} onChange={(e) => setF({ ...f, personality: e.target.value })} />
      </div>
      <div>
        <div className="text-[11px] uppercase tracking-wider text-fg-subtle mb-1.5">System prompt / diretrizes globais</div>
        <Textarea data-testid="persona-system-prompt-input" rows={8} className="font-mono text-xs" value={f.system_prompt} onChange={(e) => setF({ ...f, system_prompt: e.target.value })} placeholder="Ex.: Prefira TypeScript. Explique trade-offs em bullets. Nunca use emojis." />
      </div>
      <Button data-testid="persona-save-btn" onClick={save} disabled={!ready} className="bg-brand-500 hover:bg-brand-400 text-white">Salvar</Button>
    </div>
  );
};
