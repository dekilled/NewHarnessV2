const MAP: Record<string, { label: string; cls: string }> = {
  proposed: { label: "PROPOSTO", cls: "bg-warn-500/10 text-warn-400 border-warn-500/30" },
  pending: { label: "AGUARDANDO APROVAÇÃO", cls: "bg-yellow-500/15 text-yellow-300 border-yellow-400/50 animate-pulse" },
  executed: { label: "EXECUTADO", cls: "bg-ok-500/10 text-ok-400 border-ok-500/30" },
  rejected: { label: "REJEITADO", cls: "bg-danger-500/10 text-danger-400 border-danger-500/30" },
  failed: { label: "FALHOU", cls: "bg-danger-500/15 text-danger-300 border-danger-500/40" },
  blocked: { label: "BLOQUEADO", cls: "bg-slate-500/15 text-fg-soft border-line-bold/40" },
  reverted: { label: "DESFEITO", cls: "bg-slate-500/15 text-fg-soft border-line-bold/40" },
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
