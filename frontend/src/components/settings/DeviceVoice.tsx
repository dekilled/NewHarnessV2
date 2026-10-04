import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IN_ANDROID_APP, onNativeMessage, runNativeAction } from "@/lib/nativeApp";
import { bargePref, setBargePref, setVoicePref, speechQueue, voicePref, type BargePref, type VoicePref } from "@/lib/voiceMode";

type EngineInfo = { name: string; label: string };
const SAMPLE = "Oi, amor! Este é um teste da minha voz. Tô te ouvindo, é só pedir.";

/**
 * Which voice the Lumna uses on this device: Fish Audio (cloud) or the device's own (on Android, any
 * installed speech engine, e.g. PocketTTS with a cloned voice). Kept per device; the test measures
 * how long until the first sound, the delay that matters for the assistant.
 */
export const DeviceVoice = ({ fishKey }: { fishKey: boolean }) => {
  const [pref, setPref] = useState<VoicePref>(voicePref);
  const [engines, setEngines] = useState<EngineInfo[] | null>(null);
  const [systemDefault, setSystemDefault] = useState("");
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState("");
  const [barge, setBarge] = useState<BargePref>(bargePref);

  useEffect(() => {
    if (!IN_ANDROID_APP) return;
    const off = onNativeMessage((m) => {
      if (m.type !== "tts-engines") return;
      setEngines(m.engines);
      setSystemDefault(m.default);
    });
    runNativeAction("tts-engines");
    return off;
  }, []);

  const choose = (p: VoicePref) => {
    setPref(p);
    setVoicePref(p);
    setResult("");
  };

  const test = async () => {
    setTesting(true);
    setResult("");
    const t0 = performance.now();
    let first = 0;
    const q = speechQueue(fishKey, () => (first = performance.now() - t0));
    q.push(SAMPLE);
    q.finish();
    await q.done;
    setTesting(false);
    const who = fishKey && pref.engine === "fish" ? "Fish Audio" : engines?.find((e) => e.name === (pref.pkg || systemDefault))?.label ?? "voz do aparelho";
    setResult(first ? `${who}: começou a falar em ${(first / 1000).toFixed(2)} s` : `${who}: não tocou nada`);
  };

  const option = (value: VoicePref["engine"], title: string, detail: string) => (
    <label className={`flex gap-3 rounded-lg border px-3 py-2.5 cursor-pointer ${pref.engine === value ? "border-indigo-500/60 bg-indigo-500/10" : "border-slate-800 hover:border-slate-700"}`}>
      <input type="radio" name="voice-engine" className="mt-1 accent-indigo-500" checked={pref.engine === value} onChange={() => choose({ ...pref, engine: value })} data-testid={`voice-engine-${value}`} />
      <span>
        <span className="block text-sm text-slate-200">{title}</span>
        <span className="block text-xs text-slate-500 leading-snug">{detail}</span>
      </span>
    </label>
  );

  return (
    <div className="space-y-3 rounded-xl border border-slate-800 p-4" data-testid="device-voice">
      <div>
        <h4 className="text-sm font-medium text-slate-200">Voz da Lumna neste aparelho</h4>
        <p className="text-xs text-slate-500">Vale para o modo voz e o assistente. Cada aparelho guarda a sua escolha.</p>
      </div>
      {option("fish", "Fish Audio (nuvem)", fishKey ? "A voz configurada acima. Precisa de internet." : "Configure a chave acima para usar.")}
      {option("device", IN_ANDROID_APP ? "Motor de voz do celular" : "Voz do navegador",
        IN_ANDROID_APP ? "Roda no próprio celular, sem internet. Instale um motor com voz clonada (ex.: PocketTTS) e escolha abaixo." : "A voz do sistema, pelo navegador.")}
      {pref.engine === "device" && IN_ANDROID_APP && (
        <label className="block space-y-1">
          <span className="text-xs text-slate-400">Motor</span>
          <select value={pref.pkg} onChange={(e) => choose({ ...pref, pkg: e.target.value })} data-testid="voice-engine-pkg"
            className="w-full h-10 rounded-md bg-slate-950 border border-slate-700 px-2 text-sm text-slate-200">
            <option value="">Padrão do sistema{systemDefault && engines ? ` (${engines.find((e) => e.name === systemDefault)?.label ?? systemDefault})` : ""}</option>
            {engines?.map((e) => <option key={e.name} value={e.name}>{e.label}</option>)}
          </select>
          {engines === null && <span className="text-xs text-slate-500">Buscando os motores instalados…</span>}
        </label>
      )}
      <div className="flex items-center gap-3">
        <Button variant="ghost" onClick={test} disabled={testing} className="text-amber-300" data-testid="device-voice-test">
          {testing && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />} Testar e medir
        </Button>
        {result && <span className="text-xs text-slate-400" data-testid="device-voice-result">{result}</span>}
      </div>
      {IN_ANDROID_APP && (
        <label className="block space-y-1 pt-1">
          <span className="block text-sm text-slate-200">Interromper falando</span>
          <span className="block text-xs text-slate-500 leading-snug">
            No Live Speech, fale por cima da Lumna e ela para pra te ouvir. Com fone funciona melhor; no alto-falante,
            se ela parar sozinha, baixe a sensibilidade.
          </span>
          <select value={barge} onChange={(e) => { const v = e.target.value as BargePref; setBarge(v); setBargePref(v); }} data-testid="voice-barge"
            className="w-full h-10 rounded-md bg-slate-950 border border-slate-700 px-2 text-sm text-slate-200">
            <option value="off">Desligado (só pelo toque)</option>
            <option value="low">Sensibilidade baixa (precisa falar mais alto)</option>
            <option value="mid">Sensibilidade média</option>
            <option value="high">Sensibilidade alta</option>
          </select>
        </label>
      )}
    </div>
  );
};
