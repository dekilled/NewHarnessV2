import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, MessageCircleQuestion, Send } from "lucide-react";
import type { AskAnswer, AskQuestion } from "@/lib/types";

// The Emma's questions at the end of an answer (backend: the <<<HARNESS:ASK>>> block): up to 3
// questions, up to 4 options each, one question per slide. Answering sends the next message.

export type { AskAnswer, AskQuestion };

const LETTERS = ["A", "B", "C", "D"];

export const QuestionCard = ({ questions, color = "#818cf8", answered, onSubmit }: {
  questions: AskQuestion[]; color?: string; answered?: AskAnswer[] | null; onSubmit?: (answers: AskAnswer[]) => void;
}) => {
  const qs = questions.slice(0, 3).map((q) => ({ ...q, options: q.options.slice(0, 4) }));
  const [i, setI] = useState(0);
  const [picks, setPicks] = useState<string[][]>(() => qs.map(() => []));
  const [others, setOthers] = useState<string[]>(() => qs.map(() => ""));
  const touch = useRef<number | null>(null);
  if (!qs.length) return null;

  if (answered?.length) {
    return (
      <div className="my-3 rounded-xl border bg-surface-sunken/50 px-4 py-3" style={{ borderColor: `${color}40` }} data-testid="question-card-answered">
        <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider" style={{ color }}>
          <Check className="w-3.5 h-3.5" /> Você respondeu
        </div>
        <ol className="mt-2 space-y-1.5">
          {answered.map((a, n) => (
            <li key={n} className="text-sm">
              <span className="text-fg-subtle">{a.question}</span>
              <span className="block text-fg-strong">→ {[...a.choices, a.other].filter(Boolean).join(" · ")}</span>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  const q = qs[i];
  const ok = (n: number) => picks[n].length > 0 || others[n].trim().length > 0;
  const toggle = (label: string) =>
    setPicks((p) => p.map((x, n) => (n !== i ? x : q.multiple ? (x.includes(label) ? x.filter((y) => y !== label) : [...x, label]) : [label])));
  const go = (d: 1 | -1) => setI((n) => Math.min(qs.length - 1, Math.max(0, n + d)));
  const last = i === qs.length - 1;
  const submit = () => onSubmit?.(qs.map((x, n) => ({ question: x.question, choices: picks[n], other: others[n].trim() })));

  return (
    <div className="my-3 rounded-xl border bg-surface-sunken/70 overflow-hidden" style={{ borderColor: `${color}55`, boxShadow: `0 10px 40px -20px ${color}55` }} data-testid="question-card">
      <div className="flex items-center gap-2 px-4 pt-3">
        <MessageCircleQuestion className="w-4 h-4" style={{ color }} />
        <span className="text-[11px] uppercase tracking-[0.14em]" style={{ color }}>A Emma quer saber</span>
        <span className="ml-auto flex items-center gap-1.5" aria-label={`Pergunta ${i + 1} de ${qs.length}`}>
          {qs.map((_, n) => (
            <button key={n} onClick={() => setI(n)} aria-label={`Ir para a pergunta ${n + 1}`}
              className="h-1.5 rounded-full transition-all duration-300" style={{ width: n === i ? 22 : 6, background: n === i ? color : ok(n) ? `${color}88` : "#334155" }} />
          ))}
          <span className="ml-1 text-[11px] text-fg-subtle tabular-nums" data-testid="question-step">{i + 1} de {qs.length}</span>
        </span>
      </div>

      <div className="overflow-hidden"
        onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touch.current === null) return;
          const dx = e.changedTouches[0].clientX - touch.current;
          touch.current = null;
          if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        }}>
        <div className="flex transition-transform duration-300 ease-out" style={{ transform: `translateX(-${i * 100}%)` }}>
          {qs.map((x, n) => (
            <section key={n} className="w-full shrink-0 px-4 pt-3 pb-1" aria-hidden={n !== i} data-testid={`question-slide-${n}`}>
              <h3 className="text-[15px] font-semibold text-fg-strong leading-snug">{x.question}</h3>
              {x.context && <p className="mt-1 text-xs text-fg-muted leading-relaxed">{x.context}</p>}
              <p className="mt-1 text-[11px] text-fg-subtle">{x.multiple ? "Escolha uma ou mais" : "Escolha uma"}</p>
              <div className="mt-2 space-y-1.5">
                {x.options.map((o, k) => {
                  const sel = picks[n].includes(o.label);
                  return (
                    <button key={k} onClick={() => n === i && toggle(o.label)} tabIndex={n === i ? 0 : -1} data-testid={`question-option-${n}-${k}`} data-selected={sel}
                      className="w-full flex items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors"
                      style={sel ? { borderColor: color, background: `${color}1a` } : { borderColor: "#1e293b" }}>
                      <span className={`mt-0.5 w-6 h-6 shrink-0 grid place-items-center text-[11px] font-semibold ${x.multiple ? "rounded-md" : "rounded-full"}`}
                        style={sel ? { background: color, color: "#0b0a14" } : { border: "1px solid #334155", color: "#94a3b8" }}>
                        {sel ? <Check className="w-3.5 h-3.5" /> : LETTERS[k]}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm text-fg-strong">{o.label}</span>
                        {o.description && <span className="block text-xs text-fg-muted leading-snug mt-0.5">{o.description}</span>}
                      </span>
                    </button>
                  );
                })}
                <input value={others[n]} onChange={(e) => setOthers((p) => p.map((v, m) => (m === n ? e.target.value : v)))} tabIndex={n === i ? 0 : -1}
                  placeholder="Outra resposta…" data-testid={`question-other-${n}`}
                  className="w-full h-10 rounded-lg border border-dashed border-line-strong bg-transparent px-3 text-sm text-fg-strong placeholder:text-fg-subtle focus:outline-none"
                  style={others[n] ? { borderColor: color } : undefined} />
              </div>
            </section>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2 px-4 py-3">
        {i > 0 && (
          <button onClick={() => go(-1)} className="inline-flex items-center gap-1 h-9 px-3 rounded-lg text-xs text-fg-soft hover:bg-surface-raised/60" data-testid="question-back">
            <ArrowLeft className="w-3.5 h-3.5" /> Voltar
          </button>
        )}
        {last ? (
          <button onClick={submit} disabled={!qs.every((_, n) => ok(n))} data-testid="question-send"
            className="ml-auto inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-xs font-semibold text-fg-inverse disabled:opacity-40" style={{ background: color }}>
            <Send className="w-3.5 h-3.5" /> Enviar respostas
          </button>
        ) : (
          <button onClick={() => go(1)} disabled={!ok(i)} data-testid="question-next"
            className="ml-auto inline-flex items-center gap-1 h-9 px-4 rounded-lg text-xs font-semibold text-fg-inverse disabled:opacity-40" style={{ background: color }}>
            Próxima <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
