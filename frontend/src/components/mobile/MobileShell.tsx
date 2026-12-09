import { useEffect, useRef, useState } from "react";
import { Code2, Download, Layers, FolderGit2, KeyRound, LogOut, MessageSquare, MoreVertical, RefreshCw, RotateCw, ScrollText, Search, Settings2, ShieldCheck, TerminalSquare, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import { useApp } from "@/context/AppContext";
import { useAuth } from "@/context/AuthContext";
import { autoHideNav } from "@/lib/navPref";
import { useLook, useWorkspaceAvailable } from "@/lib/modeLook";
import { IN_ANDROID_APP, NativeAction, runNativeAction } from "@/lib/nativeApp";
import { useInstallPrompt } from "@/lib/pwa";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MobileChromeContext } from "./MobileChrome";
import { ModeSwitcher } from "@/components/shell/ModeSwitcher";
import { ChatView } from "@/components/chat/ChatView";
import { ApprovalQueue } from "@/components/bottom/ApprovalQueue";
import { SidebarTabs } from "@/components/shell/LeftSidebar";
import { onSeedChat } from "@/lib/seed";
import { MobileWorkspace } from "./MobileWorkspace";
import { Crystal, Wordmark } from "@/components/common/Brand";
import { MobileTerminal } from "./MobileTerminal";
import { ProfileButton } from "@/components/shell/ProfileButton";

const TABS = [
  { k: "chat", label: "Chat", icon: MessageSquare },
  { k: "projects", label: "Projetos", icon: FolderGit2 },
  { k: "workspace", label: "Workspace", icon: Code2 },
  { k: "terminal", label: "Terminal", icon: TerminalSquare },
  { k: "approvals", label: "Aprovações", icon: ShieldCheck },
];

const APP_MENU: { action: NativeAction; label: string; icon: typeof KeyRound }[] = [
  { action: "login", label: "Ver login e senha", icon: KeyRound },
  { action: "logs", label: "Logs do backend", icon: ScrollText },
  { action: "reload", label: "Recarregar página", icon: RefreshCw },
  { action: "restart", label: "Reiniciar backend", icon: RotateCw },
];

/** Menu of the Android app (replaces the native title bar the app no longer shows). */
const AndroidAppMenu = () => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button data-testid="mobile-app-menu-btn" aria-label="Menu do app" className="w-11 h-11 grid place-items-center text-fg-muted"><MoreVertical className="w-4 h-4" /></button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-56 bg-tone-panel border-line text-fg" data-testid="mobile-app-menu">
      {APP_MENU.map(({ action, label, icon: Icon }, i) => (
        <div key={action}>
          {i === 2 && <DropdownMenuSeparator className="bg-surface-raised" />}
          <DropdownMenuItem data-testid={`mobile-app-menu-${action}`} onSelect={() => runNativeAction(action)} className="gap-2.5 min-h-[44px] focus:bg-surface-raised focus:text-fg-strong">
            <Icon className="w-4 h-4 text-fg-muted" /> {label}
          </DropdownMenuItem>
        </div>
      ))}
    </DropdownMenuContent>
  </DropdownMenu>
);

const NeedProject = () => <div className="p-6 text-sm text-fg-subtle">Selecione um projeto na aba Projetos.</div>;

// Only in a phone browser that offers installing LUMNA (never inside the Android app).
const InstallButton = () => {
  const { canInstall, install } = useInstallPrompt();
  if (!canInstall) return null;
  return <button data-testid="mobile-install-app-btn" aria-label="Instalar app" onClick={install} className="w-11 h-11 grid place-items-center text-brand-300"><Download className="w-4 h-4" /></button>;
};

