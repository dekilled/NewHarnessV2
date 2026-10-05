import { useEffect, useState } from "react";
import { Brain, MessagesSquare, Sparkles } from "lucide-react";
import { ProjectsSection } from "@/components/sidebar/ProjectsSection";
import { SessionsSection } from "@/components/sidebar/SessionsSection";
import { MemorySection } from "@/components/sidebar/MemorySection";
import { SkillsSection } from "@/components/sidebar/SkillsSection";

// The sidebar in three tabs, so the conversations get the whole height: Conversas (projects +
// sessions), Memória, Skills. The open tab is remembered; the icon rail opens a given one.
export type SidebarTab = "conversas" | "memoria" | "skills";
const KEY = "lumna.sidebar-tab";
const TABS: { id: SidebarTab; label: string; icon: typeof Brain }[] = [
  { id: "conversas", label: "Conversas", icon: MessagesSquare },
  { id: "memoria", label: "Memória", icon: Brain },
  { id: "skills", label: "Skills", icon: Sparkles },
];

const saved = (): SidebarTab => {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "conversas" || v === "memoria" || v === "skills") return v;
  } catch {
    /* default */
  }
  return "conversas";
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

export const SidebarTabs = ({ className = "" }: { className?: string }) => {
  const [tab, setTab] = useState<SidebarTab>(saved);
  useEffect(() => {
    const on = (e: Event) => setTab((e as CustomEvent<SidebarTab>).detail);
    window.addEventListener("lumna:sidebar-tab", on);
    return () => window.removeEventListener("lumna:sidebar-tab", on);
  }, []);
  return (
    <div className={`flex flex-col min-h-0 ${className}`}>
      <div className="flex shrink-0 border-b border-slate-800/80 px-1.5 pt-1.5 gap-0.5" role="tablist" data-testid="sidebar-tabs">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setSidebarTab(t.id)} data-testid={`sidebar-tab-${t.id}`}
            className={`flex-1 flex items-center justify-center gap-1.5 h-8 rounded-t-md text-[12px] transition-colors ${
              tab === t.id ? "bg-slate-800/70 text-slate-100" : "text-slate-500 hover:text-slate-200 hover:bg-slate-800/30"}`}>
            <t.icon className="w-3.5 h-3.5" /> {t.label}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto thin-scroll" data-testid={`sidebar-panel-${tab}`}>
        {tab === "conversas" && (
          <>
            <ProjectsSection />
            <SessionsSection />
          </>
        )}
        {tab === "memoria" && <MemorySection />}
        {tab === "skills" && <SkillsSection />}
      </div>
    </div>
  );
};

export const LeftSidebar = () => (
  <aside className="w-64 shrink-0 border-r border-slate-800 bg-tone-side flex flex-col min-h-0" data-testid="project-sidebar">
    <SidebarTabs className="flex-1" />
  </aside>
);
