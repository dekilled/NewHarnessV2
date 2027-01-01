// The phone's layout: her photo on top (a tap opens everything about her), four areas at the bottom.
// Chat holds the loose conversations; a project's conversations live inside it, and only there.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, KeyRound, Layers, LogOut, RefreshCw, RotateCw, ScrollText, Search, Sparkles } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useApp } from "@/context/AppContext";
import { useAuth } from "@/context/AuthContext";
import { IN_ANDROID_APP, NativeAction, runNativeAction } from "@/lib/nativeApp";
import { useInstallPrompt } from "@/lib/pwa";
import { navAtStart, useKeyboard, useNavHidden, useNavWay } from "@/lib/navBar";
import { ModeSwitcher, useFluidState, useSwitchItems } from "@/components/shell/ModeSwitcher";
import { projectColor } from "@/components/sidebar/ProjectsTab";
import { SkillsSection } from "@/components/sidebar/SkillsSection";
import { MemorySection } from "@/components/sidebar/MemorySection";
import { ChatView } from "@/components/chat/ChatView";
import { onOpenFile } from "@/components/chat/ReadFiles";
import { EMMA_LABEL, EmmaAvatar, type EmmaState } from "@/components/common/EmmaAvatar";
import { ProfileButton } from "@/components/shell/ProfileButton";
import { api } from "@/lib/api";
import { useBackCloses } from "@/lib/backCloses";
import { useEmmaNow } from "@/lib/emmaNow";
import { onMoved } from "@/lib/moved";
import { ago, usePanel, usePulse, type Home } from "@/lib/panel";
import { useNsfw } from "@/lib/profile";
import { onSeedChat } from "@/lib/seed";
import { useFluid } from "@/lib/fluid";
import { MODES } from "@/lib/modes";
import { useLook } from "@/lib/modeLook";
import { EmmaPanel, type PanelTab } from "./EmmaPanel";
import { GitDepsPanel } from "./GitDepsPanel";
import { Ic, type IcName } from "./Ic";
import { MobileTerminal } from "./MobileTerminal";
import { MobileWorkspace } from "./MobileWorkspace";
import { PickProject, ProjectsHome } from "./ProjectsHome";
import { RemindersHome } from "./RemindersHome";
import { TalksSheet } from "./TalksSheet";
import "./lm.css";

const AREAS = [["chat", "Chat", "chat"], ["projects", "Projetos", "pasta"], ["reminders", "Lembretes", "sino"], ["more", "Mais", "mais"]] as const;
type Area = (typeof AREAS)[number][0];
type Sub = "" | "terminal" | "code" | "memory" | "skills";
const SUBS: Record<Exclude<Sub, "">, string> = { terminal: "Terminal", code: "Editor de código", memory: "Memória", skills: "Skills" };

// Kept while the app is open: Ajustes and the voice screen are other pages, and the shell is built again after them.
let booted = false;
let kept: { area: Area; inside: boolean } = { area: "chat", inside: false };
let lastChat: string | null = null;  // the Chat's conversation, to come back to from a project

const APP_MENU: { action: NativeAction; label: string; icon: typeof KeyRound }[] = [
  { action: "login", label: "Ver login e senha", icon: KeyRound },
  { action: "logs", label: "Logs do backend", icon: ScrollText },
  { action: "reload", label: "Recarregar página", icon: RefreshCw },
  { action: "restart", label: "Reiniciar backend", icon: RotateCw },
];

const Head = ({ title, state, onPanel, onBack, tools }: { title: string; state: EmmaState; onPanel: () => void; onBack?: () => void; tools?: React.ReactNode }) => (
  <header className="lm-head" style={{ alignItems: "center", paddingBottom: 14 }}>
    {onBack && <button className="lm-ib" onClick={onBack} aria-label="Voltar" data-testid="sub-back"><Ic n="volta" /></button>}
    <h1 className="lm-tt flex-1 min-w-0 truncate" style={onBack ? { fontSize: 22 } : undefined}>{title}</h1>
    {tools}
    <button onClick={onPanel} aria-label="Abrir o painel da Emma" data-testid="open-panel"><EmmaAvatar size={46} state={state} /></button>
  </header>
);