export const MobileShell = () => {
  const { activeProject, mode, pendingCount, activeSessionId, queuedPrompt, setPaletteOpen, focusMessageId } = useApp();
  const { logout } = useAuth();
  const [tab, setTab] = useState("chat");
  useEffect(() => onSeedChat(() => setTab("chat")), []);  // "Levar pro chat" from the Lembretes tab
  // The chat composer's handle can hide the tab bar to give the conversation more room.
  // "Esconder a barra de abas no Chat" (Aparência): it starts hidden, and hides again each time the Chat comes back.
  const [navHidden, setNavHidden] = useState(autoHideNav);
  const hideNav = navHidden && tab === "chat";
  useEffect(() => {
    if (tab === "chat" && autoHideNav()) setNavHidden(true);
  }, [tab]);
  const first = useRef(true);
  const m = useLook();
  const workspace = useWorkspaceAvailable();
  const tabs = TABS.filter((t) => t.k !== "workspace" || workspace);
  useEffect(() => {
    if (tab === "workspace" && !workspace) setTab("chat");
  }, [tab, workspace]);

  // Só a aba Workspace (editor/preview/file tree) fica sem imagem de fundo; o chat mantém.
  useEffect(() => {
    document.body.classList.toggle("harness-solid", tab === "workspace");
    return () => document.body.classList.remove("harness-solid");
  }, [tab]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setTab("chat");
  }, [activeSessionId, queuedPrompt]);

  // A search result in the session already open still has to bring the chat back.
  useEffect(() => {
    if (focusMessageId) setTab("chat");
  }, [focusMessageId]);

  return (
    <MobileChromeContext.Provider value={{ navHidden: hideNav, setNavHidden }}>
    <div className="h-[100dvh] flex flex-col bg-tone-app text-fg overflow-hidden" data-testid="mobile-shell">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-40 transition-[background] duration-500" style={{ background: `radial-gradient(80% 100% at 20% 0%, ${m.hex}1f, transparent)` }} />
      <header className="relative z-10 shrink-0 px-3 pt-[max(env(safe-area-inset-top),8px)] pb-2 border-b border-line/80 glass">
        <div className="flex items-center gap-2 h-10">
          <Crystal size={24} glow={m.hex} />
          <button onClick={() => setTab("projects")} className="min-w-0 text-left" data-testid="mobile-project-name">
            <Wordmark className="block text-[13px] leading-tight text-fg-strong" />
            <div className="text-[11px] text-fg-subtle truncate">{activeProject ? activeProject.name : "chat livre"}</div>
          </button>
          <div className="ml-auto flex items-center">
            <button data-testid="mobile-palette-btn" onClick={() => setPaletteOpen(true)} className="w-11 h-11 grid place-items-center text-fg-muted"><Search className="w-4 h-4" /></button>
            <InstallButton />
            <Link to="/modos" data-testid="mobile-modes-link" aria-label="Modos" className="w-11 h-11 grid place-items-center text-fg-muted"><Layers className="w-4 h-4" /></Link>
            <Link to="/comandos" data-testid="mobile-commands-link" aria-label="Comandos do assistente" className="w-11 h-11 grid place-items-center text-fg-muted"><Zap className="w-4 h-4" /></Link>
            <ProfileButton className="w-11 h-11" />
            <Link to="/config" data-testid="mobile-settings-link" className="w-11 h-11 grid place-items-center text-fg-muted"><Settings2 className="w-4 h-4" /></Link>
            <button data-testid="mobile-logout-btn" onClick={logout} className="w-11 h-11 grid place-items-center text-fg-muted"><LogOut className="w-4 h-4" /></button>
            {IN_ANDROID_APP && <AndroidAppMenu />}
          </div>
        </div>
        {tab === "chat" && <div className="overflow-x-auto -mx-1 px-1 pt-1"><ModeSwitcher withWorkspace={false} /></div>}
      </header>
      <main className="relative z-10 flex-1 min-h-0 overflow-hidden" data-testid={`mobile-tab-content-${tab}`}>
        {tab === "chat" && <ChatView />}
        {tab === "projects" && (
          <SidebarTabs className="h-full mobile-touch pb-4" />
        )}
        {tab === "workspace" && (activeProject ? <MobileWorkspace /> : <NeedProject />)}
        {tab === "terminal" && <MobileTerminal />}
        {tab === "approvals" && (activeProject ? <ApprovalQueue /> : <NeedProject />)}
      </main>
      <nav
        className={`relative z-10 shrink-0 grid glass overflow-hidden transition-[max-height,opacity] duration-200 ${hideNav ? "max-h-0 opacity-0" : "max-h-24 opacity-100 border-t border-line safe-bottom"}`}
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        aria-hidden={hideNav}
        data-testid="mobile-tab-bar"
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.k;
          return (
            <button key={t.k} data-testid={`mobile-tab-${t.k}`} onClick={() => setTab(t.k)} className={`relative flex flex-col items-center justify-center gap-0.5 h-16 text-[10.5px] transition-colors ${active ? "" : "text-fg-subtle"}`} style={active ? { color: m.hex } : undefined}>
              <Icon className="w-5 h-5" />
              {t.label}
              {t.k === "approvals" && pendingCount > 0 && (
                <span className="absolute top-2 right-[22%] min-w-[18px] h-[18px] px-1 rounded-full bg-yellow-400 text-fg-inverse text-[10px] font-bold grid place-items-center" data-testid="mobile-approvals-badge">{pendingCount}</span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
    </MobileChromeContext.Provider>
  );
};
