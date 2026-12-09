import { useEffect, useState } from "react";
import { Bell, Brain, FolderKanban, MessagesSquare, Sparkles } from "lucide-react";
import { ChatTab } from "@/components/sidebar/ChatTab";
import { ProjectsTab } from "@/components/sidebar/ProjectsTab";
import { RemindersTab } from "@/components/sidebar/RemindersTab";
import { MemorySection } from "@/components/sidebar/MemorySection";
import { SkillsSection } from "@/components/sidebar/SkillsSection";

// The sidebar in tabs: a thin rail of icons (shell/IconRail, always there on the PC) picks the tab,
// and the panel beside it shows only that one. Chat (the conversations where you are), Projetos (one
// group per project), Lembretes, Memória, Skills. The open tab is remembered.
export type SidebarTab = "chat" | "projetos" | "lembretes" | "memoria" | "skills";
const KEY = "lumna.sidebar-tab";
export const TABS: { id: SidebarTab; label: string; icon: typeof Brain }[] = [
  { id: "chat", label: "Chat", icon: MessagesSquare },
  { id: "projetos", label: "Projetos", icon: FolderKanban },
  { id: "lembretes", label: "Lembretes", icon: Bell },
  { id: "memoria", label: "Memória", icon: Brain },
  { id: "skills", label: "Skills", icon: Sparkles },
];

const saved = (): SidebarTab => {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "conversas") return "projetos";  // the old single tab (projects + conversations)
    if (TABS.some((t) => t.id === v)) return v as SidebarTab;
  } catch {
    /* default */
  }
  return "chat";
};

/** Opens the sidebar's tab (the icon rail calls it before expanding the sidebar). */
export const setSidebarTab = (t: SidebarTab) => {
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* only for now */
  }
  window.dispatchEvent(new CustomEvent("lumna:sidebar-tab", { detail: t }));
};

export const useSidebarTab = (): SidebarTab => {
  const [tab, setTab] = useState<SidebarTab>(saved);
  useEffect(() => {
    const on = (e: Event) => setTab((e as CustomEvent<SidebarTab>).detail);
    window.addEventListener("lumna:sidebar-tab", on);
    return () => window.removeEventListener("lumna:sidebar-tab", on);
  }, []);
  return tab;
};

const TabBody = ({ tab }: { tab: SidebarTab }) =>
  tab === "chat" ? <ChatTab /> : tab === "projetos" ? <ProjectsTab /> : tab === "lembretes" ? <RemindersTab /> : tab === "memoria" ? <MemorySection /> : <SkillsSection />;

/** The phone (Projetos tab of the navbar): the same tabs, in a row on top. */
export const SidebarTabs = ({ className = "" }: { className?: string }) => {
  const tab = useSidebarTab();
  return (
    <div className={`flex flex-col min-h-0 ${className}`}>
      <div className="flex shrink-0 border-b border-line/80 px-1.5 pt-1.5 gap-0.5 overflow-x-auto thin-scroll" role="tablist" data-testid="sidebar-tabs">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setSidebarTab(t.id)} data-testid={`sidebar-tab-${t.id}`}
            className={`flex-1 min-w-[64px] flex flex-col items-center justify-center gap-0.5 h-12 rounded-t-md text-[11px] transition-colors ${
              tab === t.id ? "bg-surface-raised/70 text-fg-strong" : "text-fg-subtle hover:text-fg hover:bg-surface-raised/30"}`}>
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto thin-scroll" data-testid={`sidebar-panel-${tab}`}><TabBody tab={tab} /></div>
    </div>
  );
};

/** The PC: the panel of the tab the rail picked, with its title. */
export const LeftSidebar = () => {
  const tab = useSidebarTab();
  const t = TABS.find((x) => x.id === tab) || TABS[0];
  return (
    <aside className="w-[17rem] shrink-0 border-r border-line bg-tone-side flex flex-col min-h-0" data-testid="project-sidebar">
      <div className="h-12 shrink-0 flex items-center px-5 font-display text-[17px] font-bold text-fg-strong">{t.label}</div>
      <div className="flex-1 min-h-0 overflow-y-auto thin-scroll" data-testid={`sidebar-panel-${tab}`}><TabBody tab={tab} /></div>
    </aside>
  );
};
