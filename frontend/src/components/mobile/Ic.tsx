// The icons of the phone's layout, drawn for it (same stroke, same corners).
const DRAW = {
  menu: '<path d="M4 8h16M4 16h10"/>',
  voz: '<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  chat: '<path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4z"/>',
  pasta: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  sino: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15z"/><path d="M10 21a2.2 2.2 0 0 0 4 0"/>',
  mais: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  volta: '<path d="M15 5l-7 7 7 7"/>',
  vai: '<path d="M9 5l7 7-7 7"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  selo: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  alerta: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M12 8v4M12 15.500v.01"/>',
  ok: '<path d="M5 13l4 4L19 7"/>',
  ativ: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  mao: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l3 3"/>',
  arq: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  art: '<rect x="6" y="2.500" width="12" height="19" rx="3"/><path d="M10 18h4"/>',
  eu: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>',
  baixa: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  abre: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  lapis: '<path d="M4 20l1-5L16 4l4 4L9 19z"/>',
  term: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 9l3 3-3 3M13 15h4"/>',
  cod: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/>',
  mem: '<path d="M12 4a4 4 0 0 0-7 3 4 4 0 0 0 0 7 4 4 0 0 0 7 4zM12 4a4 4 0 0 1 7 3 4 4 0 0 1 0 7 4 4 0 0 1-7 4z"/>',
  raio: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  aj: '<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  de: '<path d="M4 12a8 8 0 1 0 3-6L4 9M4 4v5h5"/>',
} as const;
export type IcName = keyof typeof DRAW;

export const Ic = ({ n, className = "" }: { n: IcName; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: DRAW[n] }} />
);
