import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { toast } from "@/components/ui/sonner";
import { api, errMsg } from "@/lib/api";
import { MODES } from "@/lib/modes";
import type { AppProcess, LastRun, Mode, ModeRecipe, Project, Provider, QueuedPrompt, Session, Settings, Skill } from "@/lib/types";

type Panels = { left: boolean; right: boolean; bottom: boolean; explorer: boolean };
type Tabs = { pid: string | null; open: string[]; active: string | null };

const LAYOUT_KEY = "lumna.layout";
const tabsKey = (pid: string) => `lumna.tabs.${pid}`;
const readJson = <T extends object>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(key);
    return v ? { ...fallback, ...JSON.parse(v) } : fallback;
  } catch {
    return fallback;
  }
};
const writeJson = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: layout just isn't remembered */
  }
};
const loadTabs = (pid: string | null): Tabs => {
  if (!pid) return { pid, open: [], active: null };
  const t = readJson(tabsKey(pid), { open: [] as string[], active: null as string | null });
  // On phones the workspace starts at the file tree, not inside the last file.
  const mobile = window.matchMedia("(max-width: 767px)").matches;
  return { pid, open: Array.isArray(t.open) ? t.open : [], active: mobile ? null : t.active };
};
const under = (p: string, dir: string) => p === dir || p.startsWith(dir + "/");

interface Ctx {
  projects: Project[];
  activeProject: Project | null;
  setActiveProjectId: (id: string | null) => void;
  refreshProjects: () => Promise<void>;
  sessions: Session[];
  activeSessionId: string | null;
  setActiveSessionId: (id: string | null) => void;
  refreshSessions: () => Promise<void>;
  mode: Mode;
  /** m: the engine; recipe: the mode (modes.py) — by default the factory one of that engine. */
  setMode: (m: Mode, recipe?: string | null) => void;
  /** The mode chosen in the switcher (sent with each message as mode_id); null in Workspace. */
  modeId: string | null;
  /** Every mode, with whether it is on (and not waiting on another) where the chat is now. */
  recipes: ModeRecipe[];
  refreshRecipes: () => Promise<void>;
  skills: Skill[];
  refreshSkills: () => Promise<void>;
  settings: Settings | null;
  providers: Provider[];
  refreshConfig: () => Promise<void>;
  lastRun: LastRun | null;
  setLastRun: (r: LastRun | null) => void;
  actionsVersion: number;
  bumpActions: () => void;
  memoryVersion: number;
  bumpMemory: () => void;
  panels: Panels;
  togglePanel: (k: keyof Panels) => void;
  bottomTab: string;
  setBottomTab: (t: string) => void;
  activeFile: string | null;
  setActiveFile: (f: string | null) => void;
  openFiles: string[];
  closeFile: (f: string) => void;
  closeOtherFiles: (f: string) => void;
  moveOpenFile: (f: string, toIndex: number) => void;
  /** A tree rename/move (to = new path) or delete (to = null): open tabs follow it. */
  renamePath: (from: string, to: string | null) => void;
  queuedPrompt: QueuedPrompt | null;
  setQueuedPrompt: (q: QueuedPrompt | null) => void;
  routeFor: (mode: Mode, useRag?: boolean) => { task: string; model: string; provider: string };
  processes: AppProcess[];
  refreshProcesses: () => Promise<void>;
  liveProcess: AppProcess | null;
  pendingCount: number;
  paletteOpen: boolean;
  setPaletteOpen: (v: boolean) => void;
  /** A message to scroll to and highlight once its session is shown (set by search). */
  focusMessageId: string | null;
  setFocusMessageId: (id: string | null) => void;
}

