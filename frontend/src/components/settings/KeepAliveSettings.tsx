import { useEffect, useState } from "react";
import { BatteryCharging, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { onNativeMessage, runNativeAction } from "@/lib/nativeApp";

/**
 * Android app only: "Manter a LUMNA ativa" (see KeepAlive.kt). The backend stays on in the background,
 * starts with the phone and comes back if it stops, so the assistant answers at once.
 */
export const KeepAliveSettings = () => {
  const [state, setState] = useState<{ on: boolean; battery_exempt: boolean } | null>(null);
  useEffect(() => {
    const off = onNativeMessage((m) => {
      if (m.type === "keep-alive") setState({ on: m.on, battery_exempt: m.battery_exempt });
    });
    runNativeAction("keep-alive-query");
    return off;
  }, []);
  if (!state) return null;

  return (
    <div className="space-y-3 border-t border-slate-800 pt-6" data-testid="keep-alive">
      <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2"><BatteryCharging className="w-4 h-4 text-indigo-300" /> Manter a LUMNA ativa</h3>
      <label className="flex items-start gap-3 text-sm text-slate-300">
        <Switch data-testid="keep-alive-switch" checked={state.on} onCheckedChange={(v: boolean) => runNativeAction(v ? "keep-alive-on" : "keep-alive-off")} className="mt-0.5" />
        <span className="leading-snug">
          O backend continua ligado em segundo plano, liga junto com o celular e volta sozinho se cair. O assistente responde na hora, sem "acordando…".
          <span className="block text-xs text-slate-500 mt-1">Gasta um pouco mais de bateria.</span>
        </span>
      </label>
      {state.on && (
        <div className="space-y-2 rounded-lg border border-slate-800 p-3 text-xs">
          {state.battery_exempt ? (
            <p className="flex items-center gap-2 text-emerald-300" data-testid="keep-alive-exempt"><Check className="w-3.5 h-3.5" /> Liberada da economia de bateria do Android</p>
          ) : (
            <div className="flex items-center gap-2">
              <span className="flex-1 text-amber-200">O Android ainda pode pausar a LUMNA para economizar bateria.</span>
              <Button size="sm" variant="ghost" className="text-amber-300 shrink-0" onClick={() => runNativeAction("battery-exemption")} data-testid="keep-alive-exempt-btn">Liberar</Button>
            </div>
          )}
          <div className="flex items-center gap-2 text-slate-400">
            <span className="flex-1">Samsung e alguns outros: em <b>Bateria</b>, deixe a LUMNA em <b>"Sem restrições"</b> (ou em "Apps que nunca suspendem").</span>
            <Button size="sm" variant="ghost" className="text-indigo-300 shrink-0" onClick={() => runNativeAction("app-settings")}>Abrir ajustes</Button>
          </div>
        </div>
      )}
    </div>
  );
};
