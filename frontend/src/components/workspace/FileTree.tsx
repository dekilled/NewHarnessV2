import { DragEvent, useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Download, FileCode2, FilePlus2, Folder, FolderInput, FolderPlus, Loader2, MoreVertical, Pencil, RefreshCw, Trash2, Upload } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { toast } from "@/components/ui/sonner";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { api, errMsg, startDownload } from "@/lib/api";

type Node = { name: string; path: string; type: "dir" | "file"; children?: Node[]; ignored?: boolean };
type Row = { node: Node; depth: number };
type Op =
  | { kind: "new-file" | "new-dir"; parent: string }
  | { kind: "rename" | "move" | "delete"; node: Node };

const flatten = (nodes: Node[], open: Set<string>, depth = 0, out: Row[] = []): Row[] => {
  for (const n of nodes) {
    out.push({ node: n, depth });
    if (n.type === "dir" && open.has(n.path) && n.children) flatten(n.children, open, depth + 1, out);
  }
  return out;
};
const allDirs = (nodes: Node[], out: string[] = []): string[] => {
  for (const n of nodes) if (n.type === "dir" && !n.ignored) { out.push(n.path); allDirs(n.children || [], out); }
  return out;
};
const parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const DRAG_TYPE = "application/x-harness-path";

/** Create / rename / move / delete dialogs of the file tree. */
const OpDialog = ({ op, dirs, onClose, onDone }: { op: Op; dirs: string[]; onClose: () => void; onDone: (from?: string, to?: string | null) => void }) => {
  const { activeProject } = useApp();
  const initial = op.kind === "rename" ? op.node.name : op.kind === "move" ? parentOf(op.node.path) : "";
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const pid = activeProject!.id;
  const title = { "new-file": "Novo arquivo", "new-dir": "Nova pasta", rename: "Renomear", move: "Mover para…", delete: "Excluir" }[op.kind];

  const run = async () => {
    setBusy(true);
    try {
      if (op.kind === "new-file" || op.kind === "new-dir") {
        const path = join(op.parent, value.trim());
        await api.post(`/projects/${pid}/fs/${op.kind === "new-file" ? "file" : "dir"}`, { path });
        onDone(undefined, op.kind === "new-file" ? path : undefined);
      } else if (op.kind === "rename" || op.kind === "move") {
        const dst = op.kind === "rename" ? join(parentOf(op.node.path), value.trim()) : join(value, op.node.name);
        if (dst === op.node.path) return onClose();
        await api.post(`/projects/${pid}/fs/move`, { src: op.node.path, dst });
        onDone(op.node.path, dst);
      } else if (op.kind === "delete") {
        await api.delete(`/projects/${pid}/fs`, { params: { path: op.node.path } });
        onDone(op.node.path, null);
      }
    } catch (e) {
      toast.error(errMsg(e));
      setBusy(false);
    }
  };
  const valid = op.kind === "delete" || op.kind === "move" || (!!value.trim() && !/[\\/]|^\.\.?$/.test(value.trim()));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-tone-panel border-slate-800 max-w-sm" data-testid="file-op-dialog">
        <DialogHeader><DialogTitle className="text-slate-100">{title}</DialogTitle></DialogHeader>
        {op.kind === "delete" ? (
          <p className="text-sm text-slate-300">
            Excluir <span className="font-mono text-rose-300">{op.node.path}</span>{op.node.type === "dir" ? " e tudo que está dentro dela" : ""}? Não dá para desfazer.
          </p>
        ) : op.kind === "move" ? (
          <select data-testid="file-op-move-select" value={value} onChange={(e) => setValue(e.target.value)} className="w-full h-10 rounded-md border border-slate-700 bg-slate-950 px-2 text-sm text-slate-100">
            <option value="">/ (raiz do projeto)</option>
            {dirs.filter((d) => op.node.type !== "dir" || (d !== op.node.path && !d.startsWith(op.node.path + "/"))).map((d) => <option key={d} value={d}>{d}/</option>)}
          </select>
        ) : (
          <div className="space-y-1">
            {"parent" in op && op.parent && <div className="text-xs text-slate-500 font-mono">{op.parent}/</div>}
            <Input data-testid="file-op-name" autoFocus value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && valid && run()}
              placeholder={op.kind === "new-dir" ? "nome-da-pasta" : "arquivo.ts"} className="font-mono text-sm" />
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button data-testid="file-op-confirm" onClick={run} disabled={busy || !valid} className={op.kind === "delete" ? "bg-rose-600 hover:bg-rose-500 text-white" : "bg-indigo-600 hover:bg-indigo-500 text-white"}>
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}{op.kind === "delete" ? "Excluir" : "Confirmar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const FileTree = ({ full = false }: { full?: boolean }) => {
  const { activeProject, actionsVersion, activeFile, setActiveFile } = useApp();
  const [nodes, setNodes] = useState<Node[]>([]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const picker = useRef<HTMLInputElement>(null);
  const uploadDir = useRef("");
  const [uploading, setUploading] = useState(false);
  const [op, setOp] = useState<Op | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeProject) return;
    const { data } = await api.get(`/projects/${activeProject.id}/tree`);
    setNodes(data);
  }, [activeProject]);

  useEffect(() => {
    load();
  }, [load, actionsVersion]);

  const upload = async (files: File[], dir: string) => {
    if (!activeProject || !files.length) return;
    setUploading(true);
    try {
      for (const f of files) {
        const form = new FormData();
        form.append("file", f);
        form.append("dir", dir);
        const { data } = await api.post(`/projects/${activeProject.id}/upload`, form);
        toast.success(`Enviado: ${data.path}`);
      }
      if (dir) setOpen((s) => new Set(s).add(dir));
      await load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setUploading(false);
    }
  };
  const pickUpload = (dir: string) => {
    uploadDir.current = dir;
    picker.current?.click();
  };

  const move = async (src: string, dir: string) => {
    if (!activeProject) return;
    const dst = join(dir, src.split("/").pop()!);
    if (dst === src || parentOf(src) === dir) return;
    try {
      await api.post(`/projects/${activeProject.id}/fs/move`, { src, dst });
      afterChange(src, dst);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  // Keeps the open file in sync with a rename/move (to = new path) or delete (to = null).
  const afterChange = (from?: string, to?: string | null) => {
    if (from && activeFile && (activeFile === from || activeFile.startsWith(from + "/"))) {
      setActiveFile(to ? to + activeFile.slice(from.length) : null);
    } else if (!from && to) {
      setActiveFile(to);
    }
    if (to) setOpen((s) => new Set(s).add(parentOf(to)));
    load();
  };

  const download = async (n: Node) => {
    try {
      const { data } = await api.get(`/projects/${activeProject!.id}/download-token`, { params: { path: n.path } });
      startDownload(data.url, n.type === "dir" ? `${n.name}.zip` : n.name);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const toggle = (p: string) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(p)) n.delete(p);
    else n.add(p);
    return n;
  });

  // Desktop drag & drop: tree items onto folders (move) and files from the computer (upload).
  const dropProps = (dir: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE) && !e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      e.stopPropagation();
      setDropTarget(dir);
    },
    onDragLeave: () => setDropTarget((t) => (t === dir ? null : t)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDropTarget(null);
      const src = e.dataTransfer.getData(DRAG_TYPE);
      if (src) move(src, dir);
      else if (e.dataTransfer.files.length) upload(Array.from(e.dataTransfer.files), dir);
    },
  });

  const iconBtn = `text-slate-500 hover:text-slate-200 ${full ? "w-10 h-10 grid place-items-center" : ""}`;
  const rowH = full ? "py-2.5 text-sm" : "py-[3px] text-[12.5px]";
  const menu = (n: Node) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button data-testid={`file-tree-menu-${n.path}`} onClick={(e) => e.stopPropagation()} aria-label={`Ações de ${n.name}`}
          className={`shrink-0 grid place-items-center rounded text-slate-500 hover:text-slate-200 hover:bg-slate-700/50 ${full ? "w-10 h-9" : "w-5 h-5 opacity-0 group-hover:opacity-100 focus:opacity-100 data-[state=open]:opacity-100"}`}>
          <MoreVertical className="w-3.5 h-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48 bg-tone-panel border-slate-800" onClick={(e) => e.stopPropagation()}>
        {n.type === "dir" && (
          <>
            <DropdownMenuItem data-testid="fm-new-file" onSelect={() => setOp({ kind: "new-file", parent: n.path })}><FilePlus2 className="w-4 h-4 mr-2" /> Novo arquivo</DropdownMenuItem>
            <DropdownMenuItem data-testid="fm-new-dir" onSelect={() => setOp({ kind: "new-dir", parent: n.path })}><FolderPlus className="w-4 h-4 mr-2" /> Nova pasta</DropdownMenuItem>
            <DropdownMenuItem data-testid="fm-upload" onSelect={() => pickUpload(n.path)}><Upload className="w-4 h-4 mr-2" /> Enviar arquivos aqui</DropdownMenuItem>
            <DropdownMenuSeparator className="bg-slate-800" />
          </>
        )}
        <DropdownMenuItem data-testid="fm-rename" onSelect={() => setOp({ kind: "rename", node: n })}><Pencil className="w-4 h-4 mr-2" /> Renomear</DropdownMenuItem>
        <DropdownMenuItem data-testid="fm-move" onSelect={() => setOp({ kind: "move", node: n })}><FolderInput className="w-4 h-4 mr-2" /> Mover para…</DropdownMenuItem>
        <DropdownMenuItem data-testid="fm-download" onSelect={() => download(n)}><Download className="w-4 h-4 mr-2" /> {n.type === "dir" ? "Baixar (.zip)" : "Baixar"}</DropdownMenuItem>
        <DropdownMenuSeparator className="bg-slate-800" />
        <DropdownMenuItem data-testid="fm-delete" onSelect={() => setOp({ kind: "delete", node: n })} className="text-rose-300 focus:text-rose-200"><Trash2 className="w-4 h-4 mr-2" /> Excluir</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className={`${full ? "w-full h-full" : "w-56 shrink-0 border-r border-slate-800"} bg-tone-rail flex flex-col`} data-testid="file-tree">
      <div className="h-9 flex items-center justify-between px-3 border-b border-slate-800 shrink-0">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-slate-400 truncate">{activeProject?.folder}</span>
        <div className={`flex items-center ${full ? "gap-1" : "gap-2"}`}>
          <input ref={picker} type="file" multiple className="hidden" data-testid="file-tree-upload-input" onChange={(e) => { upload(Array.from(e.target.files || []), uploadDir.current); e.target.value = ""; uploadDir.current = ""; }} />
          <button data-testid="file-tree-new-file-btn" onClick={() => setOp({ kind: "new-file", parent: "" })} aria-label="Novo arquivo" title="Novo arquivo" className={iconBtn}><FilePlus2 className="w-3.5 h-3.5" /></button>
          <button data-testid="file-tree-new-dir-btn" onClick={() => setOp({ kind: "new-dir", parent: "" })} aria-label="Nova pasta" title="Nova pasta" className={iconBtn}><FolderPlus className="w-3.5 h-3.5" /></button>
          <button data-testid="file-tree-upload-btn" onClick={() => pickUpload("")} disabled={uploading} aria-label="Enviar arquivos" title="Enviar arquivos para o projeto" className={iconBtn}>
            {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          </button>
          <button data-testid="file-tree-refresh-btn" onClick={load} aria-label="Atualizar" className={iconBtn}><RefreshCw className="w-3.5 h-3.5" /></button>
        </div>
      </div>
      <div className={`flex-1 overflow-y-auto thin-scroll py-1 ${dropTarget === "" ? "bg-indigo-500/5 outline outline-1 outline-indigo-500/40 -outline-offset-1" : ""}`} {...dropProps("")}>
        {flatten(nodes, open).map(({ node, depth }) => {
          const drag = {
            draggable: !full,
            onDragStart: (e: DragEvent) => { e.dataTransfer.setData(DRAG_TYPE, node.path); e.dataTransfer.effectAllowed = "move"; },
          };
          return node.type === "dir" ? (
            <div key={node.path} {...drag} {...dropProps(node.path)} className={`group flex items-center pr-1 ${dropTarget === node.path ? "bg-indigo-500/15" : "hover:bg-slate-800/50"}`}>
              <button data-testid={`file-tree-dir-${node.path}`} onClick={() => toggle(node.path)} style={{ paddingLeft: 8 + depth * 12 }} className={`flex-1 min-w-0 flex items-center gap-1 ${rowH} text-left ${node.ignored ? "text-slate-600" : "text-slate-300"}`}>
                <ChevronRight className={`w-3 h-3 shrink-0 transition-transform ${open.has(node.path) ? "rotate-90" : ""}`} />
                <Folder className="w-3.5 h-3.5 shrink-0 text-slate-500" /> <span className="truncate">{node.name}</span>
              </button>
              {menu(node)}
            </div>
          ) : (
            <div key={node.path} {...drag} className={`group flex items-center pr-1 transition-colors ${activeFile === node.path ? "bg-cyan-500/10" : "hover:bg-slate-800/50"}`}>
              <button data-testid={`file-tree-file-${node.path}`} onClick={() => setActiveFile(node.path)} style={{ paddingLeft: 24 + depth * 12 }} className={`flex-1 min-w-0 flex items-center gap-1.5 ${rowH} text-left ${activeFile === node.path ? "text-cyan-200" : "text-slate-400 hover:text-slate-200"}`}>
                <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" /> <span className="truncate">{node.name}</span>
              </button>
              {menu(node)}
            </div>
          );
        })}
      </div>
      {op && activeProject && (
        <OpDialog op={op} dirs={allDirs(nodes)} onClose={() => setOp(null)} onDone={(from, to) => { setOp(null); afterChange(from, to); }} />
      )}
    </div>
  );
};