const More = ({ open }: { open: (s: Sub) => void }) => {
  const nav = useNavigate();
  const fluid = useFluid();
  const { logout } = useAuth();
  const { canInstall, install } = useInstallPrompt();
  const Row = ({ n, icon: I, label, on, id }: { n?: IcName; icon?: typeof KeyRound; label: string; on: () => void; id: string }) => (
    <button className="lm-rw" onClick={on} data-testid={`mobile-menu-${id}`}>{n ? <Ic n={n} /> : I && <I strokeWidth={1.9} />}<span className="m"><b>{label}</b></span><Ic n="vai" className="e" /></button>
  );
  return (
    <section className="lm-body" data-testid="more-home">
      <Row n="term" label="Terminal" on={() => open("terminal")} id="terminal" />
      <Row n="cod" label="Editor de código" on={() => open("code")} id="code" />
      <Row n="mem" label="Memória" on={() => open("memory")} id="memory" />
      <Row icon={Sparkles} label="Skills" on={() => open("skills")} id="skills" />
      <Row n="raio" label="Comandos" on={() => nav("/comandos")} id="commands" />
      {!fluid && <Row icon={Layers} label="Modos" on={() => nav("/modos")} id="modes" />}
      <Row n="aj" label="Ajustes" on={() => nav("/config")} id="settings" />
      <p className="lm-sec">O aplicativo</p>
      {canInstall && <Row icon={Download} label="Instalar o app" on={install} id="install" />}
      {IN_ANDROID_APP && APP_MENU.map((x) => <Row key={x.action} icon={x.icon} label={x.label} on={() => runNativeAction(x.action)} id={x.action} />)}
      <Row icon={LogOut} label="Sair" on={logout} id="logout" />
    </section>
  );
};

/** What a new conversation shows: in the Chat, three ways to start. */
const ChatHome = ({ home, onTalk, onVoice, onStart }: { home: Home | null; onTalk: (pid: string | null, sid: string) => void; onVoice: () => void; onStart: () => void }) => {
  const look = useLook();
  // What this mode does and its ideas to start, as before the new layout.
  const ideas = (
    <div className="lm-ideas" data-testid="mode-ideas">
      <p className="lm-caps">{look.caps.map((c) => <span key={c.label} className={c.ok ? "ok" : ""}>{c.label}</span>)}</p>
      {look.suggestions.map((s, i) => <button key={s} onClick={() => window.dispatchEvent(new CustomEvent("lumna:say", { detail: s }))} data-testid={`mode-suggestion-${i}`}>{s}<Ic n="vai" /></button>)}
    </div>
  );
  const { user } = useAuth() as { user: { name?: string } | null };
  const { projects, activeProject } = useApp();
  const last = home?.last;
  if (activeProject) return <div className="lm-hello" data-testid="project-hello"><h1>{activeProject.name}</h1><p>Conversa nova deste projeto.</p>{ideas}</div>;
  const name = user?.name?.trim().split(/\s+/)[0];
  const where = last?.project_id && projects.find((p) => p.id === last.project_id)?.name;
  return (
    <div className="lm-hello" data-testid="chat-hello">
      <h1>{name ? `Oi, ${name}.` : "Oi."}</h1>
      <p>O que a gente faz hoje?</p>
      <button className="lm-sg" onClick={onStart} data-testid="start-app"><Ic n="art" /><span>Criar um app<small>Você conta a ideia, e a conversa vira projeto</small></span></button>
      {last && <button className="lm-sg" onClick={() => onTalk(last.project_id, last.id)} data-testid="start-last"><Ic n="arq" /><span className="min-w-0"><span className="block truncate">Continuar {last.title}</span><small>{[where || "Chat", ago(last.updated_at)].join(", ")}</small></span></button>}
      <button className="lm-sg" onClick={onVoice} data-testid="start-voice"><Ic n="voz" /><span>Conversar por voz<small>A moldura acompanha quem está falando</small></span></button>
      {ideas}
    </div>
  );
};

