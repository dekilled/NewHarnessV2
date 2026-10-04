import { FormEvent, useCallback, useEffect, useState } from "react";
import { CalendarClock, Lightbulb, LightbulbOff, Loader2, Pencil, Radar, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";
import { api, errMsg } from "@/lib/api";

// Configurações → Dispositivos: the Yeelight lamps the Lumna controls (backend yeelight.py).
type Lamp = { id: string; name: string; custom_name: string; ip: string; model: string; power?: string; bright?: number | null; online?: boolean; error?: string;
  color_mode?: string; rgb?: number | null; ct?: number | null; colors?: boolean; temps?: boolean };
const SWATCHES: [string, string][] = [["vermelho", "#ff0000"], ["laranja", "#ff6a00"], ["amarelo", "#ffd000"], ["verde", "#00ff00"], ["ciano", "#00ffff"],
  ["azul", "#0000ff"], ["roxo", "#8000ff"], ["rosa", "#ff4fa3"]];
const WHITES: [string, string][] = [["quente", "Quente"], ["neutra", "Neutra"], ["fria", "Fria"]];
type Job = { id: string; on: boolean; label: string; names: string[] };

export const DevicesSection = () => {
  const [lamps, setLamps] = useState<Lamp[] | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [searching, setSearching] = useState(false);
  const [ip, setIp] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const apply = (data: { devices: Lamp[]; jobs: Job[] }) => {
    setLamps(data.devices);
    setJobs(data.jobs);
  };
  const load = useCallback(() => api.get("/devices", { params: { live: true } }).then(({ data }) => apply(data)).catch((e) => toast.error(errMsg(e))), []);
  useEffect(() => {
    load();
  }, [load]);

  const search = async () => {
    setSearching(true);
    try {
      const { data } = await api.post("/devices/discover");
      toast.message(data.found ? `${data.found} lâmpada(s) encontrada(s)${data.new ? `, ${data.new} nova(s)` : ""}` : "Nenhuma lâmpada respondeu. O \"Controle LAN\" está ligado no app Yeelight?");
      await load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSearching(false);
    }
  };
  const addIp = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post("/devices", { ip });
      setIp("");
      await load();
    } catch (err) {
      toast.error(errMsg(err));
    }
  };
  const power = async (l: Lamp, on: boolean) => {
    setBusy(l.id);
    try {
      const { data } = await api.post(`/devices/${l.id}/power`, { on });
      setLamps((prev) => prev?.map((x) => (x.id === l.id ? { ...x, power: data.power, bright: data.bright, online: true } : x)) ?? null);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };
  const adjust = async (l: Lamp, body: { brightness?: number; color?: string }) => {
    setBusy(l.id);
    try {
      const { data } = await api.post(`/devices/${l.id}/adjust`, body);
      setLamps((prev) => prev?.map((x) => (x.id === l.id ? { ...x, ...data, online: true } : x)) ?? null);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };
  const rename = async (e: FormEvent, l: Lamp) => {
    e.preventDefault();
    try {
      await api.patch(`/devices/${l.id}`, { name });
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(errMsg(err));
    }
  };
  const remove = async (l: Lamp) => {
    await api.delete(`/devices/${l.id}`).catch((e) => toast.error(errMsg(e)));
    load();
  };
  const cancelJob = async (j: Job) => {
    await api.delete(`/devices/jobs/${j.id}`).catch((e) => toast.error(errMsg(e)));
    load();
  };

  return (
    <div className="space-y-5 max-w-xl" data-testid="devices-section">
      <p className="text-sm text-slate-400 leading-relaxed">
        Lâmpadas <b>Yeelight</b> na mesma rede Wi-Fi. No app Yeelight, abra cada lâmpada → ⋮ → <b>Controle LAN</b> e ative. Depois peça à Lumna:{" "}
        <i>"acende a luz do quarto"</i>, <i>"apaga as luzes daqui a 30 minutos"</i>, <i>"acende a sala às 18h"</i>. Dê nomes às lâmpadas para chamar cada uma.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={search} disabled={searching} className="bg-indigo-600 hover:bg-indigo-500 text-white" data-testid="devices-search">
          {searching ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Radar className="w-4 h-4 mr-1" />} Procurar lâmpadas
        </Button>
        <form onSubmit={addIp} className="flex gap-2 flex-1 min-w-[220px]">
          <Input value={ip} onChange={(e) => setIp(e.target.value)} placeholder="ou o IP: 192.168.0.23" className="font-mono text-xs" data-testid="devices-ip" />
          <Button type="submit" variant="ghost" disabled={!ip.trim()} className="text-indigo-300 shrink-0">Adicionar</Button>
        </form>
      </div>

      {lamps === null ? (
        <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
      ) : !lamps.length ? (
        <p className="text-sm text-slate-500">Nenhuma lâmpada ainda.</p>
      ) : (
        <div className="space-y-2">
          {lamps.map((l) => {
            const on = l.power === "on";
            return (
              <div key={l.id} className="rounded-lg border border-slate-800 px-3 py-2.5 space-y-2.5" data-testid="device-item">
              <div className="flex items-center gap-3">
                {on ? <Lightbulb className="w-5 h-5 text-amber-300 shrink-0" /> : <LightbulbOff className="w-5 h-5 text-slate-500 shrink-0" />}
                <div className="flex-1 min-w-0">
                  {editing === l.id ? (
                    <form onSubmit={(e) => rename(e, l)} className="flex gap-2">
                      <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="ex.: luz do quarto" className="h-8 text-sm" data-testid="device-name-input" />
                      <Button type="submit" size="sm" className="bg-indigo-600 text-white">Salvar</Button>
                    </form>
                  ) : (
                    <button onClick={() => { setEditing(l.id); setName(l.custom_name); }} className="text-sm text-slate-200 hover:text-white inline-flex items-center gap-1.5" title="Renomear" data-testid="device-name">
                      {l.name} <Pencil className="w-3 h-3 text-slate-500" />
                    </button>
                  )}
                  <div className="text-xs text-slate-500">
                    {l.online === false ? <span className="text-amber-300">sem resposta</span> : on ? `acesa${l.bright != null ? ` · ${l.bright}%` : ""}` : "apagada"} · {l.ip}{l.model ? ` · ${l.model}` : ""}
                  </div>
                </div>
                <Button size="sm" variant="ghost" disabled={busy === l.id} onClick={() => power(l, !on)} className={on ? "text-slate-300" : "text-amber-300"} data-testid="device-toggle">
                  {busy === l.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : on ? "Apagar" : "Acender"}
                </Button>
                <button onClick={() => remove(l)} aria-label="Remover" title="Remover" className="w-8 h-8 grid place-items-center rounded text-slate-600 hover:text-rose-300"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
              {on && (
                <div className="pl-8 space-y-2" data-testid="device-controls">
                  <label className="flex items-center gap-3 text-xs text-slate-400">
                    Brilho
                    <input type="range" min={1} max={100} defaultValue={l.bright ?? 50} key={`${l.id}-${l.bright}`} disabled={busy === l.id}
                      onPointerUp={(e) => adjust(l, { brightness: Number((e.target as HTMLInputElement).value) })}
                      onKeyUp={(e) => adjust(l, { brightness: Number((e.target as HTMLInputElement).value) })}
                      className="flex-1 accent-amber-300" data-testid="device-bright" />
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {l.colors !== false && SWATCHES.map(([name, hex]) => (
                      <button key={name} onClick={() => adjust(l, { color: name })} disabled={busy === l.id} title={name} aria-label={name}
                        className="w-6 h-6 rounded-full border border-white/20 hover:scale-110 transition-transform" style={{ background: hex }} data-testid={`device-color-${name}`} />
                    ))}
                    {l.temps !== false && WHITES.map(([key, label]) => (
                      <button key={key} onClick={() => adjust(l, { color: key })} disabled={busy === l.id}
                        className="px-2 h-6 rounded-full text-[11px] border border-slate-700 text-slate-300 hover:border-amber-300/60" data-testid={`device-white-${key}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              </div>
            );
          })}
        </div>
      )}

      {!!jobs.length && (
        <div className="space-y-1.5">
          <h3 className="text-xs uppercase tracking-wider text-slate-500">Agendado</h3>
          {jobs.map((j) => (
            <div key={j.id} className="flex items-center gap-3 px-3 py-1.5 text-sm text-slate-300" data-testid="device-job">
              <CalendarClock className="w-4 h-4 text-indigo-300 shrink-0" />
              <span className="flex-1 truncate">{j.on ? "Acender" : "Apagar"} {j.names.join(", ")}</span>
              <span className="text-xs text-slate-500">{j.label}</span>
              <button onClick={() => cancelJob(j)} aria-label="Cancelar" title="Cancelar" className="w-7 h-7 grid place-items-center rounded text-slate-500 hover:text-rose-300"><X className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          <p className="text-[11px] text-slate-600">O LUMNA precisa estar rodando no horário (no celular: Configurações → Conta → Manter a LUMNA ativa).</p>
        </div>
      )}
    </div>
  );
};
