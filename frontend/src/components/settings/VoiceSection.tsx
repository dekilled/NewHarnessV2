import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { speak } from "@/lib/voice";
import { DeviceVoice } from "./DeviceVoice";
import { WakeWordSection } from "./WakeWordSection";
import { LocalVoiceSection } from "./LocalVoiceSection";
import { DesktopOverlaySection } from "./DesktopOverlaySection";
import { PhoneWakeSection } from "./PhoneWakeSection";
import { IN_ANDROID_APP } from "@/lib/nativeApp";

export const VoiceSection = () => {
  const { settings, refreshConfig } = useApp();
  const [f, setF] = useState({ voice_id: "", tts_model: "", asr_model: "", language: "", auto_read: false, api_key: "" });
  const [testing, setTesting] = useState(false);
  useEffect(() => {
    if (settings) {
      const v = settings.voice;
      setF({ voice_id: v.voice_id, tts_model: v.tts_model, asr_model: v.asr_model, language: v.language, auto_read: v.auto_read, api_key: "" });
    }
  }, [settings]);

  const save = async () => {
    try {
      await api.put("/settings", { voice: f });
      toast.success("Voz salva");
      refreshConfig();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  // Saves first, then reads a sample aloud with the stored settings.
  const test = async () => {
    setTesting(true);
    try {
      await api.put("/settings", { voice: f });
      refreshConfig();
      await speak("voice-test", "Olá! Este é um teste de voz da Lumna.");
    } catch (e: any) {
      toast.error(e?.message || errMsg(e));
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
    <div className="space-y-4 max-w-xl" data-testid="voice-section">
      <p className="text-sm text-slate-400 leading-relaxed">
        Leitura das respostas (TTS) e microfone (voz → texto) pelo{" "}
        <a className="text-indigo-300 underline" href="https://fish.audio/app/api-keys" target="_blank" rel="noreferrer">Fish Audio</a>, com a mesma chave. O ID da voz
        (reference_id) fica na página de cada modelo de voz; vazio = voz padrão.
      </p>
      {field("API key", <Input data-testid="voice-api-key" type="password" value={f.api_key} onChange={(e) => setF({ ...f, api_key: e.target.value })} placeholder={settings?.voice.has_key ? `manter ${settings.voice.api_key_masked}` : "API key do Fish Audio"} />)}
      {field("ID da voz (reference_id)", <Input data-testid="voice-id" value={f.voice_id} onChange={(e) => setF({ ...f, voice_id: e.target.value })} className="font-mono text-xs" />)}
      <div className="grid grid-cols-3 gap-3">
        {field("Modelo TTS", <Input data-testid="voice-tts-model" value={f.tts_model} onChange={(e) => setF({ ...f, tts_model: e.target.value })} className="font-mono text-xs" />)}
        {field("Modelo ASR (opcional)", <Input data-testid="voice-asr-model" value={f.asr_model} onChange={(e) => setF({ ...f, asr_model: e.target.value })} placeholder="padrão" className="font-mono text-xs" />)}
        {field("Idioma da fala", <Input data-testid="voice-language" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })} placeholder="pt" className="font-mono text-xs" />)}
      </div>
      <label className="flex items-center gap-3 text-sm">
        <Switch data-testid="voice-auto-read-switch" checked={f.auto_read} onCheckedChange={(v: boolean) => setF({ ...f, auto_read: v })} /> Ler as respostas automaticamente
      </label>
      <div className="flex gap-2">
        <Button data-testid="voice-test-btn" variant="ghost" onClick={test} disabled={testing} className="text-amber-300">
          {testing && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />} Salvar e ouvir teste
        </Button>
        <Button data-testid="voice-save-btn" onClick={save} className="bg-indigo-600 hover:bg-indigo-500 text-white">Salvar</Button>
      </div>
      {!IN_ANDROID_APP && <LocalVoiceSection />}
      <DeviceVoice fishKey={!!settings?.voice.server_tts} />
      {IN_ANDROID_APP ? <PhoneWakeSection /> : <WakeWordSection />}
      <DesktopOverlaySection />
    </div>
  );
};
