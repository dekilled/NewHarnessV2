// Sistema de personalização visual — offline, salvo no navegador (localStorage).

export type Surface = { opacity: number; blur: number };
export type HeaderSurface = Surface & { noBlur: boolean };

export type Theme = {
  id: string;
  name: string;
  builtin?: boolean;
  bg: { desktop: string | null; mobile: string | null; overlay: number };
  surfaces: { header: HeaderSurface; left: Surface; right: Surface; bottom: Surface };
  colors: { primary: string; secondary: string; tertiary: string; highlight: string; title: string; subtitle: string };
  /** scale: zoom of the whole UI; chat: size of the chat text only (messages + composer), 1 = default */
  font: { family: string; scale: number; chat?: number };
  /** Base tone: tints backgrounds, borders and the neutral greys (see TONES). */
  tone?: string;
};

// ---- Base tones ----
type RGB = [number, number, number];
const SLATE: Record<number, RGB> = {
  50: [248, 250, 252], 100: [241, 245, 249], 200: [226, 232, 240], 300: [203, 213, 225], 400: [148, 163, 184], 500: [100, 116, 139],
  600: [71, 85, 105], 700: [51, 65, 85], 800: [30, 41, 59], 900: [15, 23, 42], 950: [2, 6, 23],
};
const ZINC: Record<number, RGB> = {
  50: [250, 250, 250], 100: [244, 244, 245], 200: [228, 228, 231], 300: [212, 212, 216], 400: [161, 161, 170], 500: [113, 113, 122],
  600: [82, 82, 91], 700: [63, 63, 70], 800: [39, 39, 42], 900: [24, 24, 27], 950: [9, 9, 11],
};
const STONE: Record<number, RGB> = {
  50: [250, 250, 249], 100: [245, 245, 244], 200: [231, 229, 228], 300: [214, 211, 209], 400: [168, 162, 158], 500: [120, 113, 108],
  600: [87, 83, 78], 700: [68, 64, 60], 800: [41, 37, 36], 900: [28, 25, 23], 950: [12, 10, 9],
};
// The original panel backgrounds (navy).
const BG: Record<string, RGB> = { app: [11, 15, 25], panel: [15, 21, 36], side: [13, 18, 32], rail: [12, 17, 29], deep: [7, 11, 20], bottom: [8, 12, 22] };

export type Tone = { key: string; label: string; hue: number | null; sat: number; scale?: Record<number, RGB> };
/** hue null = the original blue. Others keep each color's lightness (so contrast stays the same)
 * and swap its hue, with the saturation scaled by `sat`. */
export const TONES: Tone[] = [
  { key: "azul", label: "Azul (padrão)", hue: null, sat: 1 },
  { key: "neutro", label: "Neutro", hue: 240, sat: 0.12, scale: ZINC },
  { key: "quente", label: "Grafite quente", hue: 25, sat: 0.3, scale: STONE },
  { key: "floresta", label: "Floresta", hue: 152, sat: 0.75 },
  { key: "oceano", label: "Oceano", hue: 192, sat: 1 },
  { key: "ametista", label: "Ametista", hue: 270, sat: 0.95 },
  { key: "vinho", label: "Vinho", hue: 342, sat: 0.8 },
  { key: "cobre", label: "Cobre", hue: 22, sat: 0.85 },
];

const toHsl = ([r, g, b]: RGB): RGB => {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
};
const toRgb = ([h, s, l]: RGB): RGB => {
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
};
const retint = (c: RGB, tone: Tone): RGB => {
  if (tone.hue === null) return c;
  const [, s, l] = toHsl(c);
  return toRgb([tone.hue, Math.min(1, s * tone.sat), l]);
};
export const toneOf = (key?: string) => TONES.find((t) => t.key === key) || TONES[0];
export const tonePalette = (tone: Tone) => ({
  slate: Object.fromEntries(Object.entries(SLATE).map(([n, c]) => [n, tone.scale?.[+n] ?? retint(c, tone)])) as Record<string, RGB>,
  bg: Object.fromEntries(Object.entries(BG).map(([k, c]) => [k, retint(c, tone)])) as Record<string, RGB>,
});
const hsl = (c: RGB) => { const [h, s, l] = toHsl(c); return `${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`; };
export const rgbHex = (c: RGB) => "#" + c.map((x) => x.toString(16).padStart(2, "0")).join("");

