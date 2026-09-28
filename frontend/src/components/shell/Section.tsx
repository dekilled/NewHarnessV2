import { ReactNode, useState } from "react";
import { ChevronRight } from "lucide-react";

export const Section = ({ title, id, action, children, defaultOpen = true, count }: {
  title: string; id: string; action?: ReactNode; children: ReactNode; defaultOpen?: boolean; count?: number;
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-slate-800/80" data-testid={`sidebar-section-${id}`}>
      <div className="flex items-center justify-between px-3 h-9">
        <button onClick={() => setOpen(!open)} className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-slate-400 hover:text-slate-200 transition-colors" data-testid={`sidebar-section-toggle-${id}`}>
          <ChevronRight className={`w-3 h-3 transition-transform ${open ? "rotate-90" : ""}`} />
          {title}
          {count !== undefined && <span className="text-slate-600 font-mono normal-case tracking-normal">{count}</span>}
        </button>
        {action}
      </div>
      {open && <div className="pb-2">{children}</div>}
    </section>
  );
};
