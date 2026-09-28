import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { useApp } from "@/context/AppContext";
import { TopBar } from "@/components/shell/TopBar";
import { LeftSidebar } from "@/components/shell/LeftSidebar";
import { RightPanel } from "@/components/shell/RightPanel";
import { BottomPanel } from "@/components/shell/BottomPanel";
import { ChatView } from "@/components/chat/ChatView";
import { WorkspaceView } from "@/components/workspace/WorkspaceView";

export default function Cockpit() {
  const { panels, mode } = useApp();
  return (
    <div className="grain h-screen flex flex-col bg-[#0b0f19] text-slate-200 overflow-hidden" data-testid="cockpit-root">
      <TopBar />
      <div className="relative z-10 flex flex-1 min-h-0">
        {panels.left && <LeftSidebar />}
        <ResizablePanelGroup direction="vertical" className="flex-1 min-w-0">
          <ResizablePanel id="main" order={1} defaultSize={72} minSize={30}>
            <div className="flex h-full min-h-0">
              <main className="flex-1 min-w-0 h-full" data-testid="center-stage">
                {mode === "workspace" ? <WorkspaceView /> : <ChatView />}
              </main>
              {panels.right && <RightPanel />}
            </div>
          </ResizablePanel>
          {panels.bottom && (
            <>
              <ResizableHandle className="bg-slate-800 hover:bg-indigo-500/60 transition-colors" />
              <ResizablePanel id="bottom" order={2} defaultSize={28} minSize={10}>
                <BottomPanel />
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </div>
    </div>
  );
}
