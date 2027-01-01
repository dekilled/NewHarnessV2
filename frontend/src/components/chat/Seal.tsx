// The seal under an answer (the phone): one word that says how far it is proved. A tap opens the receipts.
import { ReactNode, useState } from "react";
import { Ic } from "@/components/mobile/Ic";
import { Folha } from "@/components/common/Folha";
import type { Action, Message, ToolUse } from "@/lib/types";
import { WorkBlock } from "./FluidFlow";
import { KINDS, clean, proved } from "./Proofs";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const receipt = (t: ToolUse) => (t.run ? `$ ${t.run.command}\n${t.run.output.trim().split("\n").slice(-6).join("\n")}`.trim() : t.summary);

const face = (msg: Message, actions: Action[]): { text: string; look: "" | "w" | "n" } | null => {
  const p = msg.proofs;
  const open = [...(msg.check ?? []), ...(p?.open ?? [])].length;
  const ok = p?.claims.filter(proved).length ?? 0;
  const bare = (p?.claims.length ?? 0) - ok;
  const did = (msg.tools ?? []).filter((t) => t.status === "ok").length || actions.length;
  if (bare) return { text: `${bare} sem prova`, look: "w" };
  if (open) return { text: `${open} em aberto`, look: "w" };
  if (p?.caught.length) return { text: plural(p.caught.length, "frase segurada", "frases seguradas"), look: "w" };
  if (ok) return { text: plural(ok, "prova", "provas"), look: "" };
  return did ? { text: plural(did, "ação", "ações"), look: "n" } : null;
};

export const Seal = ({ msg, actions }: { msg: Message; actions: Action[] }) => {
  const [open, setOpen] = useState(false);
  const f = face(msg, actions);
  if (!f || msg.streaming) return null;
  const p = msg.proofs;
  const left = [...(msg.check ?? []), ...(p?.open ?? [])];
  const Receipt = ({ bad, title, children }: { bad?: boolean; title: string; children?: ReactNode }) => <div className={`lm-rc ${bad ? "w" : ""}`}><b>{title}</b>{children}</div>;
  const did = (msg.tools?.length ?? 0) > 0 || actions.length > 0;
  return (
    <>
      <button type="button" className={`lm-seal ${f.look}`} onClick={() => setOpen(true)} aria-label={`${f.text}. Ver as provas`} data-testid={`proofs-btn-${msg.id}`}><Ic n={f.look === "w" ? "alerta" : "selo"} />{f.text}</button>
      <Folha open={open} onClose={() => setOpen(false)} title={p?.caught.length ? "O app segurou uma frase" : "Provas"}
        hint={p?.caught.length ? "Ela ia afirmar algo sem prova. Você não chegou a ler." : "O que ela disse e o que o app registrou."} testId="proofs-sheet">
        {p?.caught.map((x, i) => <Receipt key={`c${i}`} bad title={`${x.charAt(0).toUpperCase()}${x.slice(1)}.`}><code>O app segurou a frase, e ela respondeu de novo.</code></Receipt>)}
        {left.map((x) => <Receipt key={x} bad title={x}><code>Ficou em aberto.</code></Receipt>)}
        {p?.claims.map((c, i) => (
          <Receipt key={i} bad={!proved(c)} title={clean(c.said)}>
            {!proved(c) && <code>Sem prova nesta resposta: {KINDS[c.kind] ?? c.kind}</code>}
            {c.tools.map((id) => msg.tools?.find((t) => t.id === id)).filter((t): t is ToolUse => !!t).map((t) => <code key={t.id}>{receipt(t)}</code>)}
            {!c.tools.length && !!c.files.length && <code>{c.files.join("\n")}</code>}
          </Receipt>
        ))}
        {did && <><p className="lm-sec">Tudo o que ela fez</p><WorkBlock msg={msg} actions={actions} bare /></>}
        {!!p?.spent?.tokens && <p className="lm-hint mt-4">Esta resposta custou {p.spent.guessed ? "por volta de " : ""}US$ {p.spent.usd < 0.01 ? "0,01 ou menos" : p.spent.usd.toFixed(2).replace(".", ",")}.</p>}
      </Folha>
    </>
  );
};
