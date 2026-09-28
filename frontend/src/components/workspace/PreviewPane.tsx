import { useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { API } from "@/lib/api";

export const PreviewPane = () => {
  const { activeProject, actionsVersion } = useApp();
  const [path, setPath] = useState("index.html");
  const [key, setKey] = useState(0);
  if (!activeProject) return null;
  const src = `${API}/projects/${activeProject.id}/preview/${path}?v=${key}-${actionsVersion}`;
  return (
    <div className="h-full flex flex-col" data-testid="preview-pane">
      <div className="h-9 flex items-center gap-2 px-3 border-b border-slate-800 shrink-0">
        <span className="text-[11px] text-slate-500 font-mono">/</span>
        <input data-testid="preview-path-input" value={path} onChange={(e) => setPath(e.target.value)} className="flex-1 bg-transparent font-mono text-xs text-slate-200 focus:outline-none" />
        <button data-testid="preview-reload-btn" onClick={() => setKey((k) => k + 1)} className="text-slate-400 hover:text-slate-100"><RefreshCw className="w-3.5 h-3.5" /></button>
        <a data-testid="preview-open-external" href={src} target="_blank" rel="noreferrer" className="text-slate-400 hover:text-slate-100"><ExternalLink className="w-3.5 h-3.5" /></a>
      </div>
      <iframe key={key} title="preview" src={src} sandbox="allow-scripts allow-forms" className="flex-1 w-full bg-white" data-testid="preview-iframe" />
    </div>
  );
};
