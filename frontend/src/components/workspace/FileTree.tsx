import { DragEvent, useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, ChevronRight, Download, FileCode2, FileImage, FilePlus2, FileText, Folder, FolderInput, FolderPlus, Loader2, MoreVertical, Pencil, Pin, RefreshCw, Trash2, Upload } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { toast } from "@/components/ui/sonner";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { api, errMsg, startDownload } from "@/lib/api";

type Node = { name: string; path: string; type: "dir" | "file"; children?: Node[]; ignored?: boolean; size?: number };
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
const childrenOf = (nodes: Node[], dir: string): Node[] =>
  dir ? dir.split("/").reduce<Node[]>((level, name) => level.find((n) => n.type === "dir" && n.name === name)?.children ?? [], nodes) : nodes;
const sizeOf = (n = 0) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const TEXT = /\.(md|markdown|txt)$/i;
const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;
const iconOf = (name: string) => (TEXT.test(name) ? FileText : IMAGE.test(name) ? FileImage : FileCode2);
/** What Emma takes along in every answer of a story (backend/story.py): the bible and the status. */
const pinnedOf = (nodes: Node[]) => {
  const at = [childrenOf(nodes, "historia"), nodes];
  const first = (names: string[]) => at.flatMap((level) => names.map((x) => level.find((n) => n.type === "file" && n.name === x))).find(Boolean);
  return [first(["bible.md", "biblia.md", "bíblia.md"]), first(["status.md"])].filter((n): n is Node => !!n);
};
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
      <DialogContent className="bg-tone-panel border-line max-w-sm" data-testid="file-op-dialog">
        <DialogHeader><DialogTitle className="text-fg-strong">{title}</DialogTitle></DialogHeader>
        {op.kind === "delete" ? (
          <p className="text-sm text-fg-soft">
            Excluir <span className="font-mono text-danger-300">{op.node.path}</span>{op.node.type === "dir" ? " e tudo que está dentro dela" : ""}? Não dá para desfazer.
          </p>
        ) : op.kind === "move" ? (
          <select data-testid="file-op-move-select" value={value} onChange={(e) => setValue(e.target.value)} className="w-full h-10 rounded-md border border-line-strong bg-surface-sunken px-2 text-sm text-fg-strong">
            <option value="">/ (raiz do projeto)</option>
            {dirs.filter((d) => op.node.type !== "dir" || (d !== op.node.path && !d.startsWith(op.node.path + "/"))).map((d) => <option key={d} value={d}>{d}/</option>)}
          </select>
        ) : (
          <div className="space-y-1">
            {"parent" in op && op.parent && <div className="text-xs text-fg-subtle font-mono">{op.parent}/</div>}
            <Input data-testid="file-op-name" autoFocus value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && valid && run()}
              placeholder={op.kind === "new-dir" ? "nome-da-pasta" : "arquivo.ts"} className="font-mono text-sm" />
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button data-testid="file-op-confirm" onClick={run} disabled={busy || !valid} className={op.kind === "delete" ? "bg-danger-600 hover:bg-danger-500 text-white" : "bg-brand-500 hover:bg-brand-400 text-white"}>
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}{op.kind === "delete" ? "Excluir" : "Confirmar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** The folder each project was left at, so closing a file comes back to it (mobile). */
const lastDir = new Map<string, string>();

/** `full`: mobile screen (big touch rows). `fill`: desktop, fills a resizable panel. */
export const FileTree = ({ full = false, fill = false }: { full?: boolean; fill?: boolean }) => {
  const { activeProject, actionsVersion, activeFile, setActiveFile, renamePath, projectMode } = useApp();
  const [cwd, setCwd] = useState(() => (full && activeProject ? lastDir.get(activeProject.id) ?? "" : ""));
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

  // Keeps the open tabs in sync with a rename/move (to = new path) or delete (to = null).
  const afterChange = (from?: string, to?: string | null) => {
    if (from) renamePath(from, to ?? null);
    else if (to) setActiveFile(to);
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

  const iconBtn = `text-fg-subtle hover:text-fg ${full ? "w-10 h-10 grid place-items-center" : ""}`;
  const rowH = full ? "py-2.5 text-sm" : "py-[3px] text-[12.5px]";
  const menu = (n: Node) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button data-testid={`file-tree-menu-${n.path}`} onClick={(e) => e.stopPropagation()} aria-label={`Ações de ${n.name}`}
          className={`shrink-0 grid place-items-center rounded text-fg-subtle hover:text-fg hover:bg-surface-hover/50 ${full ? "w-10 h-9" : "w-5 h-5 opacity-0 group-hover:opacity-100 focus:opacity-100 data-[state=open]:opacity-100"}`}>
          <MoreVertical className="w-3.5 h-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48 bg-tone-panel border-line" onClick={(e) => e.stopPropagation()}>
        {n.type === "dir" && (
          <>
            <DropdownMenuItem data-testid="fm-new-file" onSelect={() => setOp({ kind: "new-file", parent: n.path })}><FilePlus2 className="w-4 h-4 mr-2" /> Novo arquivo</DropdownMenuItem>
            <DropdownMenuItem data-testid="fm-new-dir" onSelect={() => setOp({ kind: "new-dir", parent: n.path })}><FolderPlus className="w-4 h-4 mr-2" /> Nova pasta</DropdownMenuItem>
            <DropdownMenuItem data-testid="fm-upload" onSelect={() => pickUpload(n.path)}><Upload className="w-4 h-4 mr-2" /> Enviar arquivos aqui</DropdownMenuItem>
            <DropdownMenuSeparator className="bg-surface-raised" />
          </>
        )}
        <DropdownMenuItem data-testid="fm-rename" onSelect={() => setOp({ kind: "rename", node: n })}><Pencil className="w-4 h-4 mr-2" /> Renomear</DropdownMenuItem>
        <DropdownMenuItem data-testid="fm-move" onSelect={() => setOp({ kind: "move", node: n })}><FolderInput className="w-4 h-4 mr-2" /> Mover para…</DropdownMenuItem>
        <DropdownMenuItem data-testid="fm-download" onSelect={() => download(n)}><Download className="w-4 h-4 mr-2" /> {n.type === "dir" ? "Baixar (.zip)" : "Baixar"}</DropdownMenuItem>
        <DropdownMenuSeparator className="bg-surface-raised" />
        <DropdownMenuItem data-testid="fm-delete" onSelect={() => setOp({ kind: "delete", node: n })} className="text-danger-300 focus:text-danger-200"><Trash2 className="w-4 h-4 mr-2" /> Excluir</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  if (full) {
    const go = (dir: string) => { setCwd(dir); lastDir.set(activeProject!.id, dir); };
    // The folder may be gone (renamed, deleted, another project): back to the nearest one that exists.
    const all = allDirs(nodes);
    let here = cwd;
    while (here && !all.includes(here)) here = parentOf(here);
    const pinned = projectMode?.template === "historia" ? pinnedOf(nodes) : [];
    const isPinned = new Set(pinned.map((n) => n.path));
    const list = childrenOf(nodes, here).filter((n) => !n.ignored);
    const crumbs = here ? here.split("/") : [];
    const tile = "flex flex-col items-center justify-center gap-1.5 h-[68px] rounded-xl border border-line bg-surface-sunken/50 text-xs text-fg-soft active:bg-surface-raised disabled:opacity-50";
    const card = (n: Node, pin = false) => {
      const Icon = n.type === "dir" ? Folder : pin ? BookOpen : iconOf(n.name);
      return (
        <div key={n.path} className={`flex items-center rounded-xl border pr-1 ${pin ? "border-brand-500/30 bg-brand-500/[0.07]" : "border-line bg-surface-sunken/50"}`}>
          <button data-testid={`file-tree-${n.type}-${n.path}`} onClick={() => (n.type === "dir" ? go(n.path) : setActiveFile(n.path))} className="flex-1 min-w-0 flex items-center gap-3 pl-4 pr-2 h-14 text-left">
            <Icon className={`w-5 h-5 shrink-0 ${n.type === "dir" || pin || TEXT.test(n.name) ? "text-brand-300" : "text-fg-subtle"}`} />
            <span className="flex-1 min-w-0 truncate text-[15px] text-fg">{n.name}</span>
            {n.type === "file" && isPinned.has(n.path) && <Pin className="w-3.5 h-3.5 shrink-0 text-brand-300" aria-label="Fixado" />}
            <span className="shrink-0 text-xs text-fg-subtle tabular-nums">{n.type === "dir" ? (n.children ?? []).length || "vazia" : sizeOf(n.size)}</span>
          </button>
          {menu(n)}
        </div>
      );
    };
    return (
      <div className="w-full h-full overflow-y-auto thin-scroll bg-tone-rail px-3 py-3 space-y-3" data-testid="file-tree">
        <input ref={picker} type="file" multiple className="hidden" data-testid="file-tree-upload-input" onChange={(e) => { upload(Array.from(e.target.files || []), uploadDir.current); e.target.value = ""; uploadDir.current = ""; }} />
        <div className="grid grid-cols-4 gap-2">
          <button data-testid="file-tree-new-dir-btn" onClick={() => setOp({ kind: "new-dir", parent: here })} className={tile}><FolderPlus className="w-5 h-5 text-brand-300" /> Pasta</button>
          <button data-testid="file-tree-new-file-btn" onClick={() => setOp({ kind: "new-file", parent: here })} className={tile}><FilePlus2 className="w-5 h-5 text-brand-300" /> Arquivo</button>
          <button data-testid="file-tree-upload-btn" onClick={() => pickUpload(here)} disabled={uploading} className={tile}>
            {uploading ? <Loader2 className="w-5 h-5 animate-spin text-brand-300" /> : <Upload className="w-5 h-5 text-brand-300" />} Importar
          </button>
          <button data-testid="file-tree-zip-btn" onClick={() => download({ name: here.split("/").pop() || activeProject!.name, path: here, type: "dir" })} className={tile}><Download className="w-5 h-5 text-brand-300" /> Zip</button>
        </div>
        {!here && pinned.length > 0 && (
          <div className="space-y-2" data-testid="file-tree-pinned">
            {pinned.map((n) => card(n, true))}
            <p className="px-1 text-xs text-fg-subtle">A Emma consulta estes em toda resposta.</p>
          </div>
        )}
        <div className="flex items-center gap-1 min-w-0 overflow-x-auto thin-scroll text-sm" data-testid="file-tree-crumbs">
          <button onClick={() => go("")} className={`h-10 px-2 rounded-lg whitespace-nowrap ${here ? "text-fg-muted" : "font-semibold text-fg"}`}>{activeProject?.name}</button>
          {crumbs.map((name, i) => (
            <span key={i} className="flex items-center gap-1 shrink-0">
              <span className="text-fg-faint">/</span>
              <button onClick={() => go(crumbs.slice(0, i + 1).join("/"))} className={`h-10 px-2 rounded-lg whitespace-nowrap ${i === crumbs.length - 1 ? "font-semibold text-fg" : "text-fg-muted"}`}>{name}</button>
            </span>
          ))}
          <button data-testid="file-tree-refresh-btn" onClick={load} aria-label="Atualizar" className="ml-auto shrink-0 w-10 h-10 grid place-items-center text-fg-subtle"><RefreshCw className="w-4 h-4" /></button>
        </div>
        <div className="space-y-2">
          {list.filter((n) => here || !isPinned.has(n.path)).map((n) => card(n))}
          {!list.length && <p className="px-1 py-6 text-center text-sm text-fg-subtle">{here ? "Pasta vazia." : "Nenhum arquivo ainda. Peça para a Emma criar o primeiro."}</p>}
        </div>
        {op && activeProject && (
          <OpDialog op={op} dirs={allDirs(nodes)} onClose={() => setOp(null)} onDone={(from, to) => { setOp(null); afterChange(from, to); }} />
        )}
      </div>
    );
  }

  return (
    <div className={`${full || fill ? "w-full h-full" : "w-56 shrink-0 border-r border-line"} bg-tone-rail flex flex-col`} data-testid="file-tree">
      <div className="h-9 flex items-center justify-between px-3 border-b border-line shrink-0">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-fg-muted truncate">{activeProject?.folder}</span>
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
      <div className={`flex-1 overflow-y-auto thin-scroll py-1 ${dropTarget === "" ? "bg-brand-500/5 outline outline-1 outline-brand-500/40 -outline-offset-1" : ""}`} {...dropProps("")}>
        {flatten(nodes, open).map(({ node, depth }) => {
          const drag = {
            draggable: !full,
            onDragStart: (e: DragEvent) => { e.dataTransfer.setData(DRAG_TYPE, node.path); e.dataTransfer.effectAllowed = "move"; },
          };
          return node.type === "dir" ? (
            <div key={node.path} {...drag} {...dropProps(node.path)} className={`group flex items-center pr-1 ${dropTarget === node.path ? "bg-brand-500/15" : "hover:bg-surface-raised/50"}`}>
              <button data-testid={`file-tree-dir-${node.path}`} onClick={() => toggle(node.path)} style={{ paddingLeft: 8 + depth * 12 }} className={`flex-1 min-w-0 flex items-center gap-1 ${rowH} text-left ${node.ignored ? "text-fg-faint" : "text-fg-soft"}`}>
                <ChevronRight className={`w-3 h-3 shrink-0 transition-transform ${open.has(node.path) ? "rotate-90" : ""}`} />
                <Folder className="w-3.5 h-3.5 shrink-0 text-fg-subtle" /> <span className="truncate">{node.name}</span>
              </button>
              {menu(node)}
            </div>
          ) : (
            <div key={node.path} {...drag} className={`group flex items-center pr-1 transition-colors ${activeFile === node.path ? "bg-brand2-500/10" : "hover:bg-surface-raised/50"}`}>
              <button data-testid={`file-tree-file-${node.path}`} onClick={() => setActiveFile(node.path)} style={{ paddingLeft: 24 + depth * 12 }} className={`flex-1 min-w-0 flex items-center gap-1.5 ${rowH} text-left ${activeFile === node.path ? "text-brand2-200" : "text-fg-muted hover:text-fg"}`}>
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
