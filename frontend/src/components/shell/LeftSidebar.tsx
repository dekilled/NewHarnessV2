import { ProjectsSection } from "@/components/sidebar/ProjectsSection";
import { SessionsSection } from "@/components/sidebar/SessionsSection";
import { MemorySection } from "@/components/sidebar/MemorySection";
import { SkillsSection } from "@/components/sidebar/SkillsSection";

export const LeftSidebar = () => (
  <aside className="w-64 shrink-0 border-r border-slate-800 bg-tone-side overflow-y-auto thin-scroll" data-testid="project-sidebar">
    <ProjectsSection />
    <SessionsSection />
    <MemorySection />
    <SkillsSection />
  </aside>
);
