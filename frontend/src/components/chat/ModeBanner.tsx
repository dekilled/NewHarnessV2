import { Check, X } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { useFluid } from "@/lib/fluid";
import { useLook } from "@/lib/modeLook";

export const ModeBanner = ({ onPick }: { onPick: (t: string) => void }) => {
  const { mode, activeProject } = useApp();
  const m = useLook();
  const fluid = useFluid();
  const Icon = m.icon;
  return (
    <div className="max-w-2xl rise" data-testid={`mode-empty-state-${mode}`}>
      <div className="inline-flex items-center gap-2 text-[10.5px] uppercase tracking-[0.18em]" style={{ color: m.hex }}>
        <Icon className="w-3.5 h-3.5" /> {m.tagline}
      </div>
      <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-fg-strong mt-3">
        {m.name}
        <span style={{ color: m.hex }}>.</span>
      </h1>
      <p className="text-sm text-fg-muted mt-3 max-w-lg leading-relaxed">
        {activeProject ? <>Projeto <span className="text-fg">{activeProject.name}</span> — memória e RAG ativos.</> : fluid ? "Conversa livre. Ela lê qualquer projeto seu daqui, e o que mudar fica na pasta do projeto." : "Sem projeto: conversa livre, sem acesso a arquivos."}
      </p>
      <div className="flex flex-wrap gap-2 mt-5">
        {m.caps.map((c) => (
          <span key={c.label} className={`inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded border ${c.ok ? "" : "border-line text-fg-subtle line-through decoration-slate-600"}`}
            style={c.ok ? { color: m.hex, borderColor: `${m.hex}66`, background: `${m.hex}1a` } : undefined}>
            {c.ok ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />} {c.label}
          </span>
        ))}
      </div>
      <div className="mt-8 space-y-1.5">
        {m.suggestions.map((s, i) => (
          <button key={s} data-testid={`mode-suggestion-${i}`} onClick={() => onPick(s)} className="group block w-full text-left text-sm text-fg-muted hover:text-fg-strong py-1.5 border-b border-line/70 transition-colors" style={{ animationDelay: `${i * 60}ms` }}>
            <span className="text-fg-faint group-hover:text-fg-muted font-mono mr-2">0{i + 1}</span>{s}
          </button>
        ))}
      </div>
    </div>
  );
};
