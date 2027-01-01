import { PointerEvent, useRef } from "react";
import { hideNav, useNavHidden, useNavWay } from "@/lib/navBar";

const PULL = 14;  // px of drag that count: more than a shaky tap

/** The grip over the message box: drag down hides the bottom bar, drag up shows it (a tap does either).
 *  It sits above the box, away from the strip at the bottom edge that Android keeps for its own gesture. */
export const NavGrip = () => {
  const hidden = useNavHidden();
  const way = useNavWay();
  const from = useRef<{ y: number; done: boolean } | null>(null);
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    from.current = { y: e.clientY, done: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const s = from.current;
    if (!s || Math.abs(e.clientY - s.y) < PULL) return;
    hideNav(e.clientY > s.y);
    from.current = { y: e.clientY, done: true };  // it may turn back in the same drag
  };
  const up = () => {
    if (from.current && !from.current.done) hideNav(!hidden);
    from.current = null;
  };
  if (way !== "grip") return null;
  return (
    <button type="button" className="lm-grip" data-testid="nav-grip" aria-label={hidden ? "Mostrar a barra de baixo" : "Esconder a barra de baixo"} aria-pressed={hidden}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => (from.current = null)} onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); hideNav(!hidden); } }}><i /></button>
  );
};
