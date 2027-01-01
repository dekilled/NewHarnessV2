import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { ArrowLeft, Loader2, Pencil, WrapText, X } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { FileTree } from "@/components/workspace/FileTree";
import { PreviewPane } from "@/components/workspace/PreviewPane";
import { DiffDialog } from "@/components/common/DiffDialog";
import { Reading, isProse } from "@/components/common/Reading";
import { IMAGE_FILE, ImageFileView } from "@/components/workspace/ImageFileView";

// Loaded only when a file is opened on mobile (keeps CodeMirror out of the main bundle).
const CodeEditor = lazy(() => import("./CodeEditor"));

type FileData = { path: string; content: string; hash: string; binary: boolean; too_large: boolean; size: number };

const MobileFileView = () => {
  const { activeProject, activeFile, setActiveFile, actionsVersion } = useApp();
  const [file, setFile] = useState<FileData | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [review, setReview] = useState(false);
  const [wrap, setWrap] = useState(() => { try { return localStorage.getItem("harness_wrap") !== "0"; } catch { return true; } });
  const toggleWrap = () => setWrap((w) => { try { localStorage.setItem("harness_wrap", w ? "0" : "1"); } catch {} return !w; });

  const load = useCallback(async () => {
    if (!activeProject || !activeFile) return;
    try {
      const { data } = await api.get(`/projects/${activeProject.id}/file`, { params: { path: activeFile } });
      setFile(data);
      setDraft(data.content);
    } catch (e) {
      toast.error(errMsg(e));
    }
  }, [activeProject, activeFile]);
  useEffect(() => {
    load();
  }, [load, actionsVersion]);

  const apply = async () => {
    if (!file || !activeProject) return;
    try {
      const { data } = await api.put(`/projects/${activeProject.id}/file`, { path: file.path, content: draft, base_hash: file.hash });
      setFile({ ...file, content: draft, hash: data.hash });
      setReview(false);
      setEditing(false);
      toast.success("Alteração aplicada e auditada");
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const reading = !!file && !editing && isProse(file.path);
  const dirty = !!file && draft !== file.content;
  return (
    <div className="h-full flex flex-col" data-testid="mobile-file-view">
      <div className="flex items-center gap-2 px-2 h-12 border-b border-line shrink-0">
        <button data-testid="mobile-file-back-btn" onClick={() => setActiveFile(null)} className="w-11 h-11 grid place-items-center text-fg-soft"><ArrowLeft className="w-4 h-4" /></button>
        <span className="font-mono text-xs text-fg-soft truncate flex-1">{activeFile}</span>
        {!reading && <button data-testid="mobile-file-wrap-btn" onClick={toggleWrap} aria-pressed={wrap} aria-label="Quebra de linha" title="Quebra de linha"
          className={`w-9 h-9 grid place-items-center rounded-lg ${wrap ? "text-brand2-300 bg-brand2-500/10" : "text-fg-subtle"}`}><WrapText className="w-4 h-4" /></button>}
        {editing && (
          <button data-testid="mobile-file-cancel-btn" onClick={() => { setDraft(file!.content); setEditing(false); }} aria-label="Descartar edição"
            className="w-9 h-9 grid place-items-center rounded-lg text-fg-muted"><X className="w-4 h-4" /></button>
        )}
        {!editing ? (
          <button data-testid="mobile-file-edit-btn" disabled={!file || file.binary || file.too_large} onClick={() => setEditing(true)} className="inline-flex items-center gap-1 px-3 h-9 rounded-lg border border-line-strong text-xs text-fg disabled:opacity-40"><Pencil className="w-3.5 h-3.5" /> Editar</button>
        ) : (
          <button data-testid="mobile-file-review-btn" disabled={!dirty} onClick={() => setReview(true)} className="px-3 h-9 rounded-lg bg-brand2-600 text-white text-xs disabled:opacity-40">Revisar e salvar</button>
        )}
      </div>
      {!file ? (
        <div className="grid place-items-center flex-1"><Loader2 className="w-4 h-4 animate-spin text-fg-subtle" /></div>
      ) : file.binary && IMAGE_FILE.test(file.path) && activeProject ? (
        <ImageFileView projectId={activeProject.id} path={file.path} />
      ) : file.binary || file.too_large ? (
        <div className="p-4 text-xs text-fg-muted">Arquivo {file.binary ? "binário" : "grande demais"} — não exibido.</div>
      ) : reading ? (
        <div className="flex-1 min-h-0"><Reading content={file.content} path={file.path} /></div>
      ) : (
        <Suspense fallback={<div className="grid place-items-center flex-1"><Loader2 className="w-4 h-4 animate-spin text-fg-subtle" /></div>}>
          <CodeEditor path={file.path} value={editing ? draft : file.content} onChange={editing ? setDraft : undefined} readOnly={!editing} wrap={wrap} />
        </Suspense>
      )}
      {file && (
        <DiffDialog open={review} onOpenChange={setReview} path={file.path} original={file.content} modified={draft} title="Aprovar edição"
          footer={<button data-testid="mobile-file-apply-btn" onClick={apply} className="w-full h-11 rounded-lg bg-ok-600 text-white font-semibold text-sm">Aprovar e aplicar</button>} />
      )}
    </div>
  );
};

export const MobileWorkspace = () => {
  const { activeFile } = useApp();
  const [view, setView] = useState<"files" | "preview">("files");
  return (
    <div className="h-full flex flex-col" data-testid="mobile-workspace">
      <div className="flex gap-1 p-2 border-b border-line shrink-0">
        {(["files", "preview"] as const).map((v) => (
          <button key={v} data-testid={`mobile-workspace-view-${v}`} onClick={() => setView(v)} className={`flex-1 h-10 rounded-lg text-sm transition-colors ${view === v ? "bg-brand2-500/15 text-brand2-300" : "text-fg-muted"}`}>
            {v === "files" ? "Arquivos" : "Preview"}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0">
        {view === "preview" ? <PreviewPane /> : activeFile ? <MobileFileView /> : <FileTree full />}
      </div>
    </div>
  );
};
