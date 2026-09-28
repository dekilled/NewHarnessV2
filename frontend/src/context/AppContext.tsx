import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { toast } from "@/components/ui/sonner";
import { api, errMsg } from "@/lib/api";
import { MODES } from "@/lib/modes";
import type { AppProcess, LastRun, Mode, Project, Provider, QueuedPrompt, Session, Settings, Skill } from "@/lib/types";

type Panels = { left: boolean; right: boolean; bottom: boolean };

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
  setMode: (m: Mode) => void;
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
  queuedPrompt: QueuedPrompt | null;
  setQueuedPrompt: (q: QueuedPrompt | null) => void;
  routeFor: (mode: Mode, useRag?: boolean) => { task: string; model: string; provider: string };
  processes: AppProcess[];
  refreshProcesses: () => Promise<void>;
  liveProcess: AppProcess | null;
  pendingCount: number;
  paletteOpen: boolean;
  setPaletteOpen: (v: boolean) => void;
}

const AppCtx = createContext<Ctx>(null as any);
export const useApp = () => useContext(AppCtx);

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setProjectIdRaw] = useState<string | null>(() => localStorage.getItem("harness.project"));
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [mode, setModeRaw] = useState<Mode>("chat");
  const [skills, setSkills] = useState<Skill[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [lastRun, setLastRun] = useState<LastRun | null>(null);
  const [actionsVersion, setAV] = useState(0);
  const [memoryVersion, setMV] = useState(0);
  const [panels, setPanels] = useState<Panels>({ left: true, right: true, bottom: true });
  const [bottomTab, setBottomTab] = useState("terminal");
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [queuedPrompt, setQueuedPrompt] = useState<QueuedPrompt | null>(null);
  const [processes, setProcesses] = useState<AppProcess[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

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
    setActiveFile(null);
    setLastRun(null);
    if (!id) setModeRaw((m) => (MODES[m].requiresProject ? "chat" : m));
  }, []);

  const setMode = useCallback(
    (m: Mode) => {
      if (MODES[m].requiresProject && !activeProjectId) {
        toast.warning("Selecione um projeto para usar Build/Workspace. Fora do projeto, apenas chat livre.");
        return;
      }
      setModeRaw(m);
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
      mode, setMode, skills, refreshSkills, settings, providers, refreshConfig,
      lastRun, setLastRun, actionsVersion, bumpActions: () => setAV((v) => v + 1),
      memoryVersion, bumpMemory: () => setMV((v) => v + 1),
      panels, togglePanel: (k) => setPanels((p) => ({ ...p, [k]: !p[k] })),
      bottomTab, setBottomTab, activeFile, setActiveFile, queuedPrompt, setQueuedPrompt, routeFor,
      processes, refreshProcesses, liveProcess, pendingCount, paletteOpen, setPaletteOpen,
    }),
    [projects, activeProject, setActiveProjectId, refreshProjects, sessions, activeSessionId, refreshSessions, mode, setMode, skills,
      refreshSkills, settings, providers, refreshConfig, lastRun, actionsVersion, memoryVersion, panels, bottomTab, activeFile, queuedPrompt, routeFor, processes, refreshProcesses, liveProcess, pendingCount, paletteOpen],
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
};
