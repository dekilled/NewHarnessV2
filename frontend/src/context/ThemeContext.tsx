import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { applyTheme, DEFAULT_THEME, loadActiveId, loadThemes, saveActiveId, saveThemes, SFW_THEME_ID, Theme } from "@/lib/theme";
import { useNsfw } from "@/lib/profile";

// The SFW profile's starting look: the factory theme, never a wallpaper.
const SFW_THEME: Theme = { ...structuredClone(DEFAULT_THEME), id: SFW_THEME_ID, name: "Padrão (SFW)", builtin: true, bg: { ...DEFAULT_THEME.bg, desktop: null, mobile: null } };

interface ThemeCtx {
  themes: Theme[];
  activeId: string;
  active: Theme;
  selectTheme: (id: string) => void;
  saveTheme: (theme: Theme) => void;
  deleteTheme: (id: string) => void;
  resetDefault: () => void;
  preview: (theme: Theme | null) => void;
}

const Ctx = createContext<ThemeCtx>(null as any);
export const useTheme = () => useContext(Ctx);

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
  const [themes, setThemes] = useState<Theme[]>(() => loadThemes());
  // The theme follows the profile (SFW / NSFW); unknown yet = SFW.
  const nsfw = useNsfw();
  const [activeId, setActiveId] = useState<string>(() => loadActiveId(false));
  useEffect(() => setActiveId(loadActiveId(nsfw)), [nsfw]);
  const previewing = useRef(false);

  const active = useMemo(() => (activeId === SFW_THEME_ID ? SFW_THEME : themes.find((t) => t.id === activeId) || (nsfw ? themes[0] : SFW_THEME) || DEFAULT_THEME), [themes, activeId, nsfw]);

  // Aplica o tema ativo quando ele muda (a não ser que uma prévia esteja em curso).
  useEffect(() => {
    if (!previewing.current) applyTheme(active);
  }, [active]);

  const preview = useCallback((theme: Theme | null) => {
    if (theme) {
      previewing.current = true;
      applyTheme(theme);
    } else {
      previewing.current = false;
      applyTheme(active);
    }
  }, [active]);

  const persist = useCallback((next: Theme[]) => {
    setThemes(next);
    saveThemes(next);
  }, []);

  const selectTheme = useCallback((id: string) => {
    previewing.current = false;
    setActiveId(id);
    saveActiveId(id, nsfw);
  }, [nsfw]);

  const saveTheme = useCallback((theme: Theme) => {
    setThemes((prev) => {
      const exists = prev.some((t) => t.id === theme.id);
      const next = exists ? prev.map((t) => (t.id === theme.id ? theme : t)) : [...prev, theme];
      saveThemes(next);
      return next;
    });
    previewing.current = false;
    setActiveId(theme.id);
    saveActiveId(theme.id, nsfw);
  }, [nsfw]);

  const deleteTheme = useCallback((id: string) => {
    setThemes((prev) => {
      const next = prev.filter((t) => t.id !== id);
      saveThemes(next);
      return next;
    });
    if (activeId === id) selectTheme("default");
  }, [activeId, selectTheme]);

  const resetDefault = useCallback(() => selectTheme("default"), [selectTheme]);

  return (
    <Ctx.Provider value={{ themes, activeId, active, selectTheme, saveTheme, deleteTheme, resetDefault, preview }}>
      {children}
    </Ctx.Provider>
  );
};
