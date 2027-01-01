import { PointerEvent, useRef } from "react";
import { useSwitchItems } from "@/components/shell/ModeSwitcher";
import { useApp } from "@/context/AppContext";
import { useFluid } from "@/lib/fluid";
import { hideNav, useNavHidden, useNavWay } from "@/lib/navBar";

const PULL = 14;  // px of drag that count: more than a shaky tap
const SIDE = 24;  // …and sideways, to change the action

/** The grip over the message box: drag down hides the bottom bar, drag up shows it (a tap does either).
 *  It sits above the box, away from the strip at the bottom edge that Android keeps for its own gesture.
 *  With the fluid conversation off, a drag to the side goes to the next or the previous action (Chat, Plan, Build). */
export const NavGrip = () => {
  const hidden = useNavHidden();
  const way = useNavWay();
  const fluid = useFluid();
  const { mode, modeId, setMode } = useApp();
  const items = useSwitchItems(false).filter((x) => !x.locked);
  const swipes = !fluid && items.length > 1;
  const at = Math.max(0, items.findIndex((x) => x.key === (mode === "workspace" ? "workspace" : modeId)));
  const cycle = (dir: 1 | -1) => { const n = items[(at + dir + items.length) % items.length]; if (n) setMode(n.engine, n.key); };
  const from = useRef<{ x: number; y: number; done: boolean } | null>(null);
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    from.current = { x: e.clientX, y: e.clientY, done: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const s = from.current;
    if (!s) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (swipes && !s.done && Math.abs(dx) >= SIDE && Math.abs(dx) > Math.abs(dy)) {
      cycle(dx < 0 ? 1 : -1);
      from.current = { x: s.x, y: Infinity, done: true };  // one action per drag
      return;
    }
    if (s.y === Infinity || Math.abs(dy) < PULL || (swipes && Math.abs(dx) > Math.abs(dy))) return;
    hideNav(e.clientY > s.y);
    from.current = { x: e.clientX, y: e.clientY, done: true };  // it may turn back in the same drag
  };
  const up = () => {
    if (from.current && !from.current.done) hideNav(!hidden);
    from.current = null;
  };
  if (way !== "grip") return null;
  return (
    <button type="button" className="lm-grip" data-testid="nav-grip" aria-label={hidden ? "Mostrar a barra de baixo" : "Esconder a barra de baixo"} aria-pressed={hidden}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => (from.current = null)} onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (swipes && e.key === "ArrowLeft") cycle(-1); if (swipes && e.key === "ArrowRight") cycle(1); if (e.key === "Enter" || e.key === " ") { e.preventDefault(); hideNav(!hidden); } }}>{swipes ? <span className="flex gap-1.5">{items.map((x, n) => <i key={x.key} className={n === at ? "" : "s"} style={n === at ? { background: x.color } : undefined} />)}</span> : <i />}</button>
  );
};
