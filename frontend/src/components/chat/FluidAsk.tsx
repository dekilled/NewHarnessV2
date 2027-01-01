// Fluid conversation: when the user's words could mean planning or building ("bora?"), a short question
// floats above the composer — never inside the text. A number key or a tap answers; Esc closes it.
import { useEffect } from "react";
import { X } from "lucide-react";
import type { IntentOption } from "@/lib/fluid";

export const FluidAsk = ({ text, options, onPick, onClose }: { text: string; options: IntentOption[]; onPick: (o: IntentOption) => void; onClose: () => void }) => {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      const n = Number(e.key);
      const typing = (e.target as HTMLElement)?.closest?.("textarea, input");
      if (!typing && n >= 1 && n <= options.length) onPick(options[n - 1]);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [options, onPick, onClose]);
  return (
    <div className="mx-3 md:mx-0 mb-2 rounded-2xl border border-line-strong bg-tone-panel/95 backdrop-blur px-4 pt-3 pb-3 shadow-[0_-12px_40px_rgba(0,0,0,0.35)] rise" data-testid="fluid-ask" role="dialog" aria-label={text}>
      <div className="flex items-center gap-2 mb-2">
        <span className="text-brand-300 font-semibold">?</span>
        <span className="text-[13.5px] font-semibold text-fg-strong">{text}</span>
        <button onClick={onClose} aria-label="Fechar" className="ml-auto w-7 h-7 grid place-items-center rounded-md text-fg-subtle hover:text-fg"><X className="w-4 h-4" /></button>
      </div>
      <div className="space-y-1.5">
        {options.map((o, i) => (
          <button key={o.key} onClick={() => onPick(o)} data-testid={`fluid-ask-${o.key}`}
            className="w-full flex items-start gap-3 text-left rounded-xl border border-line hover:border-brand-500/50 hover:bg-brand-500/5 px-3 py-2.5 transition-colors">
            <span className="w-5 h-5 shrink-0 grid place-items-center rounded-md bg-surface-raised text-[11px] text-fg-muted">{i + 1}</span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-fg">{o.label}</span>
              <span className="block text-[12px] text-fg-muted">{o.desc}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="mt-2 text-[11.5px] text-fg-subtle">Ou responde do seu jeito na caixa abaixo.</p>
    </div>
  );
};