// Android answers to these names with its own one serif, one sans and one mono, so there the font that comes with the
// app (fonts.ts) goes first; a PC that has the real one keeps it.
const ANDROID = /Android/i.test(navigator.userAgent);
const near = (real: string, ours: string, last: string) => (ANDROID ? `"${ours}",${last}` : `${real},"${ours}",${last}`);

export const FONTS: { key: string; label: string; stack: string }[] = [
  { key: "default", label: "IBM Plex (padrão)", stack: '"IBM Plex Sans",ui-sans-serif,sans-serif' },
  { key: "display", label: "Bricolage Display", stack: '"Bricolage Grotesque","IBM Plex Sans",sans-serif' },
  { key: "mono", label: "JetBrains Mono", stack: '"JetBrains Mono",ui-monospace,monospace' },
  { key: "system", label: "Sistema", stack: "system-ui,-apple-system,BlinkMacSystemFont,sans-serif" },
  { key: "georgia", label: "Georgia (serifada)", stack: near('Georgia', "Gelasio", '"Times New Roman",serif') },
  { key: "times", label: "Times (serifada)", stack: near('"Times New Roman",Times', "Tinos", "serif") },
  { key: "courier", label: "Courier (mono)", stack: near('"Courier New",Courier', "Cousine", "monospace") },
  { key: "arial", label: "Arial", stack: near("Arial,Helvetica", "Arimo", "sans-serif") },
  { key: "verdana", label: "Verdana", stack: near("Verdana,Geneva", "DejaVu Sans", "sans-serif") },
  { key: "trebuchet", label: "Trebuchet MS", stack: near('"Trebuchet MS"', "Fira Sans", "sans-serif") },
];

export const fontStack = (key: string): string => FONTS.find((f) => f.key === key)?.stack || FONTS[0].stack;


export const DEFAULT_THEME: Theme = {
  id: "default",
  name: "Padrão Harness",
  builtin: true,
  bg: { desktop: null, mobile: null, overlay: 45 },
  surfaces: {
    header: { opacity: 0.95, blur: 8, noBlur: false },
    left: { opacity: 1, blur: 0 },
    right: { opacity: 1, blur: 0 },
    bottom: { opacity: 1, blur: 0 },
  },
  colors: { primary: "#6366f1", secondary: "#22d3ee", tertiary: "#e879f9", highlight: "#6366f1", title: "#f1f5f9", subtitle: "#94a3b8" },
  font: { family: "default", scale: 1, chat: 1 },
  tone: "azul",
};

const preset = (id: string, name: string, p: Partial<Theme>): Theme => ({
  ...structuredClone(DEFAULT_THEME),
  ...p,
  id,
  name,
  builtin: true,
  surfaces: { ...structuredClone(DEFAULT_THEME.surfaces), ...(p.surfaces || {}) },
  colors: { ...DEFAULT_THEME.colors, ...(p.colors || {}) },
  font: { ...DEFAULT_THEME.font, ...(p.font || {}) },
  bg: { ...DEFAULT_THEME.bg, ...(p.bg || {}) },
});