export const MobileShell = () => {
  const { projects, activeProject, setActiveProjectId, sessions, activeSessionId, setActiveSessionId, queuedPrompt, setPaletteOpen, focusMessageId, setFocusMessageId, actionsVersion, setActiveFile, setMode } = useApp();
  const navigate = useNavigate();
  const nsfw = useNsfw();
  const [area, setArea] = useState<Area>(kept.area);
  const [inside, setInside] = useState(kept.inside);  // Projetos: one open, or the list
  const [sub, setSub] = useState<Sub>("");
  const [talks, setTalks] = useState(false);
  const [panel, setPanel] = useState(false);
  const [tab, setTab] = useState<PanelTab>("activity");
  const [slide, setSlide] = useState(false);
  const pid = activeProject?.id ?? null;
  const talking = area === "chat" || (area === "projects" && inside);
  kept = { area, inside };

  const now = useEmmaNow();
  const pulse = usePulse(`${actionsVersion}|${now?.state}|${panel}`);
  const state: EmmaState = now ? now.state : pulse.waiting.length ? "waiting" : pulse.working.length ? "working" : "ready";
  const waitingIn = useMemo(() => new Set(pulse.waiting.map((w) => w.project_id ?? "")), [pulse]);
  const [home] = usePanel<Home>("home", {}, `${area}|${inside}|${activeSessionId}|${now?.state === "ready"}|${projects.length}|${nsfw}`);

  // The app opens on the Chat's first screen (unless she was working somewhere: AppContext goes there).
  const here = useCallback((project: boolean) => { setArea(project ? "projects" : "chat"); setInside(project); setSub(""); }, []);
  useEffect(() => {
    if (!booted) { booted = true; if (localStorage.getItem("harness.project")) setActiveProjectId(null); }
    else if (pid && area === "chat") here(true);  // the voice screen made a project of the conversation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (!pid && activeSessionId) lastChat = activeSessionId; }, [pid, activeSessionId]);

  // Anything that changes the conversation from elsewhere (search, a reminder, "Emma, conserta") brings it to the screen.
  const quiet = useRef(true);
  const tool = useRef<Sub>("");
  tool.current = area === "more" ? sub : "";
  useEffect(() => {
    if (quiet.current) { quiet.current = false; return; }
    if (tool.current && !activeSessionId && !queuedPrompt) return;  // a repository cloned in Git: he stays there, now in its project
    here(!!pid);
  }, [pid, activeSessionId, queuedPrompt, here]);
  useEffect(() => { if (focusMessageId) { here(!!pid); setPanel(false); } }, [focusMessageId, pid, here]);
  useEffect(() => onOpenFile(() => { setArea("more"); setSub("code"); setPanel(false); }), []);
  useEffect(() => onSeedChat(() => { if (area !== "chat" && !(area === "projects" && inside)) here(!!pid); }), [area, inside, pid, here]);
  useEffect(() => onMoved(() => { setSlide(true); setTimeout(() => setSlide(false), 600); }), []);

  const openTalk = (project: string | null, sid: string | null, message?: string) => {
    setPanel(false);
    if (project !== pid) setActiveProjectId(project);
    setActiveSessionId(sid);
    if (message) setFocusMessageId(message);
    wanted.current = sid;
    here(!!project);
  };
  // A conversation he opens comes back in the action it was in (its project's list arrives a moment later).
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    const s = sessions.find((x) => x.id === wanted.current);
    if (!s || s.id !== activeSessionId) return;
    wanted.current = null;
    if (!(MODES[s.mode] || MODES.chat).requiresProject || pid) setMode(s.mode, s.mode_id);
  }, [sessions, activeSessionId, pid, setMode]);
  const go = async (k: Area) => {
    setSub("");
    setPanel(false);
    if (k === "projects") setInside(false);
    if (k !== "chat") return setArea(k);
    if (pid) {
      setActiveProjectId(null);
      const back = lastChat;  // unless it became a project's since
      if (back) api.get<{ id: string }[]>("/sessions", { params: { project_id: "none" } }).then(({ data }) => { if (data.some((s) => s.id === back)) setActiveSessionId(back); }).catch(() => {});
    }
    setArea("chat");
  };
  const pickFor = (id: string) => { quiet.current = true; setActiveProjectId(id); };
  const openPanel = () => { setTab(pulse.waiting.some((w) => !pid || w.project_id === pid) ? "approvals" : "activity"); setPanel(true); };
  const voice = () => navigate(`/conversa${activeSessionId ? `?session=${activeSessionId}` : ""}`);
  useBackCloses(area !== "chat", () => (sub ? setSub("") : area === "projects" && inside ? setInside(false) : go("chat")));

  // In a conversation the bar leaves by the grip or by the keyboard, as he chose (lib/navBar).
  const navWay = useNavWay();
  const dragged = useNavHidden();
  const keyboard = useKeyboard();
  const opened = useRef<{ talking: boolean; sid: string | null; pid: string | null }>({ talking: false, sid: null, pid: null });
  useEffect(() => {
    // Each conversation that opens starts as he set it; the first message giving the new one its id isn't an opening.
    const was = opened.current;
    opened.current = { talking, sid: activeSessionId, pid };
    if (talking && (!was.talking || was.pid !== pid || (was.sid && was.sid !== activeSessionId))) navAtStart();
  }, [talking, activeSessionId, pid]);
  const away = talking && (navWay === "grip" ? dragged : keyboard);
  const fluidState = useFluidState(false);
  const switchItems = useSwitchItems(false);
  const switchRow = talking && !fluidState.on && switchItems.length > 1;

  // The editor stays without the wallpaper behind it.
  const solid = sub === "code" && !!pid;
  useEffect(() => {
    document.body.classList.toggle("harness-solid", solid);
    return () => document.body.classList.remove("harness-solid");
  }, [solid]);

  const title0 = sessions.find((s) => s.id === activeSessionId)?.title;
  const empty = <ChatHome home={home} onTalk={openTalk} onVoice={voice} onStart={() => window.dispatchEvent(new CustomEvent("lumna:seed", { detail: "Cria um app pra mim: " }))} />;
  const title = area === "projects" ? "Projetos" : area === "reminders" ? "Lembretes" : "Mais";
  return (
      <div className="lm h-[100dvh] flex flex-col overflow-hidden" data-testid="mobile-shell">
        {talking ? (
          <>
            <header className={`lm-head ${slide ? "lm-slide" : ""}`}>
              <button className="lm-ib" onClick={() => (pid ? setInside(false) : setTalks(true))} aria-label={pid ? "Voltar aos projetos" : "Conversas"} data-testid={pid ? "back-projects" : "talks-btn"}><Ic n={pid ? "volta" : "menu"} /></button>
              <button className="lm-who" onClick={openPanel} aria-label="Abrir o painel da Emma" data-testid="open-panel">
                <EmmaAvatar size={66} state={state} />
                <b data-testid="mobile-project-name">{activeProject ? <><i className="lm-pd" style={{ "--pc": projectColor(activeProject.id) } as React.CSSProperties} /><span>{activeProject.name}</span></> : "Emma"}</b>
                <span className="lm-st" data-testid="emma-state">{EMMA_LABEL[state]}</span>
                {title0 && <span className="lm-talk" data-testid="chat-session-title">{title0}</span>}
              </button>
              {nsfw && <ProfileButton className="w-11 h-11 -mr-2 mt-px" />}
              <button className="lm-ib" onClick={() => (pid ? setTalks(true) : voice())} aria-label={pid ? "Conversas do projeto" : "Conversar por voz"} data-testid={pid ? "talks-btn" : "voice-mode-btn"}><Ic n={pid ? "menu" : "voz"} /></button>
            </header>
            {switchRow && <div className="overflow-x-auto px-3 pb-1 shrink-0"><ModeSwitcher withWorkspace={false} /></div>}
            <main className={`flex-1 min-h-0 ${slide ? "lm-slide" : ""}`}><ChatView slim empty={empty} /></main>
          </>
        ) : (
          <>
            <Head title={sub ? SUBS[sub] : title} state={state} onPanel={openPanel} onBack={sub ? () => setSub("") : undefined}
              tools={area === "more" && !sub && <>
                <button className="w-11 h-11 grid place-items-center" aria-label="Buscar" onClick={() => setPaletteOpen(true)}><Search className="w-5 h-5" /></button>
                <ProfileButton className="w-11 h-11" />
              </>} />
            {area === "projects" && <ProjectsHome home={home} waiting={waitingIn} onOpen={openTalk} />}
            {area === "reminders" && <RemindersHome />}
            {area === "more" && !sub && <More open={setSub} />}
            {sub === "skills" && <main className="flex-1 min-h-0 overflow-y-auto text-fg p-3 mobile-touch"><SkillsSection /></main>}
            {sub && sub !== "skills" && !activeProject && <PickProject onPick={pickFor}>{sub === "terminal" && <div className="mb-5"><GitDepsPanel /></div>}</PickProject>}
            {sub && sub !== "skills" && activeProject && (
              <main className="flex-1 min-h-0 overflow-y-auto text-fg">{sub === "terminal" ? <MobileTerminal /> : sub === "code" ? <MobileWorkspace /> : <div className="p-3 mobile-touch"><MemorySection /></div>}</main>
            )}
          </>
        )}
        <nav className={`lm-nav ${away ? "off" : ""}`} data-testid="mobile-tab-bar" aria-hidden={away}>
          {AREAS.map(([k, label, icon]) => (
            <button key={k} className={area === k ? "on" : ""} onClick={() => go(k)} data-testid={`mobile-tab-${k}`} aria-current={area === k ? "page" : undefined}>
              <Ic n={icon} />{label}
              {k === "projects" && area !== k && pulse.waiting.some((w) => w.project_id) && <span className="lm-badge" data-testid="mobile-approvals-badge">{pulse.waiting.filter((w) => w.project_id).length}</span>}
            </button>
          ))}
        </nav>
        {panel && <EmmaPanel project={talking ? activeProject : null} state={state} tab={tab} setTab={setTab} waiting={pulse.waiting.filter((w) => !talking || !pid || w.project_id === pid).length} again={`${actionsVersion}|${state}|${pulse.waiting.length}`}
          onClose={() => setPanel(false)} goTo={(p, m) => openTalk(p.project_id && projects.some((x) => x.id === p.project_id) ? p.project_id : null, p.session_id, m)}
          onEdit={(id, path) => {
            setPanel(false);
            if (id !== pid) pickFor(id);
            setActiveFile(path);
            setArea("more");
            setSub("code");
          }} />}
        <TalksSheet open={talks} onClose={() => setTalks(false)} />
      </div>
  );
};
