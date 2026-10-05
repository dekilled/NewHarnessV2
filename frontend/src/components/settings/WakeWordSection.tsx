import { useCallback, useEffect, useState } from "react";
import { Download, Ear, Loader2 } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { api, errMsg } from "@/lib/api";
import { wakeChanged, type WakeStatus } from "@/components/voice/WakeWord";

/**
 * "Oi Emma" on the computer (backend/wake.py): turn it on, see what is missing (the Python packages,
 * the voice model), download the model. Hidden where it can't work (the phone, a server).
 */
export const WakeWordSection = () => {
  const [s, setS] = useState<WakeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get<WakeStatus>("/wake").then((r) => setS(r.data), () => {}), []);
  useEffect(() => {
    load();
  }, [load]);
  // While the model downloads, follow the progress.
  useEffect(() => {
    if (s?.download?.state !== "downloading") return;
    const t = setInterval(load, 1000);
    return () => clearInterval(t);
  }, [s?.download?.state, load]);
  if (!s || !s.available) return null;

  const missing = Object.entries(s.deps).filter(([, ok]) => !ok).map(([k]) => k);
  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      const { data } = await api.put<WakeStatus>("/wake", { enabled: on });
      setS(data);
      wakeChanged();
      if (on && "Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const download = async () => {
    try {
      const { data } = await api.post<WakeStatus>("/wake/model");
      setS((prev) => (prev ? { ...prev, ...data } : prev));
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const dl = s.download;

  return (
    <div className="space-y-3 rounded-xl border border-slate-800 p-4" data-testid="wake-word">
      <div>
        <h4 className="text-sm font-medium text-slate-200 flex items-center gap-2"><Ear className="w-4 h-4 text-indigo-300" /> "Oi Emma" neste computador</h4>
        <p className="text-xs text-slate-500 leading-snug">
          O microfone do PC fica ouvindo só pelo nome dela ("Oi Emma" ou "Ei Emma"), sem internet e sem gravar nada. Quando ela ouve, a
          conversa por voz abre com a LUMNA aberta no navegador ou instalada como app.
        </p>
      </div>
      {missing.length > 0 && (
        <p className="text-xs text-amber-200 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2" data-testid="wake-missing">
          Falta instalar no Python do LUMNA: <code className="font-mono">pip install {missing.join(" ")}</code> e reiniciar o backend.
        </p>
      )}
      {!s.model && (
        <div className="flex items-center gap-3">
          <Button size="sm" variant="ghost" className="text-amber-300" onClick={download} disabled={dl?.state === "downloading"} data-testid="wake-download">
            {dl?.state === "downloading" ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <Download className="w-3.5 h-3.5 mr-1" />}
            {dl?.state === "downloading" ? `Baixando o modelo de voz… ${dl.progress}%` : "Baixar o modelo de voz (~40 MB)"}
          </Button>
          {dl?.state === "error" && <span className="text-xs text-rose-300">{dl.error}</span>}
        </div>
      )}
      <label className="flex items-center gap-3 text-sm text-slate-300">
        <Switch data-testid="wake-switch" checked={s.enabled} disabled={busy || missing.length > 0 || !s.model} onCheckedChange={toggle} />
        {s.enabled ? (s.running ? "Ouvindo" : "Ligado, mas parado") : "Desligado"}
      </label>
      {s.enabled && s.error && <p className="text-xs text-rose-300" data-testid="wake-error">O microfone falhou: {s.error}</p>}
      {s.enabled && s.running && (
        <p className="text-xs text-slate-500" data-testid="wake-count">
          {s.count ? `Ouviu o nome dela ${s.count}× desde que o backend ligou.` : "Ainda não ouviu o nome dela desde que o backend ligou."}
        </p>
      )}
    </div>
  );
};
