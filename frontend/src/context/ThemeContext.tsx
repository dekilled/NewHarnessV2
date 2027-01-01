import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { applyTheme, DEFAULT_THEME, loadActiveId, loadThemes, saveActiveId, saveThemes, Theme } from "@/lib/theme";
import { useNsfw } from "@/lib/profile";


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
  // Each profile has its own themes (lib/theme); unknown yet = the SFW ones, so no wallpaper flashes.
  const nsfw = useNsfw();
  const [themes, setThemes] = useState<Theme[]>(() => loadThemes(false));
  const [activeId, setActiveId] = useState<string>(() => loadActiveId(false));
  useEffect(() => {
    setThemes(loadThemes(nsfw));
    setActiveId(loadActiveId(nsfw));
  }, [nsfw]);
  const previewing = useRef(false);

  const active = useMemo(() => themes.find((t) => t.id === activeId) || themes[0] || DEFAULT_THEME, [themes, activeId]);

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
    saveThemes(next, nsfw);
  }, [nsfw]);

  const selectTheme = useCallback((id: string) => {
    previewing.current = false;
    setActiveId(id);
    saveActiveId(id, nsfw);
  }, [nsfw]);

  const saveTheme = useCallback((theme: Theme) => {
    setThemes((prev) => {
      const exists = prev.some((t) => t.id === theme.id);
      const next = exists ? prev.map((t) => (t.id === theme.id ? theme : t)) : [...prev, theme];
      saveThemes(next, nsfw);
      return next;
    });
    previewing.current = false;
    setActiveId(theme.id);
    saveActiveId(theme.id, nsfw);
  }, [nsfw]);

  const deleteTheme = useCallback((id: string) => {
    setThemes((prev) => {
      const next = prev.filter((t) => t.id !== id);
      saveThemes(next, nsfw);
      return next;
    });
    if (activeId === id) selectTheme("default");
  }, [activeId, selectTheme, nsfw]);

  // The default one comes back as it came, edits included.
  const resetDefault = useCallback(() => saveTheme(structuredClone(DEFAULT_THEME)), [saveTheme]);

  return (
    <Ctx.Provider value={{ themes, activeId, active, selectTheme, saveTheme, deleteTheme, resetDefault, preview }}>
      {children}
    </Ctx.Provider>
  );
};
