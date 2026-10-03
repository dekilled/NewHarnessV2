import { useState } from "react";
import { Code2, MonitorPlay } from "lucide-react";
import { ChatView } from "@/components/chat/ChatView";
import { FileTree } from "./FileTree";
import { EditorPane } from "./EditorPane";
import { PreviewPane } from "./PreviewPane";

export const WorkspaceView = () => {
  const [tab, setTab] = useState<"editor" | "preview">("editor");
  return (
    <div className="flex h-full min-h-0" data-testid="workspace-view">
      <FileTree />
      <div className="flex-1 min-w-0 flex flex-col border-r border-slate-800">
        <div className="flex items-center gap-1 border-b border-slate-800 px-2 bg-slate-950/50 shrink-0">
          {([["editor", "Editor", Code2], ["preview", "Preview", MonitorPlay]] as const).map(([k, label, Icon]) => (
            <button key={k} data-testid={`workspace-tab-${k}`} onClick={() => setTab(k)} className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors ${tab === k ? "border-cyan-500 text-cyan-300" : "border-transparent text-slate-400 hover:text-slate-200"}`}>
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>
        <div className="flex-1 min-h-0">{tab === "editor" ? <EditorPane /> : <PreviewPane />}</div>
      </div>
      {/* Proportional so the editor keeps room on medium screens (with both side panels open). */}
      <div className="w-[clamp(260px,34%,400px)] shrink-0 min-h-0">
        <ChatView compact />
      </div>
    </div>
  );
};
