import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { useEffect } from "react";
import { useApp } from "@/context/AppContext";
import { useIsMobile } from "@/hooks/useIsMobile";
import { MODES } from "@/lib/modes";
import { TopBar } from "@/components/shell/TopBar";
import { LeftSidebar } from "@/components/shell/LeftSidebar";
import { IconRail } from "@/components/shell/IconRail";
import { RightPanel } from "@/components/shell/RightPanel";
import { EmmaProfile } from "@/components/shell/EmmaProfile";
import { BottomPanel } from "@/components/shell/BottomPanel";
import { StatusBar } from "@/components/shell/StatusBar";
import { CommandPalette } from "@/components/shell/CommandPalette";
import { ChatView } from "@/components/chat/ChatView";
import { WorkspaceView } from "@/components/workspace/WorkspaceView";
import { MobileShell } from "@/components/mobile/MobileShell";
import { useReminderSync } from "@/lib/reminders";
import { useOpenFromAssistant } from "@/hooks/useOpenFromAssistant";

const DesktopShell = () => {
  const { panels, mode } = useApp();
  const m = MODES[mode];
  // Workspace no desktop: sem imagem de fundo (background sólido do tema, superfícies opacas).
  useEffect(() => {
    document.body.classList.toggle("harness-solid", mode === "workspace");
    return () => document.body.classList.remove("harness-solid");
  }, [mode]);
  return (
    <div className="grain relative h-screen flex flex-col bg-tone-app text-fg overflow-hidden" data-testid="cockpit-root">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 z-0 transition-[background] duration-700" style={{ background: `radial-gradient(50% 100% at 35% 0%, ${m.hex}14, transparent)` }} data-testid="mode-tint" />
      <TopBar />
      <div className="relative z-10 flex flex-1 min-h-0">
        <IconRail />
        {panels.left && <LeftSidebar />}
        <ResizablePanelGroup direction="vertical" autoSaveId="lumna.main" className="flex-1 min-w-0">
          <ResizablePanel id="main" order={1} defaultSize={panels.bottom ? 72 : 100} minSize={30}>
            <div className="flex h-full min-h-0">
              <main className="flex-1 min-w-0 h-full" data-testid="center-stage">
                {mode === "workspace" ? <WorkspaceView /> : <ChatView />}
              </main>
              {panels.right && <RightPanel />}
            </div>
          </ResizablePanel>
          {panels.bottom && (
            <>
              <ResizableHandle className="bg-surface-raised hover:bg-brand-400/60 transition-colors" />
              <ResizablePanel id="bottom" order={2} defaultSize={28} minSize={10}>
                <BottomPanel />
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </div>
      <StatusBar />
      <EmmaProfile />
    </div>
  );
};

export default function Cockpit() {
  const isMobile = useIsMobile();
  useReminderSync();
  useOpenFromAssistant();
  return (
    <>
      {isMobile ? <MobileShell /> : <DesktopShell />}
      <CommandPalette />
    </>
  );
}