export const PRESETS: Theme[] = [
  DEFAULT_THEME,
  preset("escuro-roxo", "Escuro Roxo", {
    tone: "ametista",
    colors: { primary: "#a78bfa", secondary: "#c084fc", tertiary: "#8b5cf6", highlight: "#7c3aed", title: "#ede9fe", subtitle: "#a78bfa" },
    surfaces: {
      header: { opacity: 0.82, blur: 12, noBlur: false },
      left: { opacity: 0.85, blur: 10 },
      right: { opacity: 0.85, blur: 10 },
      bottom: { opacity: 0.88, blur: 8 },
    },
    bg: { desktop: null, mobile: null, overlay: 50 },
  }),
  preset("meia-noite", "Meia-noite", {
    colors: { primary: "#60a5fa", secondary: "#38bdf8", tertiary: "#818cf8", highlight: "#3b82f6", title: "#e2e8f0", subtitle: "#64748b" },
    surfaces: {
      header: { opacity: 0.9, blur: 6, noBlur: false },
      left: { opacity: 0.92, blur: 4 },
      right: { opacity: 0.92, blur: 4 },
      bottom: { opacity: 0.94, blur: 4 },
    },
  }),
  preset("vidro", "Vidro", {
    colors: { primary: "#818cf8", secondary: "#22d3ee", tertiary: "#e879f9", highlight: "#818cf8", title: "#f8fafc", subtitle: "#cbd5e1" },
    surfaces: {
      header: { opacity: 0.4, blur: 20, noBlur: false },
      left: { opacity: 0.4, blur: 18 },
      right: { opacity: 0.4, blur: 18 },
      bottom: { opacity: 0.45, blur: 18 },
    },
    bg: { desktop: null, mobile: null, overlay: 30 },
  }),
  preset("ambar", "Âmbar Terminal", {
    tone: "quente",
    colors: { primary: "#f59e0b", secondary: "#fbbf24", tertiary: "#f97316", highlight: "#f59e0b", title: "#fed7aa", subtitle: "#b45309" },
    surfaces: {
      header: { opacity: 0.92, blur: 4, noBlur: false },
      left: { opacity: 0.94, blur: 2 },
      right: { opacity: 0.94, blur: 2 },
      bottom: { opacity: 0.96, blur: 2 },
    },
    font: { family: "mono", scale: 1 },
  }),
  preset("neon", "Neon", {
    tone: "ametista",
    colors: { primary: "#22d3ee", secondary: "#a855f7", tertiary: "#ec4899", highlight: "#22d3ee", title: "#f0abfc", subtitle: "#94a3b8" },
    surfaces: {
      header: { opacity: 0.5, blur: 16, noBlur: false },
      left: { opacity: 0.5, blur: 14 },
      right: { opacity: 0.5, blur: 14 },
      bottom: { opacity: 0.55, blur: 14 },
    },
    bg: { desktop: null, mobile: null, overlay: 40 },
  }),
];

const THEMES_KEY = "harness_themes";
const ACTIVE_KEY = "harness_active_theme";

// Each profile (SFW / NSFW, lib/profile) has its OWN list of themes and its own chosen one: a wallpaper
// set or a theme edited in one never shows in the other. The NSFW profile keeps the old keys (the
// themes the user always had); the SFW one starts from the factory presets, without any wallpaper.
const themesKey = (nsfw: boolean) => (nsfw ? THEMES_KEY : `${THEMES_KEY}_sfw`);
const activeKey = (nsfw: boolean) => (nsfw ? ACTIVE_KEY : `${ACTIVE_KEY}_sfw`);

/** An edited preset goes back to how it came. */
export const factoryOf = (id: string) => PRESETS.find((p) => p.id === id);
export const edited = (t: Theme) => { const f = t.builtin && factoryOf(t.id); return !!f && JSON.stringify({ ...DEFAULT_THEME, ...t }) !== JSON.stringify({ ...DEFAULT_THEME, ...f }); };

export function loadThemes(nsfw = true): Theme[] {
  try {
    const raw = localStorage.getItem(themesKey(nsfw));
    if (raw) {
      const arr = JSON.parse(raw) as Theme[];
      // Presets saved before tones existed get their tone.
      if (Array.isArray(arr) && arr.length) return arr.map((t) => (t.builtin && !t.tone ? { ...t, tone: PRESETS.find((p) => p.id === t.id)?.tone } : t));
    }
  } catch {}
  const seed = structuredClone(PRESETS);
  saveThemes(seed, nsfw);
  return seed;
}

