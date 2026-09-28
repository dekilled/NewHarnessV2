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
  font: { family: string; scale: number };
};

export const FONTS: { key: string; label: string; stack: string }[] = [
  { key: "default", label: "IBM Plex (padrão)", stack: '"IBM Plex Sans",ui-sans-serif,sans-serif' },
  { key: "display", label: "Bricolage Display", stack: '"Bricolage Grotesque","IBM Plex Sans",sans-serif' },
  { key: "mono", label: "JetBrains Mono", stack: '"JetBrains Mono",ui-monospace,monospace' },
  { key: "system", label: "Sistema", stack: "system-ui,-apple-system,BlinkMacSystemFont,sans-serif" },
  { key: "georgia", label: "Georgia (serifada)", stack: 'Georgia,"Times New Roman",serif' },
  { key: "times", label: "Times (serifada)", stack: '"Times New Roman",Times,serif' },
  { key: "courier", label: "Courier (mono)", stack: '"Courier New",Courier,monospace' },
  { key: "arial", label: "Arial", stack: "Arial,Helvetica,sans-serif" },
  { key: "verdana", label: "Verdana", stack: "Verdana,Geneva,sans-serif" },
  { key: "trebuchet", label: "Trebuchet MS", stack: '"Trebuchet MS",Tahoma,sans-serif' },
];

export const fontStack = (key: string): string => FONTS.find((f) => f.key === key)?.stack || FONTS[0].stack;

// Cores-base (dark) das superfícies do Harness — só a opacidade/blur variam.
const BASE = { header: "11,15,25", left: "13,18,32", right: "13,18,32", bottom: "8,12,22", app: "11,15,25" };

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
  font: { family: "default", scale: 1 },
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

export function loadThemes(): Theme[] {
  try {
    const raw = localStorage.getItem(THEMES_KEY);
    if (raw) {
      const arr = JSON.parse(raw) as Theme[];
      if (Array.isArray(arr) && arr.length) return arr;
    }
  } catch {}
  const seed = structuredClone(PRESETS);
  saveThemes(seed);
  return seed;
}

export function saveThemes(themes: Theme[]) {
  try {
    localStorage.setItem(THEMES_KEY, JSON.stringify(themes));
  } catch {
    // Provável estouro de cota (imagens grandes). Tenta salvar sem imagens.
    try {
      const light = themes.map((t) => ({ ...t, bg: { ...t.bg, desktop: null, mobile: null } }));
      localStorage.setItem(THEMES_KEY, JSON.stringify(light));
    } catch {}
  }
}

export const loadActiveId = (): string => localStorage.getItem(ACTIVE_KEY) || "default";
export const saveActiveId = (id: string) => localStorage.setItem(ACTIVE_KEY, id);

function withAlpha(hex: string, a: number): string {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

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

export function applyTheme(t: Theme) {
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
--hns-highlight:${t.colors.highlight};--hns-title:${t.colors.title};--hns-subtitle:${t.colors.subtitle};
--hns-app-bg:${hasImg ? "transparent" : `rgb(${BASE.app})`};
}
html,body{background:${hasImg ? "transparent" : `rgb(${BASE.app})`}!important;}
#root{position:relative;z-index:1;}
#harness-bg{background-image:${desktop ? `url("${desktop}")` : "none"};}
@media(max-width:767px){#harness-bg{background-image:${mobile ? `url("${mobile}")` : "none"};}}
#harness-bg::after{content:"";position:absolute;inset:0;background:rgba(0,0,0,${t.bg.overlay / 100});}
[data-testid="cockpit-root"],[data-testid="mobile-shell"],[data-testid="settings-page"],[data-testid="login-page"]{background:var(--hns-app-bg)!important;}
[data-testid="cockpit-root"],[data-testid="mobile-shell"]{zoom:${t.font.scale};}
${surfaceCss('[data-testid="top-bar"]', BASE.header, t.surfaces.header, true)}
${surfaceCss('[data-testid="project-sidebar"]', BASE.left, t.surfaces.left)}
${surfaceCss('[data-testid="rag-context-panel"]', BASE.right, t.surfaces.right)}
${surfaceCss('[data-testid="bottom-panel"]', BASE.bottom, t.surfaces.bottom)}
body.harness-solid #harness-bg{opacity:0!important;}
body.harness-solid [data-testid="cockpit-root"],body.harness-solid [data-testid="mobile-shell"]{background:rgb(${BASE.app})!important;}
body.harness-solid [data-testid="top-bar"]{background-color:rgb(${BASE.header})!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;}
body.harness-solid [data-testid="project-sidebar"]{background-color:rgb(${BASE.left})!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;}
body.harness-solid [data-testid="rag-context-panel"]{background-color:rgb(${BASE.right})!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;}
body.harness-solid [data-testid="bottom-panel"]{background-color:rgb(${BASE.bottom})!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;}
body{font-family:${bodyFF}!important;}
.font-display{font-family:${displayFF}!important;color:var(--hns-title)!important;}
.text-indigo-400,.text-indigo-300,.text-indigo-200{color:var(--hns-primary)!important;}
.bg-indigo-600,.bg-indigo-500{background-color:var(--hns-primary)!important;}
.border-indigo-500,.border-indigo-400,.border-indigo-500\\/40{border-color:var(--hns-primary)!important;}
.text-cyan-400,.text-cyan-300{color:var(--hns-secondary)!important;}
.text-fuchsia-300,.text-fuchsia-400{color:var(--hns-tertiary)!important;}
.text-slate-400{color:var(--hns-subtitle)!important;}
::selection{background:${withAlpha(t.colors.highlight, 0.35)}!important;}
`;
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
