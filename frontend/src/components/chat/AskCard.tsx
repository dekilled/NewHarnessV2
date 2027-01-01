// "A Emma quer …": the one card that asks for his yes, in the conversation and in the panel.
import { ReactNode, useState } from "react";
import { Eye, Loader2 } from "lucide-react";
import { DiffDialog } from "@/components/common/DiffDialog";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import type { Action, ToolUse } from "@/lib/types";
import { asksFor } from "./ToolTrail";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
type Props = { title: string; why?: string; code?: string; danger?: boolean; always?: boolean; onAnswer: (allow: boolean, always: boolean) => Promise<void>; testId: string; children?: ReactNode };

const AskCard = ({ title, why, code, danger, always, onAnswer, testId, children }: Props) => {
  const [busy, setBusy] = useState(false);
  const go = async (allow: boolean, forGood = false) => {
    setBusy(true);
    try {
      await onAnswer(allow, forGood);
    } catch (e) {
      toast.error(errMsg(e));
      setBusy(false);
    }
  };
  return (
    <div className={`lm-pm ${danger ? "danger" : ""}`} data-testid={testId} role="group" aria-label={title}>
      <h3>{title}</h3>
      {code && <code data-testid="confirm-command">{code}</code>}
      <p>{why}</p>
      {children}
      <div className="lm-two">
        <button type="button" className={`lm-bt ${danger ? "r" : "y"}`} disabled={busy} onClick={() => go(true)} data-testid="tool-allow-btn">{busy && <Loader2 className="animate-spin" />}Permitir</button>
        <button type="button" className="lm-bt g" disabled={busy} onClick={() => go(false)} data-testid="tool-deny-btn">Agora não</button>
      </div>
      {always && !danger && <button type="button" className="lm-always" disabled={busy} onClick={() => go(true, true)} data-testid="tool-always-btn">Permitir sempre este comando</button>}
    </div>
  );
};

const lines = (t?: string | null) => (t ? t.split("\n").length : 0);
/** The lines of a file change, before he answers (or after: the panel's history brings the contents on the tap). */
export const SeeChange = ({ a }: { a: Action }) => {
  const [full, setFull] = useState<Action | null>(a.new_content != null ? a : null);
  const [open, setOpen] = useState(false);
  const see = async () => {
    try {
      if (!full) setFull((await api.get<Action[]>("/actions", { params: { ids: a.id } })).data[0]);
      setOpen(true);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  return (
    <>
      <button type="button" className="lm-see" onClick={see} data-testid={`action-view-diff-${a.id}`}><Eye className="w-4 h-4" />Ver a mudança{full && <span>{full.old_content ? `${lines(full.old_content)} → ${lines(full.new_content)} linhas` : `arquivo novo, ${lines(full.new_content)} linhas`}</span>}</button>
      {full && <DiffDialog open={open} onOpenChange={setOpen} path={a.path} original={full.old_content || ""} modified={full.new_content || ""} title="O que muda" />}
    </>
  );
};

/** A tool call of hers that stopped to ask. */
export const AskTool = ({ t, sessionId, onDone }: { t: ToolUse; sessionId: string | null; onDone?: () => void }) => {
  const { title, code } = asksFor(t);
  const danger = !!t.confirm?.danger;
  const why = t.confirm?.reason && !/^esta ferramenta pede/i.test(t.confirm.reason) ? (danger ? `Cuidado: ${t.confirm.reason}.` : `${cap(t.confirm.reason)}.`) : "Só faço com o seu sim.";
  return (
    <AskCard testId={`tool-confirm-${t.id}`} title={title} code={code} why={why} danger={danger} always={t.confirm?.always}
      onAnswer={async (allow, always) => {
        await api.post(`/sessions/${sessionId}/tool-decision`, { call_id: t.id, allow, always });
        onDone?.();
      }} />
  );
};

/** A change or a command left waiting after the answer. */
export const AskAction = ({ a, project, onDone }: { a: Action; project?: string; onDone: (a: Action) => void }) => {
  const cmd = a.type === "command" || a.type === "run";
  const danger = a.level === "danger";
  const [remember, setRemember] = useState(false);
  const { bumpMemory } = useApp();
  const what = a.type === "run" ? "abrir o app" : cmd ? "rodar um comando" : a.type === "delete" ? "apagar um arquivo" : a.type === "move" ? "mover um arquivo" : a.type === "git_push" ? "enviar ao GitHub" : "gravar um arquivo";
  return (
    <AskCard testId="fluid-approval" title={a.origin === "user" ? "Enviar ao GitHub?" : `A Emma quer ${what}`} code={a.type === "git_push" ? [a.command, a.new_content].filter(Boolean).join("\n") : cmd ? a.command : a.type === "move" ? `${a.command} → ${a.path}` : a.path} danger={danger} always={a.type === "command"}
      why={danger ? `Cuidado: ${a.danger || "pode estragar algo que não volta"}.` : a.origin === "user" ? `Você pediu na tela do Git${project ? `, no projeto ${project}` : ""}.` : project ? `No projeto ${project}.` : "Só faço com o seu sim."}
      onAnswer={async (allow, always) => {
        const { data } = await api.post(`/actions/${a.id}/${allow ? "approve" : "reject"}`, allow ? { always, remember } : {});
        if (allow && remember) bumpMemory();
        onDone(data);
        if (data.status === "failed" || data.status === "blocked") toast.error(data.result || "Não rodou");
      }}>
      {a.type === "edit" && <SeeChange a={a} />}
      {!cmd && <label className="lm-keep"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} data-testid={`action-remember-${a.id}`} />Registrar na memória do projeto</label>}
    </AskCard>
  );
};
