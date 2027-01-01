// The proofs screen (contract, phase 5): each thing she said in the answer, next to the receipt that supports it;
// what stayed open; and what the app held back before he saw it (backend/truth.py, ledger).
import { useState } from "react";
import { Check, ChevronRight, CircleDashed, ShieldCheck, Undo2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Message, ToolUse } from "@/lib/types";
import { ToolRow } from "./ToolTrail";

export const KINDS: Record<string, string> = {
  write: "mudança em arquivo", read: "leitura", test: "teste", lint: "lint", types: "checagem de tipos", build: "build",
  app: "app aberto", run: "comando", commit: "commit", push: "envio ao GitHub", repo: "repositório no GitHub",
  secret: "segredo no GitHub", checkout: "ramo do Git", apk: "APK do build no GitHub",
};
export const clean = (s: string) => s.replace(/[*_`#>]+/g, "").trim();
export const proved = (c: NonNullable<Message["proofs"]>["claims"][number]) => c.tools.length > 0 || c.files.length > 0;
const Title = ({ children }: { children: string }) => <h3 className="text-[12px] font-semibold text-fg-muted">{children}</h3>;

export const Proofs = ({ msg }: { msg: Message }) => {
  const [open, setOpen] = useState(false);
  const p = msg.proofs;
  if (!p || msg.streaming) return null;
  const left = [...(msg.check ?? []), ...p.open];
  if (!p.claims.length && !left.length && !p.caught.length) return null;
  const ok = p.claims.filter(proved).length;
  const bare = p.claims.length - ok;
  const tool = (id: string) => (msg.tools ?? []).find((t) => t.id === id);
  const parts = [ok && `${ok} ${ok === 1 ? "confirmada" : "confirmadas"}`, bare && `${bare} sem prova`, left.length && `${left.length} em aberto`].filter(Boolean);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} data-testid={`proofs-btn-${msg.id}`}
        className="mt-2 inline-flex items-center gap-1.5 min-h-9 max-w-full text-[12.5px] text-fg-muted hover:text-fg">
        <ShieldCheck className={`w-4 h-4 shrink-0 ${bare || left.length ? "text-warn-300" : "text-ok-300"}`} />
        <span className="truncate">Provas{parts.length > 0 && `: ${parts.join(", ")}`}</span>
        <ChevronRight className="w-3.5 h-3.5 shrink-0" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-tone-panel border-line w-screen max-w-none h-[100dvh] md:w-[92vw] md:max-w-2xl md:h-auto md:max-h-[86vh] p-0 gap-0 flex flex-col" data-testid="proofs-dialog">
          <DialogHeader className="shrink-0 space-y-0 border-b border-line pl-4 pr-12 h-14 justify-center text-left">
            <DialogTitle className="text-[15px]">Provas desta resposta</DialogTitle>
            <DialogDescription className="sr-only">O que ela disse e o registro de cada coisa</DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-6 text-[13.5px]">
            {p.claims.length > 0 && (
              <section className="space-y-3" data-testid="proofs-claims">
                <Title>O que ela disse</Title>
                {p.claims.map((c, i) => (
                  <div key={i} className="rounded-lg border border-line px-3 py-2.5 space-y-2" data-testid={`proof-${c.kind}`}>
                    <p className="text-fg leading-snug break-words">{clean(c.said)}</p>
                    <div className="flex items-center gap-1.5 text-[12px]">
                      {proved(c) ? <Check className="w-3.5 h-3.5 text-ok-300 shrink-0" /> : <CircleDashed className="w-3.5 h-3.5 text-warn-300 shrink-0" />}
                      <span className={proved(c) ? "text-ok-300" : "text-warn-200"}>{proved(c) ? `Prova: ${KINDS[c.kind] ?? c.kind}` : `Sem prova nesta resposta: ${KINDS[c.kind] ?? c.kind}`}</span>
                    </div>
                    {c.tools.map(tool).filter((t): t is ToolUse => !!t).map((t) => <ToolRow key={t.id} t={t} />)}
                    {!c.tools.length && c.files.map((f) => <code key={f} className="block font-mono text-[12px] text-fg-muted break-all">{f}</code>)}
                  </div>
                ))}
              </section>
            )}
            {left.length > 0 && (
              <section className="space-y-2" data-testid="proofs-open">
                <Title>Ficou em aberto</Title>
                {left.map((x) => <p key={x} className="flex gap-2 text-fg-soft leading-snug"><CircleDashed className="w-3.5 h-3.5 mt-0.5 text-warn-300 shrink-0" /><span className="min-w-0 break-words">{x}</span></p>)}
              </section>
            )}
            {p.caught.length > 0 && (
              <section className="space-y-2" data-testid="proofs-caught">
                <Title>O app segurou antes de você ver</Title>
                {p.caught.map((x, i) => <p key={i} className="flex gap-2 text-fg-soft leading-snug"><Undo2 className="w-3.5 h-3.5 mt-0.5 text-fg-subtle shrink-0" /><span className="min-w-0 break-words">{x.charAt(0).toUpperCase() + x.slice(1)}.</span></p>)}
                <p className="text-[12px] text-fg-subtle">Voltou para ela refazer, e a resposta que você leu é a de depois.</p>
              </section>
            )}
            {!!p.spent?.tokens && (
              <p className="text-[12px] text-fg-subtle" data-testid="proofs-spent">Esta resposta custou {p.spent.guessed ? "por volta de " : ""}US$ {p.spent.usd < 0.01 ? "0,01 ou menos" : p.spent.usd.toFixed(2).replace(".", ",")}.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
