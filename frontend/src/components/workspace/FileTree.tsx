import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, FileCode2, Folder, Loader2, RefreshCw, Upload } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { toast } from "@/components/ui/sonner";
import { api, errMsg } from "@/lib/api";

type Node = { name: string; path: string; type: "dir" | "file"; children?: Node[]; ignored?: boolean };
type Row = { node: Node; depth: number };

const flatten = (nodes: Node[], open: Set<string>, depth = 0, out: Row[] = []): Row[] => {
  for (const n of nodes) {
    out.push({ node: n, depth });
    if (n.type === "dir" && open.has(n.path) && n.children) flatten(n.children, open, depth + 1, out);
  }
  return out;
};

export const FileTree = ({ full = false }: { full?: boolean }) => {
  const { activeProject, actionsVersion, activeFile, setActiveFile } = useApp();
  const [nodes, setNodes] = useState<Node[]>([]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const picker = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  // Uploads into the folder of the open file (or the project root).
  const upload = async (files: File[]) => {
    if (!activeProject || !files.length) return;
    const dir = activeFile?.includes("/") ? activeFile.slice(0, activeFile.lastIndexOf("/")) : "";
    setUploading(true);
    try {
      for (const f of files) {
        const form = new FormData();
        form.append("file", f);
        form.append("dir", dir);
        const { data } = await api.post(`/projects/${activeProject.id}/upload`, form);
        toast.success(`Enviado: ${data.path}`);
      }
      await load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setUploading(false);
    }
  };

  const load = useCallback(async () => {
    if (!activeProject) return;
    const { data } = await api.get(`/projects/${activeProject.id}/tree`);
    setNodes(data);
  }, [activeProject]);

  useEffect(() => {
    load();
  }, [load, actionsVersion]);

  const toggle = (p: string) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(p)) n.delete(p);
    else n.add(p);
    return n;
  });

  return (
    <div className={`${full ? "w-full h-full" : "w-56 shrink-0 border-r border-slate-800"} bg-[#0c111d] flex flex-col`} data-testid="file-tree">
      <div className="h-9 flex items-center justify-between px-3 border-b border-slate-800 shrink-0">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-slate-400 truncate">{activeProject?.folder}</span>
        <div className={`flex items-center ${full ? "gap-1" : "gap-2"}`}>
          <input ref={picker} type="file" multiple className="hidden" data-testid="file-tree-upload-input" onChange={(e) => { upload(Array.from(e.target.files || [])); e.target.value = ""; }} />
          <button data-testid="file-tree-upload-btn" onClick={() => picker.current?.click()} disabled={uploading} aria-label="Enviar arquivos" title="Enviar arquivos para o projeto" className={`text-slate-500 hover:text-slate-200 ${full ? "w-10 h-10 grid place-items-center" : ""}`}>
            {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          </button>
          <button data-testid="file-tree-refresh-btn" onClick={load} className={`text-slate-500 hover:text-slate-200 ${full ? "w-10 h-10 grid place-items-center" : ""}`}><RefreshCw className="w-3.5 h-3.5" /></button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto thin-scroll py-1">
        {flatten(nodes, open).map(({ node, depth }) =>
          node.type === "dir" ? (
            <button key={node.path} data-testid={`file-tree-dir-${node.path}`} onClick={() => toggle(node.path)} style={{ paddingLeft: 8 + depth * 12 }} className={`w-full flex items-center gap-1 ${full ? "py-2.5 text-sm" : "py-[3px] text-[12.5px]"} text-left hover:bg-slate-800/50 ${node.ignored ? "text-slate-600" : "text-slate-300"}`}>
              <ChevronRight className={`w-3 h-3 transition-transform ${open.has(node.path) ? "rotate-90" : ""}`} />
              <Folder className="w-3.5 h-3.5 text-slate-500" /> {node.name}
            </button>
          ) : (
            <button key={node.path} data-testid={`file-tree-file-${node.path}`} onClick={() => setActiveFile(node.path)} style={{ paddingLeft: 24 + depth * 12 }} className={`w-full flex items-center gap-1.5 ${full ? "py-2.5 text-sm" : "py-[3px] text-[12.5px]"} text-left transition-colors ${activeFile === node.path ? "bg-cyan-500/10 text-cyan-200" : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"}`}>
              <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" /> <span className="truncate">{node.name}</span>
            </button>
          ),
        )}
      </div>
    </div>
  );
};
