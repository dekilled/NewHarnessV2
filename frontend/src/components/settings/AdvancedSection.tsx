// Ajustes → Avançado: what the fluid conversation keeps out of the way. The modes (the types of
// project) and the actions under the conversation (Chat, Planner, Build) are tuned here.
import { Link } from "react-router-dom";
import { ArrowRight, Layers } from "lucide-react";

export const AdvancedSection = () => (
  <div className="space-y-4" data-testid="advanced-section">
    <Link to="/modos" data-testid="advanced-modes-link"
      className="flex items-center gap-4 rounded-xl border border-line bg-tone-panel/70 p-4 hover:border-line-strong transition-colors">
      <span className="w-10 h-10 grid place-items-center rounded-lg bg-brand-500/10 text-brand-300 shrink-0"><Layers className="w-5 h-5" /></span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm text-fg-strong">Modos e ações</span>
        <span className="block text-xs text-fg-muted mt-0.5">Os tipos de projeto (Código, História, Estudo…) e as ações por baixo da conversa: foco, ferramentas, instruções e quais ações cada tipo tem. Trocar o tipo de um projeto também é por aqui.</span>
      </span>
      <ArrowRight className="w-4 h-4 text-fg-subtle shrink-0" />
    </Link>
  </div>
);
