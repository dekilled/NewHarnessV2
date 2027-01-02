// Ajustes → Developer: what is still on test, by area, each one with its own switch. Off, the app is as it was.
// A feature leaves this screen when Eric says so: take it out of AREAS and give it its place in the app.
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import type { Settings } from "@/lib/types";

type Feature = { key: "agents" | "agents_quiet" | "duo"; title: string; about: string; note?: (s: Settings) => string | false; at?: { to: string; label: string } };
const AREAS: { title: string; about: string; items: Feature[] }[] = [
  { title: "Projetos", about: "Como ela trabalha dentro de um projeto", items: [
    { key: "agents", title: "Vários agentes ao mesmo tempo", about: "Dentro de um projeto, a Emma divide o trabalho entre agentes e a conversa continua livre: o que você escrever no meio ajusta o que eles estão fazendo, e dá para pausar, retomar, parar ou refazer cada um.",
      note: (s) => s.duo ? "Com “modelos separados” ligado, os agentes não entram: os dois ainda não andam juntos." : s.sandbox_profile === "safe" && "No perfil Observar ela não mexe em nada, então os agentes também não entram." },
    { key: "agents_quiet", title: "Sinal discreto no lugar do bloco", about: "Em vez do bloco dos agentes, uma linha pequena com um pontinho para cada parte. Um toque abre o bloco, e um pedido de permissão aparece sempre.",
      note: (s) => !s.agents && "Só aparece com “Vários agentes ao mesmo tempo” ligado." },
  ] },
  { title: "Modelos", about: "Quem conversa e quem trabalha", items: [
    { key: "duo", title: "Conversa e trabalho em modelos separados", about: "Um modelo conversa com você e outro faz o trabalho. Os modelos e a chave continuam em Roteamento.", at: { to: "/config?tab=routing", label: "Escolher em Roteamento" } },
  ] },
];

const Item = ({ f }: { f: Feature }) => {
  const { settings, refreshConfig } = useApp();
  const [busy, setBusy] = useState(false);
  const turn = async (on: boolean) => {
    setBusy(true);
    try {
      await api.put("/settings", { [f.key]: on });
      await refreshConfig();
      toast.success(on ? "Ligado, em teste" : "Desligado: tudo como antes");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const on = !!settings?.[f.key];
  const note = settings && on && f.note?.(settings);
  return (
    <div className="border border-line rounded-lg p-3 bg-surface/50" data-testid={`dev-${f.key}`}>
      <label className={`flex items-center gap-3 ${f.at ? "" : "cursor-pointer"}`}>
        <span className="flex-1 min-w-0">
          <span className="block text-sm text-fg-strong font-medium">{f.title}</span>
          <span className="block text-[12px] text-fg-muted mt-0.5">{f.about}</span>
          {note && <span className="block text-[12px] text-warn-300 mt-1" data-testid={`dev-note-${f.key}`}>{note}</span>}
        </span>
        {f.at ? <span className="text-[12px] text-fg-muted" data-testid={`dev-state-${f.key}`}>{on ? "Ligado" : "Desligado"}</span>
          : <Switch checked={on} disabled={busy || !settings} onCheckedChange={turn} aria-label={f.title} data-testid={`dev-switch-${f.key}`} />}
      </label>
      {f.at && <a href={f.at.to} className="mt-2 inline-flex items-center gap-1.5 min-h-[44px] text-[13px] text-brand-300" data-testid={`dev-open-${f.key}`}>{f.at.label} <ArrowRight className="w-4 h-4" /></a>}
    </div>
  );
};

export const DeveloperSection = () => (
  <div className="space-y-6" data-testid="developer-section">
    <p className="text-[13px] text-fg-muted">Funções em teste, separadas por área. Desligada, o app fica como sempre foi. Quando você aprovar uma, ela sai daqui e ganha o lugar dela no app.</p>
    {AREAS.map((a) => (
      <section key={a.title} className="space-y-2" aria-label={a.title}>
        <h3 className="text-[15px] font-semibold text-fg-strong">{a.title}</h3>
        <p className="text-[12px] text-fg-subtle !mt-0">{a.about}</p>
        {a.items.map((f) => <Item key={f.key} f={f} />)}
      </section>
    ))}
  </div>
);
