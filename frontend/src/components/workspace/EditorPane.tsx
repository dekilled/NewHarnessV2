import { DragEvent, useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Editor from "@monaco-editor/react";
import "@/lib/monaco";
import { AlertTriangle, BookOpen, Check, Loader2, Pencil, RotateCcw, Save, X } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { useApp } from "@/context/AppContext";
import { api, errMsg, langOf } from "@/lib/api";
import { setEditing } from "@/lib/editing";
import { DiffDialog } from "@/components/common/DiffDialog";
import { Reading, isProse } from "@/components/common/Reading";
import { IMAGE_FILE, ImageFileView } from "./ImageFileView";

type FileData = { path: string; content: string; hash: string; binary: boolean; too_large: boolean; size: number };
/** One open tab: the file as on disk, the user's draft, and a newer disk version if it changed under a dirty draft. */
type Entry = { file: FileData; draft: string; stale?: FileData };

const TAB_DRAG = "application/x-lumna-tab";
const baseName = (p: string) => p.split("/").pop() || p;
const dirName = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const isDirty = (e?: Entry) => !!e && e.draft !== e.file.content;

export const EditorPane = () => {
  const { activeProject, activeFile, setActiveFile, openFiles, closeFile, closeOtherFiles, moveOpenFile, actionsVersion } = useApp();
  const pid = activeProject?.id;
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const [review, setReview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [raw, setRaw] = useState<Record<string, boolean>>({});  // Markdown opens to be read; true: its text, to edit
  const [dragOver, setDragOver] = useState<string | null>(null);

  const fetchFile = useCallback(async (path: string) => {
    if (!pid) return;
    try {
      const { data } = await api.get<FileData>(`/projects/${pid}/file`, { params: { path } });
      setEntries((all) => {
        const cur = all[path];
        // A dirty draft is never overwritten; the newer disk version is offered instead.
        if (isDirty(cur)) return data.hash === cur.file.hash ? all : { ...all, [path]: { ...cur, stale: data } };
        return { ...all, [path]: { file: data, draft: data.content } };
      });
    } catch (e) {
      toast.error(errMsg(e));
      closeFile(path);
    }
  }, [pid, closeFile]);

  useEffect(() => setEntries({}), [pid]);
  useEffect(() => setEditing(pid ?? null, Object.keys(entries).filter((p) => isDirty(entries[p]))), [pid, entries]);
  useEffect(() => () => setEditing(null, []), []);

  useEffect(() => {
    if (activeFile && !entriesRef.current[activeFile]) fetchFile(activeFile);
  }, [activeFile, fetchFile]);

  // Something changed on disk (AI edit, save, terminal): reload the visible tab, forget clean hidden ones.
  const seenVersion = useRef(actionsVersion);
  useEffect(() => {
    if (actionsVersion === seenVersion.current) return;
    seenVersion.current = actionsVersion;
    setEntries((all) => Object.fromEntries(Object.entries(all).filter(([p, e]) => p === activeFile || isDirty(e))));
    if (activeFile) fetchFile(activeFile);
  }, [actionsVersion, activeFile, fetchFile]);

  // Closed tabs drop their drafts.
  useEffect(() => {
    setEntries((all) => {
      const keep = Object.entries(all).filter(([p]) => openFiles.includes(p));
      return keep.length === Object.keys(all).length ? all : Object.fromEntries(keep);
    });
  }, [openFiles]);

  useEffect(() => {
    if (activeFile) document.querySelector(`[data-tab-active="true"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeFile]);

  const setDraft = (path: string, draft: string) => setEntries((all) => (all[path] ? { ...all, [path]: { ...all[path], draft } } : all));
  const reloadFromDisk = (path: string) =>
    setEntries((all) => {
      const s = all[path]?.stale;
      return s ? { ...all, [path]: { file: s, draft: s.content } } : all;
    });

  const close = (path: string) => {
    if (isDirty(entriesRef.current[path]) && !window.confirm(`Descartar as alterações em ${baseName(path)}?`)) return;
    closeFile(path);
  };
  const closeOthers = (path: string) => {
    const dirty = openFiles.filter((p) => p !== path && isDirty(entriesRef.current[p]));
    if (dirty.length && !window.confirm(`Descartar as alterações em ${dirty.map(baseName).join(", ")}?`)) return;
    closeOtherFiles(path);
  };

  const entry = activeFile ? entries[activeFile] : undefined;
  const file = entry?.file;
  const dirty = isDirty(entry);

  const apply = async () => {
    if (!entry || !pid || !isDirty(entry)) return;
    const { file: f, draft } = entry;
    setSaving(true);
    try {
      const { data } = await api.put(`/projects/${pid}/file`, { path: f.path, content: draft, base_hash: f.hash });
      setEntries((all) => ({ ...all, [f.path]: { file: { ...f, content: draft, hash: data.hash }, draft: all[f.path]?.draft ?? draft } }));
      toast.success("Alteração aplicada e auditada");
      setReview(false);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  // Ctrl+S saves the open file (inside Monaco, and anywhere in the editor pane).
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const onSaveKey = (e: ReactKeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      applyRef.current();
    }
  };

  const onTabDrop = (e: DragEvent, index: number) => {
    e.preventDefault();
    setDragOver(null);
    const src = e.dataTransfer.getData(TAB_DRAG);
    if (src) moveOpenFile(src, index);
  };

  const tabBar = openFiles.length > 0 && (
    <div className="h-8 flex items-stretch border-b border-line bg-surface-sunken/40 overflow-x-auto overflow-y-hidden no-scrollbar shrink-0" data-testid="editor-tabs" role="tablist"
      onWheel={(e) => { if (!e.deltaX && e.deltaY) e.currentTarget.scrollLeft += e.deltaY; }}>
      {openFiles.map((p, i) => {
        const active = p === activeFile;
        const tabDirty = isDirty(entries[p]);
        const twin = openFiles.some((o) => o !== p && baseName(o) === baseName(p));
        return (
          <ContextMenu key={p}>
            <ContextMenuTrigger asChild>
              <div
                role="tab"
                aria-selected={active}
                data-testid={`editor-tab-${p}`}
                data-tab-active={active}
                title={p}
                draggable
                onDragStart={(e) => { e.dataTransfer.setData(TAB_DRAG, p); e.dataTransfer.effectAllowed = "move"; }}
                onDragOver={(e) => { if (e.dataTransfer.types.includes(TAB_DRAG)) { e.preventDefault(); setDragOver(p); } }}
                onDragLeave={() => setDragOver((d) => (d === p ? null : d))}
                onDrop={(e) => onTabDrop(e, i)}
                onClick={() => setActiveFile(p)}
                onMouseDown={(e) => e.button === 1 && e.preventDefault()}
                onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); close(p); } }}
                className={`group relative flex items-center gap-1.5 pl-3 pr-1 text-xs border-r border-line cursor-pointer whitespace-nowrap select-none ${
                  active ? "bg-tone-panel text-fg-strong" : "text-fg-muted hover:text-fg hover:bg-surface-raised/40"
                } ${dragOver === p ? "bg-brand-500/15" : ""}`}
              >
                {active && <span className="absolute inset-x-0 top-0 h-0.5 bg-brand2-500" />}
                <span className="font-mono">{baseName(p)}</span>
                {twin && dirName(p) && <span className="text-[10.5px] text-fg-subtle max-w-[120px] truncate">{dirName(p)}</span>}
                <button
                  data-testid={`editor-tab-close-${p}`}
                  aria-label={`Fechar ${baseName(p)}`}
                  onClick={(e) => { e.stopPropagation(); close(p); }}
                  className="w-5 h-5 grid place-items-center rounded hover:bg-surface-hover/70"
                >
                  {tabDirty && <span className="text-warn-300 text-[10px] leading-none group-hover:hidden" data-testid={`editor-tab-dirty-${p}`}>●</span>}
                  <X className={`w-3 h-3 ${tabDirty ? "hidden group-hover:block" : active ? "" : "opacity-0 group-hover:opacity-100"}`} />
                </button>
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-44 bg-tone-panel border-line">
              <ContextMenuItem data-testid="editor-tab-menu-close" onSelect={() => close(p)}>Fechar</ContextMenuItem>
              <ContextMenuItem data-testid="editor-tab-menu-close-others" disabled={openFiles.length < 2} onSelect={() => closeOthers(p)}>Fechar as outras</ContextMenuItem>
              <ContextMenuSeparator className="bg-surface-raised" />
              <ContextMenuItem onSelect={() => navigator.clipboard?.writeText(p).then(() => toast.success("Caminho copiado"), () => {})}>Copiar caminho</ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        );
      })}
    </div>
  );

  const body = (() => {
    if (!activeFile) return <div className="h-full grid place-items-center text-xs text-fg-subtle" data-testid="editor-empty">Selecione um arquivo na árvore.</div>;
    if (!entry || !file) return <div className="h-full grid place-items-center"><Loader2 className="w-4 h-4 animate-spin text-fg-subtle" /></div>;
    if (file.binary && IMAGE_FILE.test(file.path) && pid) return <div className="h-full flex flex-col"><ImageFileView projectId={pid} path={file.path} /></div>;
    if (file.binary || file.too_large) return <div className="p-4 text-xs text-fg-muted" data-testid="editor-unsupported">{file.binary ? "Arquivo binário" : "Arquivo grande demais"} ({file.size} bytes) — não editável aqui.</div>;
    const reading = isProse(file.path) && !raw[file.path] && !dirty;
    return (
      <div className="h-full flex flex-col" data-testid="editor-pane">
        <div className="h-9 flex items-center gap-2 px-3 border-b border-line shrink-0 text-xs [container-type:inline-size]">
          <span className="font-mono text-fg-soft truncate min-w-0" data-testid="editor-file-path" title={file.path}>{file.path}</span>
          {dirty ? <span className="text-warn-300 shrink-0 whitespace-nowrap" data-testid="editor-dirty-indicator">●<span className="hidden [@container(min-width:460px)]:inline"> modificado</span></span> : <span className="text-fg-faint inline-flex items-center gap-1 shrink-0"><Check className="w-3 h-3" /><span className="hidden [@container(min-width:460px)]:inline">salvo</span></span>}
          {entry.stale && (
            <button data-testid="editor-stale-reload" onClick={() => reloadFromDisk(file.path)} title="O arquivo mudou no disco enquanto você editava. Recarregar descarta seu rascunho."
              className="inline-flex items-center gap-1 shrink-0 px-1.5 py-0.5 rounded border border-warn-500/40 text-warn-300 hover:bg-warn-500/10">
              <AlertTriangle className="w-3 h-3" /><span className="hidden [@container(min-width:560px)]:inline">Mudou no disco ·</span> recarregar
            </button>
          )}
          <div className="ml-auto flex gap-1.5 shrink-0">
            {isProse(file.path) && !dirty && (
              <button data-testid="editor-read-toggle" onClick={() => setRaw((r) => ({ ...r, [file.path]: reading }))} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-line-strong text-fg-soft hover:bg-surface-raised">
                {reading ? <><Pencil className="w-3 h-3" /> Editar</> : <><BookOpen className="w-3 h-3" /> Ler</>}
              </button>
            )}
            <button data-testid="editor-revert-btn" title="Reverter" disabled={!dirty} onClick={() => setDraft(file.path, file.content)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-line-strong text-fg-soft disabled:opacity-40 hover:bg-surface-raised">
              <RotateCcw className="w-3 h-3" /><span className="hidden [@container(min-width:520px)]:inline">Reverter</span>
            </button>
            <button data-testid="editor-review-save-btn" disabled={!dirty} onClick={() => setReview(true)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-brand2-600 hover:bg-brand2-500 text-white disabled:opacity-40">
              <Save className="w-3 h-3" /><span className="hidden [@container(min-width:380px)]:inline whitespace-nowrap">Revisar diff e salvar</span><span className="[@container(min-width:380px)]:hidden">Salvar</span>
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-0" onKeyDownCapture={onSaveKey}>
          {reading ? <Reading content={file.content} path={file.path} /> : <Editor
            theme="vs-dark"
            path={file.path}
            language={langOf(file.path)}
            value={entry.draft}
            onChange={(v) => setDraft(file.path, v ?? "")}
            options={{ minimap: { enabled: false }, fontSize: 12.5, fontFamily: "JetBrains Mono", scrollBeyondLastLine: false, wordWrap: "on" }}
          />}
        </div>
        <DiffDialog
          open={review}
          onOpenChange={setReview}
          path={file.path}
          original={file.content}
          modified={entry.draft}
          title="Aprovar edição manual"
          footer={
            <div className="flex justify-end gap-2">
              <button onClick={() => setReview(false)} className="px-3 py-1.5 rounded-md text-sm bg-surface-raised text-fg border border-line-strong">Cancelar</button>
              <button data-testid="editor-apply-btn" onClick={apply} disabled={saving} className="px-3 py-1.5 rounded-md text-sm bg-ok-600 hover:bg-ok-500 text-white font-semibold">
                {saving ? "Aplicando…" : "Aprovar e aplicar"}
              </button>
            </div>
          }
        />
      </div>
    );
  })();

  return (
    <div className="h-full flex flex-col">
      {tabBar}
      <div className="flex-1 min-h-0">{body}</div>
    </div>
  );
};