export function saveThemes(themes: Theme[], nsfw = true) {
  try {
    localStorage.setItem(themesKey(nsfw), JSON.stringify(themes));
  } catch {
    // Provável estouro de cota (imagens grandes). Tenta salvar sem imagens.
    try {
      const light = themes.map((t) => ({ ...t, bg: { ...t.bg, desktop: null, mobile: null } }));
      localStorage.setItem(themesKey(nsfw), JSON.stringify(light));
    } catch {}
  }
}

export const loadActiveId = (nsfw = true): string => {
  try {
    const id = localStorage.getItem(activeKey(nsfw));
    return id && id !== "__sfw" ? id : "default";  // ("__sfw": the SFW look of a build that had one)
  } catch {
    return "default";
  }
};
export const saveActiveId = (id: string, nsfw = true) => {
  try {
    localStorage.setItem(activeKey(nsfw), id);
  } catch {
    /* not remembered */
  }
};

// ---- Accent scales (tailwind brand-*, brand2-*, brand3-*) ----
const hexRgb = (hex: string): RGB => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
// How much white (lighter steps) or black (darker steps) each step away from the theme color mixes in.
const TO_WHITE = [0.25, 0.5, 0.7, 0.85, 0.93, 0.96];
const TO_BLACK = [0.15, 0.3, 0.45, 0.58, 0.72, 0.82];
const mix = (c: RGB, to: number, t: number): RGB => c.map((x) => Math.round(x + (to - x) * t)) as RGB;
/** A full 50–950 scale with the theme color at `anchor` (500 for the primary, 400 for the others,
 * matching where the default colors sit in the Tailwind palette). */
