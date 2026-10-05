const MAP: Record<string, { label: string; cls: string }> = {
  proposed: { label: "PROPOSTO", cls: "bg-amber-500/10 text-amber-400 border-amber-500/30" },
  pending: { label: "AGUARDANDO APROVAÇÃO", cls: "bg-yellow-500/15 text-yellow-300 border-yellow-400/50 animate-pulse" },
  executed: { label: "EXECUTADO", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30" },
  rejected: { label: "REJEITADO", cls: "bg-rose-500/10 text-rose-400 border-rose-500/30" },
  failed: { label: "FALHOU", cls: "bg-rose-500/15 text-rose-300 border-rose-500/40" },
  blocked: { label: "BLOQUEADO", cls: "bg-slate-500/15 text-slate-300 border-slate-500/40" },
  reverted: { label: "DESFEITO", cls: "bg-slate-500/15 text-slate-300 border-slate-500/40" },
  conflict: { label: "CONFLITO", cls: "bg-orange-500/15 text-orange-300 border-orange-500/40" },
};

export const StatusBadge = ({ status, testId }: { status: string; testId?: string }) => {
  const s = MAP[status] || MAP.proposed;
  return (
    <span data-testid={testId} className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[9.5px] font-semibold tracking-wider ${s.cls}`}>
      {s.label}
    </span>
  );
};
