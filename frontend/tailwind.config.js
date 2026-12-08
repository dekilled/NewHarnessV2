/** @type {import('tailwindcss').Config} */
const colors = require("tailwindcss/colors");
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
// `name-key` → rgb(var(--name-key) / alpha); DEFAULT → var(--name).
const tokens = (name, keys) => Object.fromEntries(keys.map((k) => [k, `rgb(var(--${k === "DEFAULT" ? name : `${name}-${k}`}) / <alpha-value>)`]));
module.exports = {
    // `overline` is a Tailwind utility; without this an app's own eyebrow-label class draws a line above the text.
    blocklist: ["overline"],
    darkMode: ["class"],
    content: [
    "./src/**/*.{js,jsx,ts,tsx}",
    "./public/index.html"
  ],
  theme: {
    extend: {
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)'
      },
      colors: {
        // The neutral scale and the panel backgrounds follow the chosen base tone (lib/theme.ts → TONES).
        slate: Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((n) => [n, `rgb(var(--slate-${n}) / <alpha-value>)`])),
        tone: Object.fromEntries(["app", "panel", "side", "rail", "deep", "bottom"].map((k) => [k, `rgb(var(--tone-${k}) / <alpha-value>)`])),
        // Semantic tokens: name the role, not the color. They point at the tone scale (index.css), so a theme
        // (or a future light mode) changes them in one place.
        fg: tokens("fg", ["strong", "DEFAULT", "soft", "muted", "subtle", "faint", "inverse"]),
        surface: tokens("surface", ["sunken", "DEFAULT", "raised", "hover"]),
        line: tokens("line", ["DEFAULT", "strong", "bold"]),
        // Accent scales computed from the theme colors (lib/theme.ts → accentScale).
        brand: tokens("brand", SHADES),
        brand2: tokens("brand2", SHADES),
        brand3: tokens("brand3", SHADES),
        // States: fixed hues, named by meaning.
        ok: colors.emerald,
        warn: colors.amber,
        danger: colors.rose,
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))'
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))'
        },
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))'
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))'
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))'
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))'
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))'
        },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        chart: {
          '1': 'hsl(var(--chart-1))',
          '2': 'hsl(var(--chart-2))',
          '3': 'hsl(var(--chart-3))',
          '4': 'hsl(var(--chart-4))',
          '5': 'hsl(var(--chart-5))'
        }
      },
      keyframes: {
        'accordion-down': {
          from: {
            height: '0'
          },
          to: {
            height: 'var(--radix-accordion-content-height)'
          }
        },
        'accordion-up': {
          from: {
            height: 'var(--radix-accordion-content-height)'
          },
          to: {
            height: '0'
          }
        }
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out'
      }
    }
  },
  plugins: [require("tailwindcss-animate")],
};