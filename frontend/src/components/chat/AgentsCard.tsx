// The agents at work, over the message box: what each one does now, and his own hand on them. The talk goes on below.
import { useState } from "react";
import { Check, ChevronDown, CircleAlert, CornerDownLeft, Hourglass, Loader2, Pause, PencilLine, Play, RotateCcw, Square, X } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { api, errMsg } from "@/lib/api";
import { OPEN, type Agent, type AgentStatus } from "@/lib/agents";
import { AskTool } from "./AskCard";
import "@/components/mobile/lm.css";
import "./agents.css";

const SAID: Record<AgentStatus, string> = { running: "trabalhando", paused: "pausado", waiting: "na vez", done: "pronto", failed: "falhou", stopped: "parado" };
const Mark = ({ a }: { a: Agent }) => a.status === "running" ? (a.ask ? <CircleAlert className="w" /> : <Loader2 className="run animate-spin" />) : a.status === "done" ? <Check className="ok" />
  : a.status === "failed" ? <CircleAlert className="bad" /> : a.status === "paused" ? <Pause className="w" /> : a.status === "stopped" ? <Square /> : <Hourglass />;

const Row = ({ a, reload }: { a: Agent; reload: () => void }) => {
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const act = async (what: string, body?: object) => {
    setBusy(what);
    try {
      await api.post(`/agents/${a.id}/${what}`, body);
      if (what === "tell") setNote(null);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
      reload();
    }
  };
  const B = ({ what, label, I }: { what: string; label: string; I: typeof Play }) => (
    <button type="button" disabled={!!busy} onClick={() => act(what)} aria-label={`${label}: ${a.title}`} title={label} data-testid={`agent-${what}-${a.n}`}>{busy === what ? <Loader2 className="animate-spin" /> : <I />}</button>
  );
  const open = OPEN.has(a.status);
  const line = a.status === "waiting" ? (a.waits.length ? `espera ${a.waits.join(" e ")}` : "começa quando um terminar") : a.status === "running" ? a.line || a.now : a.why;
  return (
    <li data-testid={`agent-${a.n}`} data-status={a.status}>
      <div className="r">
        <Mark a={a} />
        <span className="t"><b>{a.title}</b><small>{[a.ask ? "espera o seu sim" : SAID[a.status], !a.ask && line, a.unread ? "recado a caminho" : ""].filter(Boolean).join(" · ")}</small></span>
        {a.status === "running" && <B what="pause" label="Pausar" I={Pause} />}
        {(a.status === "paused" || a.status === "stopped" || a.status === "failed") && <B what="resume" label="Retomar" I={Play} />}
        <button type="button" onClick={() => setNote((x) => (x === null ? "" : null))} aria-expanded={note !== null} aria-label={`Mais: ${a.title}`} title="Ajustar e mais" data-testid={`agent-more-${a.n}`}><PencilLine /></button>
      </div>
      {note !== null && (
        <div className="d">
          <form onSubmit={(e) => { e.preventDefault(); if (note.trim()) act("tell", { note: note.trim() }); }}>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="O que muda nesta parte?" aria-label={`Recado para ${a.title}`} data-testid={`agent-note-${a.n}`} />
            <button type="submit" disabled={!note.trim() || !!busy} aria-label="Mandar o recado" data-testid={`agent-tell-${a.n}`}>{busy === "tell" ? <Loader2 className="animate-spin" /> : <CornerDownLeft />}</button>
          </form>
          {a.changed.length > 0 && <p>Gravou: {a.changed.slice(-5).join(", ")}{a.changed.length > 5 ? ` e mais ${a.changed.length - 5}` : ""}</p>}
          <div className="o">
            {open && <button type="button" disabled={!!busy} onClick={() => act("stop")} data-testid={`agent-stop-${a.n}`}><Square />Parar</button>}
            <button type="button" disabled={!!busy} onClick={() => act("restart")} data-testid={`agent-restart-${a.n}`}><RotateCcw />Do zero</button>
            {!!a.spent?.usd && <span>US$ {a.spent.usd.toFixed(2).replace(".", ",")}</span>}
          </div>
        </div>
      )}
      {a.ask && <div className="lm q"><AskTool t={a.ask} sessionId={a.id} onDone={reload} /></div>}
    </li>
  );
};

/** `quiet` (on test, Developer): a small sign in its place; a tap opens the block, and a question that waits for him shows anyway.
 *  Shown while the newest job has something to follow or to take up again; finished, its reports are in the talk. */
export const AgentsCard = ({ agents, reload, quiet }: { agents: Agent[]; reload: () => void; quiet?: boolean }) => {
  const [open, setOpen] = useState(false);  // closed until he opens it; a question of theirs shows anyway
  const [hidden, setHidden] = useState("");
  const live = agents.filter((a) => OPEN.has(a.status));
  const last = agents[agents.length - 1];
  const shown = agents.filter((a) => OPEN.has(a.status) || live.some((l) => l.batch === a.batch) || (a.batch === last?.batch && agents.some((x) => x.batch === a.batch && (x.status === "failed" || x.status === "stopped"))));
  const key = shown.map((a) => a.id + a.status).join();
  if (!shown.length || (!live.length && hidden === key)) return null;
  const running = live.filter((a) => a.status === "running").length, asks = shown.filter((a) => a.ask);
  const title = asks.length ? `${asks[0].title} espera o seu sim` : running ? `${running} agente${running > 1 ? "s" : ""} trabalhando` : live.length ? "Agentes em pausa" : "Agentes parados";
  const all = async (what: "pause" | "resume") => {
    await Promise.all(live.filter((a) => a.status === (what === "pause" ? "running" : "paused")).map((a) => api.post(`/agents/${a.id}/${what}`).catch(() => {})));
    reload();
  };
  if (quiet && !open && !asks.length) {
    const sad = shown.some((a) => a.status === "failed");
    return (
      <div className="ag-sign">
        <button type="button" onClick={() => setOpen(true)} aria-expanded={false} aria-label={`${title}. Ver detalhes`} data-testid="agents-sign">
          <span>{shown.map((a) => <i key={a.id} data-status={a.status} />)}</span>{running ? "No fundo" : sad ? "Parou com erro" : live.length ? "Em pausa" : "Parado"} <small>{shown.filter((a) => a.status === "done").length}/{shown.length}</small>
        </button>
      </div>
    );
  }
  return (
    <section className="ag" aria-label="Agentes" data-testid="agents-card">
      <header>
        <button type="button" className="h" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid="agents-toggle">
          <ChevronDown className={open ? "" : "-rotate-90"} /><b>{title}</b><small>{shown.filter((a) => a.status === "done").length} de {shown.length}</small>
        </button>
        {live.length > 1 && (running ? <button type="button" onClick={() => all("pause")} data-testid="agents-pause-all"><Pause />Pausar</button> : live.some((a) => a.status === "paused") && <button type="button" onClick={() => all("resume")} data-testid="agents-resume-all"><Play />Retomar</button>)}
        {!live.length && <button type="button" onClick={() => setHidden(key)} aria-label="Fechar" data-testid="agents-close"><X /></button>}
      </header>
      {(open || asks.length > 0) && <ul>{(open ? [...asks, ...shown.filter((a) => !a.ask)] : asks).map((a) => <Row key={a.id} a={a} reload={reload} />)}</ul>}
    </section>
  );
};
