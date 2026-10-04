import { useEffect, useState } from "react";
import { Ear, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { onNativeMessage, runNativeAction, type NativeMessage } from "@/lib/nativeApp";

type Wake = Extract<NativeMessage, { type: "wake" }>;

/**
 * "Oi Emma" on the phone (android WakeWord.kt): the microphone listens offline for her name and the
 * assistant panel opens over any app. Needs LUMNA as the digital assistant and the voice model (~40 MB).
 */
export const PhoneWakeSection = () => {
  const [w, setW] = useState<Wake | null>(null);
  useEffect(() => {
    const off = onNativeMessage((m) => m.type === "wake" && setW(m));
    runNativeAction("wake-query");
    return off;
  }, []);
  if (!w) return null;
  const downloading = w.progress >= 0;

  return (
    <div className="space-y-3 rounded-xl border border-slate-800 p-4" data-testid="phone-wake">
      <div>
        <h4 className="text-sm font-medium text-slate-200 flex items-center gap-2"><Ear className="w-4 h-4 text-indigo-300" /> "Oi Emma" neste celular</h4>
        <p className="text-xs text-slate-500 leading-snug">
          O microfone fica ouvindo só pelo nome dela ("Oi Emma" ou "Ei Emma"), sem internet e sem gravar nada, e o painel da Emma abre
          por cima de qualquer app. Fica uma notificação fixa e o indicador do microfone aceso; gasta um pouco de bateria.
        </p>
      </div>
      {!w.assistant && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-xs" data-testid="phone-wake-assistant">
          <span className="flex-1 text-amber-200">Para o painel abrir sozinho, a LUMNA precisa ser o app de assistente digital do celular.</span>
          <Button size="sm" variant="ghost" className="text-amber-300 shrink-0" onClick={() => runNativeAction("assistant-settings")}>Escolher</Button>
        </div>
      )}
      <label className="flex items-center gap-3 text-sm text-slate-300">
        <Switch data-testid="phone-wake-switch" checked={w.on} disabled={downloading} onCheckedChange={(v: boolean) => runNativeAction(v ? "wake-on" : "wake-off")} />
        {downloading ? (
          <span className="flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Baixando o modelo de voz… {w.progress}%</span>
        ) : w.on ? (w.running ? "Ouvindo" : "Ligado (começa quando o app abrir)") : `Desligado${w.model ? "" : " · baixa o modelo de voz (~40 MB) ao ligar"}`}
      </label>
      {w.error && <p className="text-xs text-rose-300" data-testid="phone-wake-error">{w.error}</p>}
    </div>
  );
};
