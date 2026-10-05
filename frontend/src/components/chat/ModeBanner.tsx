import { Check, X } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { useLook } from "@/lib/modeLook";

export const ModeBanner = ({ onPick }: { onPick: (t: string) => void }) => {
  const { mode, activeProject } = useApp();
  const m = useLook();
  const Icon = m.icon;
  return (
    <div className="max-w-2xl rise" data-testid={`mode-empty-state-${mode}`}>
      <div className="inline-flex items-center gap-2 text-[10.5px] uppercase tracking-[0.18em]" style={{ color: m.hex }}>
        <Icon className="w-3.5 h-3.5" /> {m.tagline}
      </div>
      <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-100 mt-3">
        {m.name}
        <span style={{ color: m.hex }}>.</span>
      </h1>
      <p className="text-sm text-slate-400 mt-3 max-w-lg leading-relaxed">
        {activeProject ? <>Projeto <span className="text-slate-200">{activeProject.name}</span> — memória e RAG ativos.</> : "Sem projeto: conversa livre, sem acesso a arquivos."}
      </p>
      <div className="flex flex-wrap gap-2 mt-5">
        {m.caps.map((c) => (
          <span key={c.label} className={`inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded border ${c.ok ? "" : "border-slate-800 text-slate-500 line-through decoration-slate-600"}`}
            style={c.ok ? { color: m.hex, borderColor: `${m.hex}66`, background: `${m.hex}1a` } : undefined}>
            {c.ok ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />} {c.label}
          </span>
        ))}
      </div>
      <div className="mt-8 space-y-1.5">
        {m.suggestions.map((s, i) => (
          <button key={s} data-testid={`mode-suggestion-${i}`} onClick={() => onPick(s)} className="group block w-full text-left text-sm text-slate-400 hover:text-slate-100 py-1.5 border-b border-slate-800/70 transition-colors" style={{ animationDelay: `${i * 60}ms` }}>
            <span className="text-slate-600 group-hover:text-slate-400 font-mono mr-2">0{i + 1}</span>{s}
          </button>
        ))}
      </div>
    </div>
  );
};