export function accentScale(hex: string, anchor: number): Record<number, RGB> {
  const c = hexRgb(hex);
  const a = SHADES.indexOf(anchor);
  return Object.fromEntries(SHADES.map((n, i) => [n, i === a ? c : i < a ? mix(c, 255, TO_WHITE[a - i - 1]) : mix(c, 0, TO_BLACK[i - a - 1])]));
}
// The default colors keep the exact Tailwind scales written in index.css.
const ACCENTS: { name: string; key: "primary" | "secondary" | "tertiary"; anchor: number; fallback: string }[] = [
  { name: "brand", key: "primary", anchor: 500, fallback: "#6366f1" },
  { name: "brand2", key: "secondary", anchor: 400, fallback: "#22d3ee" },
  { name: "brand3", key: "tertiary", anchor: 400, fallback: "#e879f9" },
];
const accentVars = (colors: Theme["colors"]) =>
  ACCENTS.filter((a) => /^#[0-9a-f]{3,6}$/i.test(colors[a.key]) && colors[a.key].toLowerCase() !== a.fallback)
    .map((a) => Object.entries(accentScale(colors[a.key], a.anchor)).map(([n, v]) => `--${a.name}-${n}:${v.join(" ")};`).join(""))
    .join("");

function withAlpha(hex: string, a: number): string {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// The phone's layout (components/mobile/lm.css): the colors he approved, for the default tone. Another tone keeps
// each one's lightness and swaps its hue, as with the rest of the app.
const LOOK: Record<string, string> = {
  bg: "#070d1d", glow: "#1a1b47", glow2: "#241c5c", deep: "#060b19", sheet: "#0d1630", sunk: "#080f22", card: "#0e1830", card2: "#141f38",
  line0: "#16233f", line: "#1f2d50", line2: "#2f426f", dash: "#33477a", ink: "#eef2ff", text: "#e6ecfb", soft: "#c5d1ea", icon: "#dbe6ff", mut: "#93a4c3", faint: "#8394b6", dim: "#7183a6",
  me: "#1d2c57", seg: "#121c36", "seg-on": "#2c3d6e", pill: "#131f3d", "pill-line": "#2a3d6b", "pill-bt": "#2b3c69", box: "#101a31", nav: "#090f20",
  "seg-line": "#4a61a0", sw: "#2a3859", code: "#a9bbdf", shot: "#1b2748", idle: "#1e2a52", idle2: "#0e1834", off: "#1a2440",
};
const lookVars = (t: Theme) => {
  const tone = toneOf(t.tone);
  // A color he chose reaches the drawing; the theme's default keeps the approved one.
  const chosen = (k: keyof Theme["colors"]) => (/^#[0-9a-f]{6}$/i.test(t.colors[k]) && t.colors[k].toLowerCase() !== DEFAULT_THEME.colors[k] ? hexRgb(t.colors[k]) : null);
  const mine = chosen("primary"), second = chosen("secondary"), third = chosen("tertiary"), title = chosen("title"), subtitle = chosen("subtitle");
  const two = second ?? hexRgb("#22d3ee"), light = (c: RGB) => (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000;
  const on = (c: RGB) => (light(c) > 150 ? "#0b1020" : "#ffffff");  // the text over it
  const deep = (c: RGB) => `linear-gradient(150deg,${rgbHex(mix(c, 0, 0.45))},${rgbHex(mix(c, 0, 0.75))})`;
  const accent = mine ? { vio: rgbHex(mix(mine, 255, 0.25)), vio2: rgbHex(mix(mine, 0, 0.15)), send: rgbHex(mine) } : { vio: "#a78bfa", vio2: "#7c3aed", send: "#8b7cf6" };
  const open = second ? mix(second, 0, 0.15) : hexRgb(accent.vio2);
  const roles = {
    two: rgbHex(light(two) < 120 ? mix(two, 255, (120 - light(two)) / (255 - light(two))) : two), "on-vio2": on(hexRgb(accent.vio2)), "on-send": mine ? on(mine) : "#ffffff", open: rgbHex(open), "on-open": on(open), ter: third ? rgbHex(third) : accent.vio,
    big: mine ? deep(mine) : "linear-gradient(150deg,#6d28d9,#341070)", big2: second ? deep(second) : "linear-gradient(150deg,#0e7490,#083b4c)",
    ...(title && { title: rgbHex(title) }),
  };
  const tinted: Record<string, string> = Object.fromEntries(Object.entries(LOOK).map(([k, v]) => [k, rgbHex(retint(hexRgb(v), tone))]));
  if (subtitle) tinted.mut = rgbHex(subtitle);
  return [...Object.entries(tinted), ...Object.entries(roles), ...Object.entries(accent)].map(([k, v]) => `--lm-${k}:${v};`).join("");
};

function styleEl(): HTMLStyleElement {
  let s = document.getElementById("harness-theme") as HTMLStyleElement | null;
  if (!s) {
    s = document.createElement("style");
    s.id = "harness-theme";
    document.head.appendChild(s);
  }
  return s;
}

function bgEl(): HTMLElement {
  let el = document.getElementById("harness-bg");
  if (!el) {
    el = document.createElement("div");
    el.id = "harness-bg";
    el.style.cssText = "position:fixed;inset:0;z-index:0;pointer-events:none;background-size:cover;background-position:center;transition:opacity .3s;";
    document.body.insertBefore(el, document.body.firstChild);
  }
  return el;
}

const surfaceCss = (sel: string, base: string, s: Surface, allowNoBlur = false) => {
  const blur = allowNoBlur && (s as HeaderSurface).noBlur ? 0 : s.blur;
  const b = blur ? `backdrop-filter:blur(${blur}px)!important;-webkit-backdrop-filter:blur(${blur}px)!important;` : "backdrop-filter:none!important;-webkit-backdrop-filter:none!important;";
  return `${sel}{background-color:rgba(${base},${s.opacity})!important;${b}}`;
};

/** The same surfaces in the phone's layout: top, conversations, Emma's panel, and the bottom bar with the box. The
 * ones as they come leave the drawing he approved; the top only shows with a wallpaper behind it. */
const phoneSurfaces = (t: Theme, hasImg: boolean) => {
  const css = (k: keyof Theme["surfaces"], sel: string, color: string) => {
    const s = t.surfaces[k] as HeaderSurface, was = DEFAULT_THEME.surfaces[k] as HeaderSurface;
    if (s.opacity === was.opacity && s.blur === was.blur && !s.noBlur) return "";
    const f = s.blur && !s.noBlur ? `blur(${s.blur}px)` : "none";
    return `${sel}{background:color-mix(in srgb,var(--lm-${color}) ${Math.round(s.opacity * 100)}%,transparent)!important;backdrop-filter:${f}!important;-webkit-backdrop-filter:${f}!important;}`;
  };
  return [
    hasImg ? css("header", '[data-testid="mobile-shell"]>.lm-head', "bg") : "",
    css("left", '.lm-sh[data-testid="talks-sheet"]', "sheet"),
    css("right", '.lm-ov[data-testid="emma-panel"]', "deep"),
    css("bottom", ".lm-nav,.lm-cp", "nav"),
  ].join("\n");
};

// Default title/subtitle colors follow the tone's greys; custom ones are kept.
const toneText = (value: string, fallback: string, slateVar: string) => (value.toLowerCase() === fallback ? `rgb(var(${slateVar}))` : value);

export function applyTheme(t: Theme) {
  const pal = tonePalette(toneOf(t.tone));
  const c = (k: string) => pal.bg[k].join(",");
  const BASE = { header: c("app"), left: c("side"), right: c("side"), bottom: c("bottom"), app: c("app") };
  const sl = pal.slate;
  const vars = [
    ...Object.entries(sl).map(([n, v]) => `--slate-${n}:${v.join(" ")};`),
    ...Object.entries(pal.bg).map(([k, v]) => `--tone-${k}:${v.join(" ")};`),
    // shadcn/ui tokens (dialogs, menus, inputs) from the same tone.
    `--background:${hsl(pal.bg.app)};--card:${hsl(pal.bg.panel)};--popover:${hsl(pal.bg.panel)};`,
    `--foreground:${hsl(sl[200])};--card-foreground:${hsl(sl[200])};--popover-foreground:${hsl(sl[200])};--secondary-foreground:${hsl(sl[200])};--accent-foreground:${hsl(sl[200])};`,
    `--secondary:${hsl(sl[800])};--accent:${hsl(sl[800])};--muted:${hsl(sl[900])};--muted-foreground:${hsl(sl[400])};--border:${hsl(sl[800])};--input:${hsl(sl[800])};`,
  ].join("");
  try {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", rgbHex(pal.bg.app));
  } catch {}
  notifyNativeBackground(rgbHex(pal.bg.app));
  const el = bgEl();
  const desktop = t.bg.desktop || t.bg.mobile;
  const mobile = t.bg.mobile || t.bg.desktop;
  const hasImg = !!desktop;
  el.style.opacity = hasImg ? "1" : "0";

  const isDefaultFont = t.font.family === "default";
  const ff = fontStack(t.font.family);
  const bodyFF = isDefaultFont ? fontStack("default") : ff;
  const displayFF = isDefaultFont ? fontStack("display") : ff;

  styleEl().textContent = `
:root{
--hns-primary:${t.colors.primary};--hns-secondary:${t.colors.secondary};--hns-tertiary:${t.colors.tertiary};
--hns-highlight:${t.colors.highlight};--hns-title:${toneText(t.colors.title, "#f1f5f9", "--slate-100")};--hns-subtitle:${toneText(t.colors.subtitle, "#94a3b8", "--slate-400")};
${vars}
${lookVars(t)}
${accentVars(t.colors)}
${/^#[0-9a-f]{6}$/i.test(t.colors.subtitle) && t.colors.subtitle.toLowerCase() !== "#94a3b8" ? `--fg-muted:${hexRgb(t.colors.subtitle).join(" ")};` : ""}
--hns-app-bg:${hasImg ? "transparent" : `rgb(${BASE.app})`};
}
html,body{background:${hasImg ? "transparent" : `rgb(${BASE.app})`}!important;}
#root{position:relative;z-index:1;}
#harness-bg{background-image:${desktop ? `url("${desktop}")` : "none"};}
@media(max-width:767px){#harness-bg{background-image:${mobile ? `url("${mobile}")` : "none"};}}
#harness-bg::after{content:"";position:absolute;inset:0;background:rgba(0,0,0,${t.bg.overlay / 100});}
[data-testid="cockpit-root"],[data-testid="mobile-shell"],[data-testid="settings-page"],[data-testid="login-page"]{background:var(--hns-app-bg)!important;}
[data-testid="cockpit-root"],[data-testid="mobile-shell"],.lm-page.lm{zoom:${t.font.scale};height:calc(100dvh / ${t.font.scale})!important;}
[data-testid="chat-messages"] .md{font-size:calc(13.5px * ${t.font.chat ?? 1})!important;}
[data-testid="mobile-shell"] [data-testid="chat-messages"] .md{font-size:calc(16px * ${t.font.chat ?? 1})!important;}
[data-testid="mobile-shell"].lm,.lm-page.lm{background:radial-gradient(90% 34% at 50% 0,var(--lm-glow) 0,transparent 100%),${hasImg ? "transparent" : "var(--lm-bg)"}!important;}
${hasImg ? `[data-testid="emma-panel"]{background:linear-gradient(rgba(0,0,0,${t.bg.overlay / 100}),rgba(0,0,0,${t.bg.overlay / 100})),url("${mobile}") center/cover!important;}
[data-testid="mobile-shell"].lm,.lm-page.lm,[data-testid="emma-panel"]{--lm-faint:var(--lm-mut);}
.lm-nav{background:color-mix(in srgb,var(--lm-nav) 72%,transparent)!important;backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);}` : ""}
.lm-sh{zoom:${t.font.scale};max-height:calc(82dvh / ${t.font.scale})!important;}
[data-testid="chat-input"],[data-testid="message-edit-input"]{font-size:calc(13.5px * ${t.font.chat ?? 1})!important;}
@media(max-width:767px){[data-testid="chat-input"],[data-testid="message-edit-input"]{font-size:calc(16px * ${t.font.chat ?? 1})!important;}}
${surfaceCss('[data-testid="top-bar"]', BASE.header, t.surfaces.header, true)}
${surfaceCss('[data-testid="project-sidebar"]', BASE.left, t.surfaces.left)}
${surfaceCss('[data-testid="rag-context-panel"]', BASE.right, t.surfaces.right)}
${surfaceCss('[data-testid="bottom-panel"]', BASE.bottom, t.surfaces.bottom)}
${phoneSurfaces(t, hasImg)}
body.harness-solid #harness-bg{opacity:0!important;}
body.harness-solid [data-testid="cockpit-root"],body.harness-solid [data-testid="mobile-shell"]{background:rgb(${BASE.app})!important;}
body.harness-solid [data-testid="top-bar"]{background-color:rgb(${BASE.header})!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;}
body.harness-solid [data-testid="project-sidebar"]{background-color:rgb(${BASE.left})!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;}
body.harness-solid [data-testid="rag-context-panel"]{background-color:rgb(${BASE.right})!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;}
body.harness-solid [data-testid="bottom-panel"]{background-color:rgb(${BASE.bottom})!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;}
body{font-family:${bodyFF}!important;}
.font-display{font-family:${displayFF}!important;color:var(--hns-title)!important;}
::selection{background:${withAlpha(t.colors.highlight, 0.35)}!important;}
`;
}

// Inside the Android app, the native screens (startup, system bar) take the same background.
let lastNative = "";
function notifyNativeBackground(hex: string) {
  if (hex === lastNative || !/\bHarnessAndroid\//.test(navigator.userAgent)) return;
  lastNative = hex;
  import("./nativeApp").then((m) => m.runNativeAction(`bg:${hex}` as `bg:#${string}`));
}

export function compressImage(file: File, maxW: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Falha ao ler o arquivo"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Imagem inválida"));
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d")!.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
