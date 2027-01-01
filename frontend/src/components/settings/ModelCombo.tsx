import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

/** The model field: type to search, but the list always has every model the provider offers.
 *  Opening it shows the whole list (the current one marked); typing brings the matches to the top
 *  and keeps the rest below, so picking another model never needs the field cleared first. */
export const ModelCombo = ({ value, models, onChange, placeholder = "modelo", testId, className = "" }: {
  value: string; models: string[]; onChange: (v: string) => void; placeholder?: string; testId?: string; className?: string;
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);  // null: not typed since it opened (no filter)
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const { matches, rest } = useMemo(() => {
    const all = Array.from(new Set(models));
    const q = (query ?? "").trim().toLowerCase();
    if (!q) return { matches: [] as string[], rest: all };
    const words = q.split(/[\s:/_-]+/).filter(Boolean);
    const score = (m: string) => {
      const t = m.toLowerCase();
      if (t === q) return 0;
      if (t.startsWith(q)) return 1;
      if (t.includes(q)) return 2;
      return words.every((w) => t.includes(w)) ? 3 : 9;
    };
    const ranked = all.map((m) => [m, score(m)] as const);
    return {
      matches: ranked.filter(([, s]) => s < 9).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([m]) => m),
      rest: ranked.filter(([, s]) => s === 9).map(([m]) => m),
    };
  }, [models, query]);
  const items = [...matches, ...rest];

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  useEffect(() => {
    // On a phone the keyboard takes half the screen: the field goes up, so the list fits below it.
    if (!open || window.innerWidth >= 640) return;
    const up = () => box.current?.scrollIntoView({ block: "start" });
    up();
    window.visualViewport?.addEventListener("resize", up);  // the keyboard opens a moment later
    return () => window.visualViewport?.removeEventListener("resize", up);
  }, [open]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${hi}"]`)?.scrollIntoView({ block: "nearest" });
  }, [hi]);

  const show = () => {
    setOpen(true);
    setQuery(null);
    setHi(Math.max(0, models.indexOf(value)));
  };
  const pick = (m: string) => {
    onChange(m);
    setOpen(false);
    setQuery(null);
  };

  return (
    <div ref={box} className={`relative min-w-0 scroll-mt-20 ${className}`}>
      <div className="cfg-combo flex items-center bg-surface-sunken border border-line rounded focus-within:border-brand-500">
        <input data-testid={testId} value={query ?? value} placeholder={placeholder} autoComplete="off" spellCheck={false}
          onFocus={show}
          onChange={(e) => {
            setQuery(e.target.value);
            onChange(e.target.value);  // a model not in the list can still be typed
            setOpen(true);
            setHi(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(items.length - 1, h + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
            else if (e.key === "Enter" && open && items[hi]) { e.preventDefault(); pick(items[hi]); }
            else if (e.key === "Escape") setOpen(false);
          }}
          className="flex-1 min-w-0 bg-transparent px-2 py-1.5 text-xs font-mono focus:outline-none" />
        <button type="button" tabIndex={-1} aria-label="Ver todos os modelos" onMouseDown={(e) => { e.preventDefault(); open ? setOpen(false) : show(); }}
          className="px-1.5 text-fg-subtle hover:text-fg" data-testid={testId ? `${testId}-toggle` : undefined}>
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
      {open && items.length > 0 && (
        <ul ref={list} className="absolute z-50 mt-1 w-full max-h-64 overflow-y-auto thin-scroll rounded-md border border-line bg-tone-panel shadow-xl py-1 text-xs font-mono"
          data-testid={testId ? `${testId}-list` : undefined}>
          {matches.length > 0 && <li className="px-2.5 pt-1 pb-0.5 text-[10.5px] uppercase tracking-wider text-fg-subtle font-sans">Parecidos</li>}
          {items.map((m, i) => (
            <li key={m}>
              {i === matches.length && matches.length > 0 && rest.length > 0 && (
                <div className="px-2.5 pt-2 pb-0.5 mt-1 border-t border-line/70 text-[10.5px] uppercase tracking-wider text-fg-subtle font-sans">Todos os modelos</div>
              )}
              <button type="button" data-i={i} onMouseDown={(e) => { e.preventDefault(); pick(m); }} onMouseEnter={() => setHi(i)}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-left ${i === hi ? "bg-surface-raised text-fg-strong" : "text-fg-soft"}`}>
                <span className="w-3.5 shrink-0">{m === value && <Check className="w-3.5 h-3.5 text-brand-300" />}</span>
                <span className="min-w-0 break-all">{m}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && items.length === 0 && (
        <p className="absolute z-50 mt-1 w-full rounded-md border border-line bg-tone-panel shadow-xl px-2.5 py-2 text-xs text-fg-muted" data-testid={testId ? `${testId}-empty` : undefined}>
          Nenhum modelo na lista. Escolha um provedor primeiro, ou digite o nome do modelo.
        </p>
      )}
    </div>
  );
};