const AppCtx = createContext<Ctx>(null as any);
export const useApp = () => useContext(AppCtx);

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setProjectIdRaw] = useState<string | null>(() => localStorage.getItem("harness.project"));
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [mode, setModeRaw] = useState<Mode>("chat");
  const [modeId, setModeId] = useState<string | null>("chat");
  const [recipes, setRecipes] = useState<ModeRecipe[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [lastRun, setLastRun] = useState<LastRun | null>(null);
  const [actionsVersion, setAV] = useState(0);
  const [memoryVersion, setMV] = useState(0);
  const [panels, setPanels] = useState<Panels>(() => readJson(LAYOUT_KEY, { left: true, right: true, bottom: true, explorer: true }));
  const [bottomTab, setBottomTab] = useState("terminal");
  const [tabs, setTabs] = useState<Tabs>(() => loadTabs(activeProjectId));
  const [queuedPrompt, setQueuedPrompt] = useState<QueuedPrompt | null>(null);
  const [processes, setProcesses] = useState<AppProcess[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [focusMessageId, setFocusMessageId] = useState<string | null>(null);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  useEffect(() => writeJson(LAYOUT_KEY, panels), [panels]);
  const togglePanel = useCallback((k: keyof Panels) => setPanels((p) => ({ ...p, [k]: !p[k] })), []);

  // Open tabs are remembered per project.
  useEffect(() => {
    if (tabs.pid !== activeProjectId) setTabs(loadTabs(activeProjectId));
  }, [activeProjectId, tabs.pid]);
  useEffect(() => {
    if (tabs.pid) writeJson(tabsKey(tabs.pid), { open: tabs.open, active: tabs.active });
  }, [tabs]);
  const activeFile = tabs.pid === activeProjectId ? tabs.active : null;
  const openFiles = useMemo(() => (tabs.pid === activeProjectId ? tabs.open : []), [tabs, activeProjectId]);

  const setActiveFile = useCallback((f: string | null) => {
    setTabs((t) => ({ ...t, active: f, open: f && !t.open.includes(f) ? [...t.open, f] : t.open }));
  }, []);
  const closeFile = useCallback((f: string) => {
    setTabs((t) => {
      const i = t.open.indexOf(f);
      const open = t.open.filter((x) => x !== f);
      const active = t.active === f ? open[Math.min(i, open.length - 1)] ?? null : t.active;
      return { ...t, open, active };
    });
  }, []);
  const closeOtherFiles = useCallback((f: string) => setTabs((t) => ({ ...t, open: [f], active: f })), []);
  const moveOpenFile = useCallback((f: string, toIndex: number) => {
    setTabs((t) => {
      const open = t.open.filter((x) => x !== f);
      open.splice(Math.max(0, Math.min(toIndex, open.length)), 0, f);
      return { ...t, open };
    });
  }, []);
  const renamePath = useCallback((from: string, to: string | null) => {
    setTabs((t) => {
      const map = (p: string) => (under(p, from) ? (to === null ? null : to + p.slice(from.length)) : p);
      const open = t.open.map(map).filter((p): p is string => p !== null);
      const active = t.active === null ? null : map(t.active) ?? open[0] ?? null;
      return { ...t, open, active };
    });
  }, []);

  const refreshProjects = useCallback(async () => {
    try {
      const { data } = await api.get<Project[]>("/projects");
      setProjects(data);
    } catch (e) {
      toast.error(errMsg(e));
    }
  }, []);

  const refreshSessions = useCallback(async () => {
    const { data } = await api.get<Session[]>("/sessions", { params: { project_id: activeProjectId ?? "none" } });
    setSessions(data);
  }, [activeProjectId]);

  const refreshRecipes = useCallback(async () => {
    try {
      const { data } = await api.get<{ modes: ModeRecipe[] }>("/modes", { params: activeProjectId ? { project_id: activeProjectId } : {} });
      setRecipes(data.modes);
    } catch {
      setRecipes([]);
    }
  }, [activeProjectId]);
  useEffect(() => {
    refreshRecipes();
  }, [refreshRecipes]);
  // The chosen mode turned off (or now waiting on another) here: back to the first one that is on.
  useEffect(() => {
    if (!recipes.length || !modeId) return;
    const ok = recipes.some((r) => r.key === modeId && r.enabled && !r.blocked?.length);
    if (ok) return;
    const first = recipes.find((r) => r.enabled && !r.blocked?.length && (r.engine !== "build" || activeProjectId));
    setModeRaw((first?.engine as Mode) ?? "chat");
    setModeId(first?.key ?? null);
  }, [recipes, modeId, activeProjectId]);

  const refreshSkills = useCallback(async () => {
    const { data } = await api.get<Skill[]>("/skills");
    setSkills(data);
  }, []);

  const refreshConfig = useCallback(async () => {
    const [s, p] = await Promise.all([api.get<Settings>("/settings"), api.get<Provider[]>("/providers")]);
    setSettings(s.data);
    setProviders(p.data);
  }, []);

  useEffect(() => {
    refreshProjects();
    refreshSkills();
    refreshConfig();
  }, [refreshProjects, refreshSkills, refreshConfig]);

  useEffect(() => {
    refreshSessions();
  }, [refreshSessions]);

  useEffect(() => {
    if (!projects.some((p) => p.index_status === "indexing")) return;
    const t = setInterval(refreshProjects, 2500);
    return () => clearInterval(t);
  }, [projects, refreshProjects]);

  const refreshProcesses = useCallback(async () => {
    if (!activeProjectId) return setProcesses([]);
    try {
      const { data } = await api.get<AppProcess[]>(`/projects/${activeProjectId}/processes`);
      setProcesses(data);
    } catch {
      setProcesses([]);
    }
  }, [activeProjectId]);

  const liveProcess = processes.find((p) => p.status === "running" || p.status === "starting") ?? null;

  useEffect(() => {
    refreshProcesses();
  }, [refreshProcesses, actionsVersion]);

  useEffect(() => {
    if (!liveProcess) return;
    const t = setInterval(refreshProcesses, 4000);
    return () => clearInterval(t);
  }, [liveProcess, refreshProcesses]);

  useEffect(() => {
    if (!activeProjectId) return setPendingCount(0);
    const load = () => api.get(`/projects/${activeProjectId}/actions`, { params: { status: "pending" } }).then(({ data }) => setPendingCount(data.length)).catch(() => {});
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [activeProjectId, actionsVersion]);

  const setActiveProjectId = useCallback((id: string | null) => {
    if (id) localStorage.setItem("harness.project", id);
    else localStorage.removeItem("harness.project");
    setProjectIdRaw(id);
    setActiveSessionId(null);
    setLastRun(null);
    if (!id) {
      setModeRaw((m) => (MODES[m].requiresProject ? "chat" : m));
      setModeId((k) => k ?? "chat");
    }
  }, []);

  const setMode = useCallback(
    (m: Mode, recipe?: string | null) => {
      if (MODES[m].requiresProject && !activeProjectId) {
        toast.warning("Selecione um projeto para usar Build/Workspace. Fora do projeto, apenas chat livre.");
        return;
      }
      setModeRaw(m);
      setModeId(m === "workspace" ? null : recipe ?? m);
    },
    [activeProjectId],
  );

  const routeFor = useCallback(
    (m: Mode, useRag = false) => {
      const task = m === "chat" && useRag && activeProjectId ? "rag" : MODES[m].task;
      const t = settings?.routing?.[task];
      const prov = providers.find((p) => p.id === t?.provider_id);
      return { task, model: t?.model || "—", provider: prov?.name || "sem provider" };
    },
    [settings, providers, activeProjectId],
  );

  const value = useMemo<Ctx>(
    () => ({
      projects, activeProject, setActiveProjectId, refreshProjects,
      sessions, activeSessionId, setActiveSessionId, refreshSessions,
      mode, setMode, modeId, recipes, refreshRecipes, skills, refreshSkills, settings, providers, refreshConfig,
      lastRun, setLastRun, actionsVersion, bumpActions: () => setAV((v) => v + 1),
      memoryVersion, bumpMemory: () => setMV((v) => v + 1),
      panels, togglePanel,
      bottomTab, setBottomTab, activeFile, setActiveFile, openFiles, closeFile, closeOtherFiles, moveOpenFile, renamePath, queuedPrompt, setQueuedPrompt, routeFor,
      processes, refreshProcesses, liveProcess, pendingCount, paletteOpen, setPaletteOpen,
      focusMessageId, setFocusMessageId,
    }),
    [projects, activeProject, setActiveProjectId, refreshProjects, sessions, activeSessionId, refreshSessions, mode, setMode, modeId, recipes, refreshRecipes, skills,
      refreshSkills, settings, providers, refreshConfig, lastRun, actionsVersion, memoryVersion, panels, togglePanel, bottomTab, activeFile, setActiveFile, openFiles, closeFile, closeOtherFiles, moveOpenFile, renamePath, queuedPrompt, routeFor, processes, refreshProcesses, liveProcess, pendingCount, paletteOpen, focusMessageId],
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
};
