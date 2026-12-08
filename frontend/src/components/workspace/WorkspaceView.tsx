import { useEffect, useState } from "react";
import { Code2, MonitorPlay, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { useApp } from "@/context/AppContext";
import { ChatView } from "@/components/chat/ChatView";
import { FileTree } from "./FileTree";
import { EditorPane } from "./EditorPane";
import { PreviewPane } from "./PreviewPane";

const handle = "bg-surface-raised hover:bg-brand-400/60 data-[resize-handle-state=drag]:bg-brand-500/80 transition-colors";

export const WorkspaceView = () => {
  const { panels, togglePanel } = useApp();
  const [tab, setTab] = useState<"editor" | "preview">("editor");

  // Ctrl+B shows/hides the explorer (captured before Monaco sees it).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        e.stopPropagation();
        togglePanel("explorer");
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [togglePanel]);

  const ExplorerIcon = panels.explorer ? PanelLeftClose : PanelLeftOpen;
  return (
    <div className="h-full min-h-0" data-testid="workspace-view">
      {/* Sizes are remembered per combination of visible panels. */}
      <ResizablePanelGroup direction="horizontal" autoSaveId="lumna.workspace">
        {panels.explorer && (
          <>
            <ResizablePanel id="tree" order={1} defaultSize={20} minSize={12} maxSize={40}>
              <FileTree fill />
            </ResizablePanel>
            <ResizableHandle className={handle} data-testid="workspace-resize-tree" />
          </>
        )}
        <ResizablePanel id="editor" order={2} defaultSize={panels.explorer ? 50 : 70} minSize={25}>
          <div className="h-full min-w-0 flex flex-col">
            <div className="flex items-center gap-1 border-b border-line px-1 bg-surface-sunken/50 shrink-0">
              <button data-testid="workspace-explorer-toggle" onClick={() => togglePanel("explorer")} title={`${panels.explorer ? "Esconder" : "Mostrar"} explorador (Ctrl+B)`} aria-label="Alternar explorador"
                className="w-7 h-7 grid place-items-center rounded text-fg-muted hover:text-fg-strong hover:bg-surface-raised/70">
                <ExplorerIcon className="w-4 h-4" />
              </button>
              {([["editor", "Editor", Code2], ["preview", "Preview", MonitorPlay]] as const).map(([k, label, Icon]) => (
                <button key={k} data-testid={`workspace-tab-${k}`} onClick={() => setTab(k)} className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors ${tab === k ? "border-brand2-500 text-brand2-300" : "border-transparent text-fg-muted hover:text-fg"}`}>
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              ))}
            </div>
            <div className="flex-1 min-h-0">{tab === "editor" ? <EditorPane /> : <PreviewPane />}</div>
          </div>
        </ResizablePanel>
        <ResizableHandle className={handle} data-testid="workspace-resize-chat" />
        <ResizablePanel id="chat" order={3} defaultSize={30} minSize={18} maxSize={60}>
          <div className="h-full min-h-0" data-testid="workspace-chat">
            <ChatView compact />
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
};
