import { useEffect, useRef } from "react";

// The Lumna's voice globe: a glowing sphere whose edges ripple with the audio. Listening follows the
// microphone level; speaking pulses on its own (the voice's level isn't measured); thinking turns
// slowly; idle breathes. Drawn on a canvas with requestAnimationFrame (cheap, no libraries).
export type GlobePhase = "idle" | "listening" | "thinking" | "speaking";

const PALETTE: Record<GlobePhase, [string, string, string]> = {
  idle: ["#6366f1", "#312e81", "#1e1b4b"],
  listening: ["#818cf8", "#4f46e5", "#1e1b4b"],
  thinking: ["#a78bfa", "#6d28d9", "#2e1065"],
  speaking: ["#f0abfc", "#a855f7", "#3b0764"],
};

export const Globe = ({ phase, level = 0, size = 240, onClick, label }: { phase: GlobePhase; level?: number; size?: number; onClick?: () => void; label?: string }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef({ phase, level, energy: 0 });
  state.current.phase = phase;
  state.current.level = level;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = size * dpr;
    el.height = size * dpr;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    let raf = 0;
    const start = performance.now();
    const draw = (now: number) => {
      const t = (now - start) / 1000;
      const s = state.current;
      // How lively the edge is: the mic level when listening, a spoken rhythm when speaking.
      const target =
        s.phase === "listening" ? Math.min(1, s.level * 1.4) :
        s.phase === "speaking" ? 0.45 + 0.35 * Math.abs(Math.sin(t * 5.3) * Math.sin(t * 2.1 + 1)) :
        s.phase === "thinking" ? 0.18 : 0.08 + 0.04 * Math.sin(t * 1.4);
      s.energy += (target - s.energy) * 0.18;
      const [light, mid, dark] = PALETTE[s.phase];
      const c = size / 2;
      const r = size * 0.3;
      ctx.clearRect(0, 0, size, size);

      // Outer glow
      const glow = ctx.createRadialGradient(c, c, r * 0.6, c, c, r * (1.6 + s.energy * 0.5));
      glow.addColorStop(0, mid + "66");
      glow.addColorStop(1, mid + "00");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, size, size);

      // Rippling layers (back to front)
      for (let layer = 0; layer < 3; layer++) {
        const amp = r * (0.05 + s.energy * (0.16 - layer * 0.03));
        const speed = (s.phase === "thinking" ? 0.8 : 1.6) + layer * 0.6;
        ctx.beginPath();
        for (let i = 0; i <= 96; i++) {
          const a = (i / 96) * Math.PI * 2;
          const wave = Math.sin(a * 3 + t * speed + layer) * 0.5 + Math.sin(a * 5 - t * speed * 1.3 + layer * 2) * 0.3 + Math.sin(a * 2 + t * 0.7) * 0.2;
          const rr = r * (1 - layer * 0.06) + amp * wave;
          const x = c + Math.cos(a) * rr;
          const y = c + Math.sin(a) * rr;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.closePath();
        const g = ctx.createRadialGradient(c - r * 0.35, c - r * 0.4, r * 0.1, c, c, r * 1.2);
        g.addColorStop(0, layer === 2 ? light : mid);
        g.addColorStop(0.55, mid);
        g.addColorStop(1, dark);
        ctx.globalAlpha = layer === 2 ? 1 : 0.35;
        ctx.fillStyle = g;
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Highlight
      const hl = ctx.createRadialGradient(c - r * 0.35, c - r * 0.45, 0, c - r * 0.35, c - r * 0.45, r * 0.7);
      hl.addColorStop(0, "#ffffff55");
      hl.addColorStop(1, "#ffffff00");
      ctx.fillStyle = hl;
      ctx.beginPath();
      ctx.arc(c, c, r * 0.95, 0, Math.PI * 2);
      ctx.fill();
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} data-testid="voice-globe" data-phase={phase}
      className="relative grid place-items-center rounded-full focus:outline-none" style={{ width: size, height: size }}>
      <canvas ref={canvas} style={{ width: size, height: size }} />
    </button>
  );
};
