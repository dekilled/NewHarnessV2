import { useCallback, useEffect, useState } from "react";
import { Cpu, Download, Loader2, Trash2 } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";

type Status = {
  available: boolean;
  stt: { installed: boolean; sizes: string[] };
  tts: { installed: boolean; voices: string[]; emma: boolean };
  job: { what: "stt" | "tts" | null; state: "idle" | "running" | "done" | "error"; log: string[]; error: string };
};

const SIZE_LABEL: Record<string, string> = { base: "base (~150 MB, rápido)", small: "small (~470 MB, mais preciso)", medium: "medium (~1,5 GB, o mais preciso)" };

/**
 * The PC's own voice (backend/local_voice.py): Whisper hears, Pocket TTS speaks — offline and free once
 * installed. Installs on demand, picks the engine for each side, clones Emma's voice from a sample.
 */
export const LocalVoiceSection = () => {
  const { settings, refreshConfig } = useApp();
  const [s, setS] = useState<Status | null>(null);
  const [sample, setSample] = useState<File | null>(null);
  const [token, setToken] = useState("");
  const [cloning, setCloning] = useState(false);
  const load = useCallback(() => api.get<Status>("/local-voice").then((r) => setS(r.data), () => {}), []);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (s?.job.state !== "running") return;
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [s?.job.state, load]);
  useEffect(() => {
    if (s?.job.state === "done") refreshConfig();
  }, [s?.job.state, refreshConfig]);
  if (!s?.available || !settings) return null;
  const v = settings.voice;

  const save = async (patch: Partial<typeof v>) => {
    try {
      await api.put("/settings", { voice: patch });
      refreshConfig();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const install = async (what: "stt" | "tts") => {
    try {
      setS((await api.post<Status>("/local-voice/install", { what })).data);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const clone = async () => {
    if (!sample || !token.trim()) return;
    setCloning(true);
    try {
      const form = new FormData();
      form.append("audio", sample);
      form.append("hf_token", token.trim());
      setS((await api.post<Status>("/local-voice/clone", form)).data);
      setToken("");
      await save({ local_voice: "emma" });
      toast.success("Voz da Emma pronta");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setCloning(false);
    }
  };
  const busy = s.job.state === "running";
  const engine = (side: "tts_engine" | "stt_engine", ready: boolean, testid: string) => (
    <select value={v[side]} onChange={(e) => save({ [side]: e.target.value } as Partial<typeof v>)} data-testid={testid}
      className="w-full h-10 rounded-md bg-slate-950 border border-slate-700 px-2 text-sm text-slate-200">
      <option value="fish">Fish Audio (nuvem)</option>
      <option value="local" disabled={!ready}>Neste computador{ready ? "" : " (instale abaixo)"}</option>
    </select>
  );
  const installBtn = (what: "stt" | "tts", label: string) => (
    <Button size="sm" variant="ghost" className="text-amber-300" disabled={busy} onClick={() => install(what)} data-testid={`local-voice-install-${what}`}>
      {busy && s.job.what === what ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <Download className="w-3.5 h-3.5 mr-1" />} {label}
    </Button>
  );

  return (
    <div className="space-y-4 rounded-xl border border-slate-800 p-4" data-testid="local-voice">
      <div>
        <h4 className="text-sm font-medium text-slate-200 flex items-center gap-2"><Cpu className="w-4 h-4 text-indigo-300" /> Voz neste computador</h4>
        <p className="text-xs text-slate-500 leading-snug">
          Whisper para ouvir e Pocket TTS para falar, rodando no processador do PC: sem internet e sem custo depois de instalados.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <span className="text-xs text-slate-400">Ouvir (o que você fala)</span>
          {engine("stt_engine", s.stt.installed, "local-voice-stt-engine")}
          {s.stt.installed ? (
            <select value={v.whisper_model} onChange={(e) => save({ whisper_model: e.target.value })} data-testid="local-voice-whisper-size"
              className="w-full h-10 rounded-md bg-slate-950 border border-slate-700 px-2 text-sm text-slate-200">
              {s.stt.sizes.map((z) => <option key={z} value={z}>Whisper {SIZE_LABEL[z] ?? z}</option>)}
            </select>
          ) : installBtn("stt", "Instalar Whisper (~400 MB)")}
        </div>
        <div className="space-y-2">
          <span className="text-xs text-slate-400">Falar (a voz da Emma)</span>
          {engine("tts_engine", s.tts.installed, "local-voice-tts-engine")}
          {s.tts.installed ? (
            <select value={v.local_voice || (s.tts.emma ? "emma" : s.tts.voices[0])} onChange={(e) => save({ local_voice: e.target.value })} data-testid="local-voice-voice"
              className="w-full h-10 rounded-md bg-slate-950 border border-slate-700 px-2 text-sm text-slate-200">
              {s.tts.voices.map((n) => <option key={n} value={n}>{n === "emma" ? "Emma (clonada)" : `${n} (voz pronta, masculina)`}</option>)}
            </select>
          ) : installBtn("tts", "Instalar Pocket TTS (~1 GB)")}
        </div>
      </div>

      {busy || s.job.state === "error" ? (
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2 font-mono text-[11px] text-slate-500 max-h-28 overflow-y-auto" data-testid="local-voice-log">
          {s.job.error && <p className="text-rose-300">{s.job.error}</p>}
          {s.job.log.map((l, i) => <p key={i}>{l}</p>)}
        </div>
      ) : null}

      {s.tts.installed && (
        <div className="space-y-2 border-t border-slate-800 pt-3" data-testid="local-voice-clone">
          <span className="block text-sm text-slate-200">Voz da Emma</span>
          {s.tts.emma ? (
            <div className="flex items-center gap-3 text-xs text-emerald-300">
              Clonada e guardada neste computador.
              <Button size="sm" variant="ghost" className="text-slate-400" onClick={async () => setS((await api.delete<Status>("/local-voice/emma")).data)}>
                <Trash2 className="w-3.5 h-3.5 mr-1" /> Apagar
              </Button>
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-500 leading-snug">
                Uma amostra de 10 a 30 segundos da Emma falando (WAV, sem música nem ruído). A Kyutai libera a clonagem só para quem
                aceita os termos: entre em <span className="text-slate-300">huggingface.co/kyutai/pocket-tts</span> com a sua conta, aceite e
                crie um token (leitura). O token é usado só agora e não fica guardado.
              </p>
              <input type="file" accept="audio/*" onChange={(e) => setSample(e.target.files?.[0] ?? null)} className="block text-xs text-slate-400" data-testid="local-voice-sample" />
              <div className="flex gap-2">
                <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Token do Hugging Face (hf_…)" className="font-mono text-xs" data-testid="local-voice-hf-token" />
                <Button onClick={clone} disabled={!sample || !token.trim() || cloning} className="bg-indigo-600 hover:bg-indigo-500 text-white shrink-0" data-testid="local-voice-clone-btn">
                  {cloning && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />} Clonar
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
