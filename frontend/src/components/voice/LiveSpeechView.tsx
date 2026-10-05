import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ArrowUp, Mic, PenLine, Settings2, Square, X } from "lucide-react";
import type { GlobePhase } from "@/components/voice/Globe";
import { Wordmark } from "@/components/common/Brand";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { plainSpeech, speechLevel } from "@/lib/voiceMode";

// "Live Speech": the full-screen look of the live voice conversation. From the top: the header (logo,
// app, page, an options menu), her name, the LUMNA crystal in its orbits, a title and a subtitle that
// say what is happening, three dots, the captions (optional) and, at the bottom, the microphone over
// the audio wave, with "close" on the left and the quick composer on the right (open, it takes the
// microphone's place).
// The four moments:
//   idle      (repouso): slow sway of the crystal, no pulse, the wave almost gone, the middle dot lit;
//   listening (você):    the wave follows your voice (height, thickness, frequency and colour, turquoise
//                        → violet → pink), the middle dot lit in turquoise, the crystal calm;
//   thinking:            the dots light in turn, slowly; the crystal turns a little faster;
//   speaking  (ela):     the crystal pulses and glows with her voice (measured when it plays in the
//                        page, a spoken rhythm otherwise), the dots light in turn, no wave.
// Drawn on two canvases with requestAnimationFrame (no libraries); the crystal is the app's image.
type RGB = [number, number, number];
const COLORS: Record<GlobePhase, RGB> = {
  idle: [99, 102, 241],
  listening: [129, 140, 248],
  thinking: [167, 139, 250],
  speaking: [232, 121, 249],
};
const TURQUOISE: RGB = [45, 212, 191];
const VIOLET: RGB = [167, 139, 250];
const PINK: RGB = [244, 114, 182];
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
/** The wave's colour for a voice level: turquoise when soft, violet in the middle, pink when loud. */
const voiceColor = (v: number): RGB => (v < 0.5 ? mix(TURQUOISE, VIOLET, v / 0.5) : mix(VIOLET, PINK, (v - 0.5) / 0.5));

const TEXTS: Record<GlobePhase, [string, string]> = {
  idle: ["Estou por aqui", "Pronta pra quando precisar"],
  listening: ["Pode falar", "Estou ouvindo você"],
  thinking: ["Pensando…", "Organizando as ideias"],
  speaking: ["Emma está falando", "Um pensamento ganhando voz"],
};

const CAPTIONS_KEY = "lumna.live.captions";
const readCaptions = () => {
  try {
    return localStorage.getItem(CAPTIONS_KEY) !== "off";
  } catch {
    return true;
  }
};

export type Caption = { who: "you" | "her"; text: string };

