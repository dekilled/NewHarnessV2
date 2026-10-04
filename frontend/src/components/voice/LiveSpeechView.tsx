import { useEffect, useRef } from "react";
import { Mic, Square, X } from "lucide-react";
import type { GlobePhase } from "@/components/voice/Globe";
import { plainSpeech } from "@/lib/voiceMode";

// "Live Speech": the full-screen look of the live voice conversation. The LUMNA crystal in the middle
// of two orbit rings (two bright dots travelling on them), the status with its three dots, and an audio
// wave along the bottom with the microphone button in its centre. Everything reacts to the phase:
//   listening: the rings and the wave follow the microphone level;
//   thinking:  the dots race around the rings, the wave ripples gently;
//   speaking:  the rings and the wave breathe with a spoken rhythm (the voice's level isn't measured);
//   idle:      a slow orbit and a calm wave.
// Drawn on two canvases with requestAnimationFrame (no libraries); the crystal is the app's image.
type RGB = [number, number, number];
const COLORS: Record<GlobePhase, RGB> = {
  idle: [99, 102, 241],
  listening: [129, 140, 248],
  thinking: [167, 139, 250],
  speaking: [232, 121, 249],
};
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

export type Caption = { who: "you" | "her"; text: string };

export const LiveSpeechView = ({ phase, level, status, captions, partial, onTap, onClose }: {
  phase: GlobePhase; level: number; status: string; captions: Caption[]; partial: string; onTap: () => void; onClose: () => void;
}) => {
  const orbit = useRef<HTMLCanvasElement>(null);
  const wave = useRef<HTMLCanvasElement>(null);
  const crystal = useRef<HTMLImageElement>(null);
  const live = useRef({ phase, level, energy: 0, color: COLORS[phase] as RGB });
  live.current.phase = phase;
  live.current.level = level;
  const S = Math.round(Math.min(window.innerWidth * 1.04, window.innerHeight * 0.52, 520));
  const W = Math.round(window.innerWidth);
  const H = 190;

  useEffect(() => {
    const oc = orbit.current;
    const wc = wave.current;
    if (!oc || !wc) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    oc.width = S * dpr;
    oc.height = S * dpr;
    wc.width = W * dpr;
    wc.height = H * dpr;
    const o = oc.getContext("2d");
    const w = wc.getContext("2d");
    if (!o || !w) return;
    o.scale(dpr, dpr);
    w.scale(dpr, dpr);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const specks = Array.from({ length: 22 }, (_, i) => ({ x: (i * 97) % 100 / 100, y: 0.15 + ((i * 53) % 70) / 100, s: 0.6 + ((i * 31) % 10) / 10, p: i }));
    let raf = 0;
    let spin = 0;
    let last = performance.now();
    const t0 = last;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - t0) / 1000;
      const L = live.current;
      const target =
        L.phase === "listening" ? Math.min(1, L.level * 1.4) :
        L.phase === "speaking" ? 0.5 + 0.35 * Math.abs(Math.sin(t * 5.3) * Math.sin(t * 2.1 + 1)) :
        L.phase === "thinking" ? 0.28 + 0.1 * Math.sin(t * 3) : 0.07 + 0.03 * Math.sin(t * 1.3);
      L.energy += (target - L.energy) * 0.16;
      L.color = mix(L.color, COLORS[L.phase], 0.07);
      const e = L.energy;
      const col = L.color;
      const speed = (L.phase === "thinking" ? 2.1 : L.phase === "idle" ? 0.26 : 0.55 + e * 0.9) * (reduced ? 0.3 : 1);
      spin += dt * speed;

      // ---- orbit: three centred rings around the crystal; two "planets" travel on the middle one and
      // light it up on both sides (like a comet), the rest of each ring stays faint and see-through.
      const c = S / 2;
      const R1 = S * 0.26;   // inner ring: thin, bright edge
      const R2 = S * 0.335;  // middle ring: the planets' orbit
      const R3 = S * 0.42;   // outer ring: larger, very faint
      o.clearRect(0, 0, S, S);
      const halo = o.createRadialGradient(c, c, R1 * 0.6, c, c, R3 * 1.15);
      halo.addColorStop(0, rgba(col, 0.07 + e * 0.08));
      halo.addColorStop(0.75, rgba(col, 0.04 + e * 0.04));
      halo.addColorStop(1, rgba(col, 0));
      o.fillStyle = halo;
      o.fillRect(0, 0, S, S);

      // outer ring: barely there (a hairline plus a wide, soft band)
      o.strokeStyle = rgba(col, 0.03 + e * 0.03);
      o.lineWidth = 16;
      o.beginPath();
      o.arc(c, c, R3, 0, Math.PI * 2);
      o.stroke();
      o.strokeStyle = rgba(col, 0.1 + e * 0.08);
      o.lineWidth = 1;
      o.beginPath();
      o.arc(c, c, R3, 0, Math.PI * 2);
      o.stroke();

      // middle ring, lit by the planets
      const planets = [spin * 1.1 - 2.25, spin * 1.1 - 2.25 + Math.PI];
      const reach = L.phase === "thinking" ? 0.85 : 0.6; // how far along the orbit each planet's light goes
      const seg = 180;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2;
        const a1 = ((i + 1.3) / seg) * Math.PI * 2;
        let light = 0;
        for (const p of planets) {
          let d = Math.abs(((a0 - p) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
          light = Math.max(light, Math.exp(-((d / reach) ** 2)));
        }
        o.strokeStyle = rgba(mix(col, [255, 255, 255], light * 0.35), 0.06 + light * (0.7 + e * 0.2));
        o.lineWidth = 1 + light * 1.4;
        o.beginPath();
        o.arc(c, c, R2, a0, a1);
        o.stroke();
      }

      // inner ring: a dark, see-through disc with a thin glowing edge, swelling with the audio
      const r1 = R1 * (1 + e * 0.035);
      const disc = o.createRadialGradient(c, c, r1 * 0.3, c, c, r1);
      disc.addColorStop(0, "rgba(4,3,16,0.55)");
      disc.addColorStop(0.85, "rgba(8,7,30,0.45)");
      disc.addColorStop(1, rgba(col, 0.1 + e * 0.1));
      o.fillStyle = disc;
      o.beginPath();
      o.arc(c, c, r1, 0, Math.PI * 2);
      o.fill();
      o.shadowColor = rgba(col, 0.9);
      o.shadowBlur = 10 + e * 14;
      o.strokeStyle = rgba(mix(col, [255, 255, 255], 0.3), 0.55 + e * 0.3);
      o.lineWidth = 1.4;
      o.stroke();
      o.shadowBlur = 0;

      // a soft glow behind the crystal
      const core = o.createRadialGradient(c, c, 0, c, c, R1 * 0.9);
      core.addColorStop(0, rgba(col, 0.2 + e * 0.25));
      core.addColorStop(1, rgba(col, 0));
      o.fillStyle = core;
      o.fillRect(0, 0, S, S);

      // the planets: a bright core, a halo, and a comet glow along the orbit on both sides
      for (const a of planets) {
        for (const side of [-1, 1]) {
          for (let i = 0; i < 18; i++) {
            const f = i / 18;
            o.strokeStyle = rgba(mix(col, [255, 255, 255], 0.5 * (1 - f)), (1 - f) ** 1.6 * 0.75);
            o.lineWidth = 3.2 * (1 - f) + 0.6;
            o.beginPath();
            const from = a + side * f * 0.32;
            const to = a + side * (f + 0.06) * 0.32;
            o.arc(c, c, R2, Math.min(from, to), Math.max(from, to));
            o.stroke();
          }
        }
        const x = c + Math.cos(a) * R2;
        const y = c + Math.sin(a) * R2;
        const glow = o.createRadialGradient(x, y, 0, x, y, 20 + e * 10);
        glow.addColorStop(0, rgba(mix(col, [255, 255, 255], 0.4), 0.55));
        glow.addColorStop(1, rgba(col, 0));
        o.fillStyle = glow;
        o.beginPath();
        o.arc(x, y, 20 + e * 10, 0, Math.PI * 2);
        o.fill();
        o.shadowColor = rgba(col, 1);
        o.shadowBlur = 12 + e * 10;
        o.fillStyle = "#fff";
        o.beginPath();
        o.arc(x, y, 4.6 + e * 1.2, 0, Math.PI * 2);
        o.fill();
        o.shadowBlur = 0;
      }

      // the crystal swells and glows with the audio
      if (crystal.current) {
        crystal.current.style.transform = `scale(${1 + e * 0.09})`;
        crystal.current.style.filter = `drop-shadow(0 0 ${14 + e * 30}px ${rgba(col, 0.55 + e * 0.35)})`;
      }

      // ---- the wave along the bottom
      w.clearRect(0, 0, W, H);
      const mid = H * 0.55;
      const fade = w.createLinearGradient(0, 0, W, 0);
      fade.addColorStop(0, rgba(col, 0));
      fade.addColorStop(0.18, rgba(col, 0.55));
      fade.addColorStop(0.5, rgba(mix(col, [255, 255, 255], 0.25), 0.95));
      fade.addColorStop(0.82, rgba(col, 0.55));
      fade.addColorStop(1, rgba(col, 0));
      const layers = [
        { amp: 1, k: 2.2, sp: 1.5, ph: 0, lw: 2.2, a: 1 },
        { amp: 0.7, k: 3.1, sp: -1.1, ph: 1.7, lw: 1.5, a: 0.6 },
        { amp: 0.5, k: 4.3, sp: 1.9, ph: 3.1, lw: 1.1, a: 0.4 },
        { amp: 0.35, k: 5.6, sp: -2.3, ph: 4.4, lw: 0.9, a: 0.3 },
      ];
      const lively = L.phase === "thinking" ? 14 + 6 * Math.sin(t * 4) : 8 + e * 62;
      w.shadowColor = rgba(col, 0.85);
      w.shadowBlur = 12;
      for (const ly of layers) {
        w.strokeStyle = fade;
        w.globalAlpha = ly.a;
        w.lineWidth = ly.lw;
        w.beginPath();
        for (let x = 0; x <= W; x += 4) {
          const u = x / W;
          const envelope = 0.3 + 0.7 * Math.pow(Math.sin(Math.PI * u), 1.1);
          const y = mid + Math.sin(u * Math.PI * 2 * ly.k + t * ly.sp + ly.ph) * lively * ly.amp * envelope * (0.6 + 0.4 * Math.sin(u * 7 + t * 0.8));
          x ? w.lineTo(x, y) : w.moveTo(x, y);
        }
        w.stroke();
      }
      w.globalAlpha = 1;
      w.shadowBlur = 0;
      for (const s of specks) {
        const x = ((s.x + t * 0.01 * s.s) % 1) * W;
        const y = H * s.y + Math.sin(t * s.s + s.p) * 6;
        w.fillStyle = rgba(col, 0.15 + 0.5 * Math.abs(Math.sin(t * 1.3 * s.s + s.p)));
        w.beginPath();
        w.arc(x, y, 1.3 * s.s, 0, Math.PI * 2);
        w.fill();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [S, W]);

  const busy = phase === "speaking" || phase === "thinking";
  const aria = phase === "speaking" ? "Interromper" : phase === "listening" ? "Terminei de falar" : phase === "thinking" ? "Parar" : "Conversar";
  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-[#05050d] text-slate-100 flex flex-col select-none" data-testid="conversation-page" data-phase={phase}>
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_50%_at_50%_36%,#3b2fb82a,transparent)]" />
      <header className="relative flex items-center justify-end px-4 pt-[max(env(safe-area-inset-top),12px)]">
        <button onClick={onClose} aria-label="Encerrar conversa" data-testid="conversation-close" className="w-11 h-11 grid place-items-center rounded-full text-slate-300/80 hover:text-white hover:bg-white/5">
          <X className="w-6 h-6" />
        </button>
      </header>

      <main className="relative flex-1 min-h-0 flex flex-col items-center justify-center">
        <button onClick={onTap} aria-label={aria} data-testid="voice-globe" data-phase={phase} className="relative grid place-items-center focus:outline-none" style={{ width: S, height: S }}>
          <canvas ref={orbit} className="absolute inset-0" style={{ width: S, height: S }} />
          <img ref={crystal} src={`${process.env.PUBLIC_URL || ""}/lumna-crystal.webp`} alt="" draggable={false}
            className="relative object-contain will-change-transform" style={{ width: S * 0.33, height: S * 0.33 }} />
        </button>

        <div className="mt-3 h-7 text-[17px] text-slate-200/90 tracking-wide" data-testid="conversation-status">{status}</div>
        <div className="mt-2 flex items-center gap-2.5 h-3" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className="live-dot rounded-full bg-indigo-400" style={{ animationDelay: `${i * 0.18}s`, animationDuration: phase === "thinking" ? "0.7s" : "1.4s" }} />
          ))}
        </div>

        {/* Captions: the last lines, fading upwards */}
        <section className="mt-4 max-w-xl w-full px-8 space-y-1.5 max-h-[18vh] overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_40%)] text-center" data-testid="conversation-captions" aria-live="polite">
          {captions.slice(-3).map((l, i) => (
            <p key={i} className={`text-[14px] leading-snug ${l.who === "you" ? "text-slate-400" : "text-slate-100"}`}>{l.who === "her" ? plainSpeech(l.text) : l.text}</p>
          ))}
          {partial && <p className="text-[14px] leading-snug text-slate-500 italic" data-testid="conversation-partial">{partial}</p>}
        </section>
      </main>

      <div className="relative shrink-0" style={{ height: H }}>
        <canvas ref={wave} className="absolute inset-x-0 bottom-0" style={{ width: W, height: H }} />
        <button onClick={onTap} aria-label={aria} data-testid="live-mic"
          className="absolute left-1/2 -translate-x-1/2 grid place-items-center rounded-full bg-[#0b0a24]/90 border-2 border-indigo-400/60 text-indigo-100 shadow-[0_0_28px_#6366f166] focus:outline-none"
          style={{ width: 84, height: 84, bottom: H * 0.45 - 42 + 4 }}>
          {(phase === "listening" || phase === "speaking") && <span className="absolute inset-0 rounded-full border border-indigo-300/50 animate-ping" style={{ animationDuration: "2.2s" }} />}
          {busy ? <Square className="w-5 h-5 fill-current" /> : <Mic className="w-8 h-8" />}
        </button>
        <div style={{ height: "max(env(safe-area-inset-bottom), 0px)" }} />
      </div>
    </div>
  );
};