export const LiveSpeechView = ({ phase, level, error, captions, partial, onTap, onClose, onComposer, onSend }: {
  phase: GlobePhase; level: number; error: string; captions: Caption[]; partial: string;
  onTap: () => void; onClose: () => void;
  /** The quick composer opened (the microphone steps aside) or closed (back to the voice). */
  onComposer: (open: boolean) => void;
  /** A typed message; pinned: the composer stays open after it (else the voice comes back). */
  onSend: (text: string, pinned: boolean) => void;
}) => {
  const orbit = useRef<HTMLCanvasElement>(null);
  const wave = useRef<HTMLCanvasElement>(null);
  const crystal = useRef<HTMLImageElement>(null);
  const live = useRef({ phase, level, energy: 0, voice: 0, mic: 0, waveOn: 0, color: COLORS[phase] as RGB, waveCol: TURQUOISE as RGB });
  live.current.phase = phase;
  live.current.level = level;
  const [showCaptions, setShowCaptions] = useState(readCaptions);
  const [composer, setComposer] = useState<null | "pinned" | "once">(null);
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const clicks = useRef<{ n: number; timer?: ReturnType<typeof setTimeout> }>({ n: 0 });
  const S = Math.round(Math.min(window.innerWidth * 0.98, window.innerHeight * 0.42, 480));
  const W = Math.round(window.innerWidth);
  const H = 170;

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
    let sway = 0;
    let last = performance.now();
    const t0 = last;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - t0) / 1000;
      const L = live.current;
      // her voice: measured when it plays in the page, a spoken rhythm otherwise
      const measured = L.phase === "speaking" ? speechLevel() : null;
      const voiceTarget = L.phase !== "speaking" ? 0 : measured ?? 0.45 + 0.35 * Math.abs(Math.sin(t * 5.3) * Math.sin(t * 2.1 + 1));
      L.voice += (voiceTarget - L.voice) * (voiceTarget > L.voice ? 0.35 : 0.12);
      L.mic += ((L.phase === "listening" ? Math.min(1, L.level * 1.4) : 0) - L.mic) * 0.2;
      const target =
        L.phase === "listening" ? 0.18 + L.mic * 0.5 :
        L.phase === "speaking" ? 0.3 + L.voice * 0.6 :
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

      // ---- the crystal: a slow sway always (a little faster while thinking); while she speaks it also
      // pulses and its glow breathes with her voice. No pulse otherwise.
      sway += dt * (L.phase === "thinking" ? 1.5 : L.phase === "idle" ? 0.45 : 0.75) * (reduced ? 0.3 : 1);
      if (crystal.current) {
        const v = L.voice;
        crystal.current.style.transform = `perspective(600px) rotateY(${Math.sin(sway) * 16}deg) scale(${1 + v * 0.1})`;
        crystal.current.style.filter = `drop-shadow(0 0 ${16 + v * 34}px ${rgba(mix(col, [255, 255, 255], v * 0.2), 0.5 + v * 0.45)})`;
      }

      // ---- the wave: only while you speak (almost nothing at rest, nothing while she speaks)
      const waveTarget = L.phase === "listening" ? 1 : L.phase === "idle" ? 0.12 : L.phase === "thinking" ? 0.08 : 0;
      L.waveOn += (waveTarget - L.waveOn) * 0.08;
      L.waveCol = mix(L.waveCol, voiceColor(L.mic), 0.06); // the colour changes slowly, never jumps
      w.clearRect(0, 0, W, H);
      if (L.waveOn > 0.01) {
        const m = L.mic;
        const wc2 = L.waveCol;
        const mid = H * 0.5;
        const fade = w.createLinearGradient(0, 0, W, 0);
        fade.addColorStop(0, rgba(wc2, 0));
        fade.addColorStop(0.18, rgba(wc2, 0.55));
        fade.addColorStop(0.5, rgba(mix(wc2, [255, 255, 255], 0.25), 0.95));
        fade.addColorStop(0.82, rgba(wc2, 0.55));
        fade.addColorStop(1, rgba(wc2, 0));
        const layers = [
          { amp: 1, k: 2.2, sp: 1.5, ph: 0, lw: 2.2, a: 1 },
          { amp: 0.7, k: 3.1, sp: -1.1, ph: 1.7, lw: 1.5, a: 0.6 },
          { amp: 0.5, k: 4.3, sp: 1.9, ph: 3.1, lw: 1.1, a: 0.4 },
          { amp: 0.35, k: 5.6, sp: -2.3, ph: 4.4, lw: 0.9, a: 0.3 },
        ];
        const height = 4 + m * 64;          // soft voice: low waves; loud voice: tall waves
        const thick = 0.7 + m * 1.9;        // … thin / thick
        const freq = 0.75 + m * 0.85;       // … slow / quick
        w.shadowColor = rgba(wc2, 0.85);
        w.shadowBlur = 8 + m * 10;
        for (const ly of layers) {
          w.strokeStyle = fade;
          w.globalAlpha = ly.a * L.waveOn;
          w.lineWidth = ly.lw * thick;
          w.beginPath();
          for (let x = 0; x <= W; x += 4) {
            const u = x / W;
            const envelope = 0.3 + 0.7 * Math.pow(Math.sin(Math.PI * u), 1.1);
            const y = mid + Math.sin(u * Math.PI * 2 * ly.k * freq + t * ly.sp * (0.7 + m) + ly.ph) * height * ly.amp * envelope * (0.6 + 0.4 * Math.sin(u * 7 + t * 0.8));
            x ? w.lineTo(x, y) : w.moveTo(x, y);
          }
          w.stroke();
        }
        w.globalAlpha = 1;
        w.shadowBlur = 0;
        for (const s of specks) {
          const x = ((s.x + t * 0.01 * s.s) % 1) * W;
          const y = H * s.y + Math.sin(t * s.s + s.p) * 6;
          w.fillStyle = rgba(wc2, (0.15 + 0.5 * Math.abs(Math.sin(t * 1.3 * s.s + s.p))) * L.waveOn);
          w.beginPath();
          w.arc(x, y, 1.3 * s.s, 0, Math.PI * 2);
          w.fill();
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [S, W]);

  // ---- options menu
  const toggleCaptions = (on: boolean) => {
    setShowCaptions(on);
    try {
      localStorage.setItem(CAPTIONS_KEY, on ? "on" : "off");
    } catch {
      /* only for now */
    }
  };

  // ---- quick composer: one tap keeps it open (even after sending), two taps open it just for one message
  const openComposer = (mode: "pinned" | "once") => {
    setComposer(mode);
    onComposer(true);
    setTimeout(() => input.current?.focus(), 30);
  };
  const closeComposer = () => {
    setComposer(null);
    setDraft("");
    onComposer(false);
  };
  const composerButton = () => {
    if (composer) return closeComposer(); // the microphone: back to the voice
    const c = clicks.current;
    c.n++;
    clearTimeout(c.timer);
    if (c.n >= 2) {
      c.n = 0;
      return openComposer("once");
    }
    c.timer = setTimeout(() => {
      c.n = 0;
      openComposer("pinned");
    }, 260);
  };
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    if (composer === "once") setComposer(null);
    onSend(text, composer === "pinned");
  };
  // one line that grows up to three; Enter breaks the line, the button sends
  const grow = () => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 3 * 22 + 12)}px`;
  };
  useEffect(grow, [draft]);
  const onKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") closeComposer();
  };

  const [title, subtitle] = TEXTS[phase];
  const busy = phase === "speaking" || phase === "thinking";
  const aria = phase === "speaking" ? "Interromper" : phase === "listening" ? "Terminei de falar" : phase === "thinking" ? "Parar" : "Conversar";
  // the three dots: still with the middle one lit (rest, listening — in turquoise), lit in turn otherwise
  const cycling = phase === "speaking" || phase === "thinking";
  const dotColor = phase === "listening" ? "bg-teal-300" : "bg-indigo-300";
  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-[#05050d] text-slate-100 flex flex-col select-none" data-testid="conversation-page" data-phase={phase}>
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_50%_at_50%_34%,#3b2fb82a,transparent)]" />
      <header className="relative flex items-center gap-2.5 px-4 pt-[max(env(safe-area-inset-top),12px)] h-[60px] bg-transparent" data-testid="live-header">
        <img src={`${process.env.PUBLIC_URL || ""}/lumna-crystal.webp`} alt="" className="w-6 h-6 object-contain" />
        <Wordmark className="text-[13px] text-slate-200" />
        <span className="text-slate-600">·</span>
        <span className="text-[13px] text-slate-400 tracking-wide">Live Speech</span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button aria-label="Opções" data-testid="live-menu" className="ml-auto w-10 h-10 grid place-items-center rounded-full text-slate-300/80 hover:text-white hover:bg-white/5 focus:outline-none">
              <Settings2 className="w-5 h-5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 bg-slate-950/95 border-slate-800 text-slate-200">
            <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-slate-500">Live Speech</DropdownMenuLabel>
            <DropdownMenuSeparator className="bg-slate-800" />
            <DropdownMenuCheckboxItem checked={showCaptions} onCheckedChange={(v: boolean) => toggleCaptions(!!v)} data-testid="live-captions-toggle">Legendas</DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <main className="relative flex-1 min-h-0 flex flex-col items-center justify-start pt-1">
        <div className="text-[12px] font-light uppercase tracking-[0.55em] text-slate-300/80 pl-[0.55em]" data-testid="live-name">— Emma —</div>

        <button onClick={onTap} aria-label={aria} data-testid="voice-globe" data-phase={phase} className="relative grid place-items-center focus:outline-none mt-1" style={{ width: S, height: S }}>
          <canvas ref={orbit} className="absolute inset-0" style={{ width: S, height: S }} />
          <img ref={crystal} src={`${process.env.PUBLIC_URL || ""}/lumna-crystal.webp`} alt="" draggable={false}
            className="relative object-contain will-change-transform" style={{ width: S * 0.33, height: S * 0.33 }} />
        </button>

        <h1 className="mt-1 text-[26px] font-medium tracking-tight text-slate-50" data-testid="conversation-status">{title}</h1>
        <p className={`mt-0.5 text-[15px] font-light ${error ? "text-rose-300" : "text-slate-400"}`} data-testid="live-subtitle">{error || subtitle}</p>
        <div className="mt-3 flex items-center gap-2.5 h-3" aria-hidden data-testid="live-dots" data-mode={cycling ? "cycle" : "still"}>
          {[0, 1, 2].map((i) => (
            <span key={i} className={`ls-dot rounded-full ${dotColor} ${cycling ? "ls-dot-cycle" : i === 1 ? "ls-dot-on" : ""}`}
              style={cycling ? { animationDuration: phase === "thinking" ? "2.1s" : "1.2s", animationDelay: `${(i * (phase === "thinking" ? 2.1 : 1.2)) / 3}s` } : undefined} />
          ))}
        </div>

        {showCaptions && (
          <section className="mt-3 max-w-xl w-full px-8 space-y-1.5 max-h-[13vh] overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_40%)] text-center" data-testid="conversation-captions" aria-live="polite">
            {captions.slice(-3).map((l, i) => (
              <p key={i} className={`text-[14px] leading-snug ${l.who === "you" ? "text-slate-400" : "text-slate-100"}`}>{l.who === "her" ? plainSpeech(l.text) : l.text}</p>
            ))}
            {partial && <p className="text-[14px] leading-snug text-slate-500 italic" data-testid="conversation-partial">{partial}</p>}
          </section>
        )}
      </main>

      <div className="relative shrink-0" style={{ height: H }}>
        <canvas ref={wave} className="absolute inset-x-0 bottom-0" style={{ width: W, height: H }} />
        {composer ? (
          // text mode: the composer takes the microphone's place, between "close" and "back to the voice"
          <div className="absolute inset-x-0 px-3 flex items-end gap-2" style={{ bottom: H * 0.5 - 24 }}>
            <button onClick={onClose} aria-label="Encerrar conversa" data-testid="conversation-close"
              className="mb-1 shrink-0 grid place-items-center w-10 h-10 rounded-full bg-white/5 text-slate-300 hover:text-white hover:bg-white/10">
              <X className="w-[18px] h-[18px]" />
            </button>
            <div className="flex-1 min-w-0 flex items-end gap-2 rounded-3xl border border-indigo-400/30 bg-[#0b0a24]/90 pl-4 pr-1.5 py-1.5 shadow-[0_0_24px_#6366f133]" data-testid="live-composer" data-mode={composer}>
              <textarea ref={input} rows={1} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey}
                placeholder={composer === "pinned" ? "Escreva para a Emma…" : "Uma mensagem para a Emma…"} data-testid="live-composer-input"
                className="flex-1 min-w-0 resize-none bg-transparent text-[15px] leading-[22px] text-slate-100 placeholder:text-slate-500 focus:outline-none py-1.5 max-h-[78px]" />
              <button onClick={send} disabled={!draft.trim()} aria-label="Enviar" data-testid="live-composer-send"
                className="w-8 h-8 mb-0.5 shrink-0 grid place-items-center rounded-full bg-indigo-500 text-white disabled:opacity-40">
                <ArrowUp className="w-4 h-4" />
              </button>
            </div>
            <button onClick={composerButton} aria-label="Voltar para a voz" title="Voltar para a voz" data-testid="live-composer-btn" data-open
              className="mb-1 shrink-0 grid place-items-center w-10 h-10 rounded-full bg-indigo-500/25 text-indigo-100 ring-1 ring-indigo-400/50">
              <Mic className="w-[18px] h-[18px]" />
            </button>
          </div>
        ) : (
          <>
            <button onClick={onClose} aria-label="Encerrar conversa" data-testid="conversation-close"
              className="absolute left-5 grid place-items-center w-12 h-12 rounded-full bg-white/5 text-slate-300 hover:text-white hover:bg-white/10" style={{ bottom: H * 0.5 - 24 }}>
              <X className="w-5 h-5" />
            </button>
            <button onClick={onTap} aria-label={aria} data-testid="live-mic"
              className="absolute left-1/2 -translate-x-1/2 grid place-items-center rounded-full bg-[#0b0a24]/90 border-2 border-indigo-400/60 text-indigo-100 shadow-[0_0_28px_#6366f166] focus:outline-none"
              style={{ width: 80, height: 80, bottom: H * 0.5 - 40 }}>
              {(phase === "listening" || phase === "speaking") && <span className="absolute inset-0 rounded-full border border-indigo-300/50 animate-ping" style={{ animationDuration: "2.2s" }} />}
              {busy ? <Square className="w-5 h-5 fill-current" /> : <Mic className="w-8 h-8" />}
            </button>
            <button onClick={composerButton} aria-label="Escrever (um toque fixa, dois toques: só uma mensagem)" data-testid="live-composer-btn" data-open={false}
              title="Um toque: fica aberto · Dois toques: só uma mensagem"
              className="absolute right-5 grid place-items-center w-12 h-12 rounded-full bg-white/5 text-slate-300 hover:text-white hover:bg-white/10" style={{ bottom: H * 0.5 - 24 }}>
              <PenLine className="w-5 h-5" />
            </button>
          </>
        )}
        <div style={{ height: "max(env(safe-area-inset-bottom), 0px)" }} />
      </div>
    </div>
  );
};
