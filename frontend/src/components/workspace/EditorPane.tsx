import { useCallback, useEffect, useState } from "react";
import Editor from "@monaco-editor/react";
import "@/lib/monaco";
import { Check, Loader2, RotateCcw, Save } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg, langOf } from "@/lib/api";
import { DiffDialog } from "@/components/common/DiffDialog";
import { IMAGE_FILE, ImageFileView } from "./ImageFileView";

type FileData = { path: string; content: string; hash: string; binary: boolean; too_large: boolean; size: number };

export const EditorPane = () => {
  const { activeProject, activeFile, actionsVersion } = useApp();
  const [file, setFile] = useState<FileData | null>(null);
  const [draft, setDraft] = useState("");
  const [review, setReview] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!activeProject || !activeFile) return setFile(null);
    try {
      const { data } = await api.get(`/projects/${activeProject.id}/file`, { params: { path: activeFile } });
      setFile(data);
      setDraft(data.content);
    } catch (e) {
      toast.error(errMsg(e));
      setFile(null);
    }
  }, [activeProject, activeFile]);

  useEffect(() => {
    load();
  }, [load, actionsVersion]);

  const dirty = !!file && draft !== file.content;

  const apply = async () => {
    if (!file || !activeProject) return;
    setSaving(true);
    try {
      const { data } = await api.put(`/projects/${activeProject.id}/file`, { path: file.path, content: draft, base_hash: file.hash });
      setFile({ ...file, content: draft, hash: data.hash });
      toast.success("Alteração aplicada e auditada");
      setReview(false);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  if (!activeFile) return <div className="h-full grid place-items-center text-xs text-slate-500" data-testid="editor-empty">Selecione um arquivo na árvore.</div>;
  if (!file) return <div className="h-full grid place-items-center"><Loader2 className="w-4 h-4 animate-spin text-slate-500" /></div>;
  if (file.binary && IMAGE_FILE.test(file.path) && activeProject) return <div className="h-full flex flex-col"><ImageFileView projectId={activeProject.id} path={file.path} /></div>;
  if (file.binary || file.too_large) return <div className="p-4 text-xs text-slate-400" data-testid="editor-unsupported">{file.binary ? "Arquivo binário" : "Arquivo grande demais"} ({file.size} bytes) — não editável aqui.</div>;

  return (
    <div className="h-full flex flex-col" data-testid="editor-pane">
      <div className="h-9 flex items-center gap-2 px-3 border-b border-slate-800 shrink-0 text-xs [container-type:inline-size]">
        <span className="font-mono text-slate-300 truncate min-w-0" data-testid="editor-file-path" title={file.path}>{file.path}</span>
        {dirty ? <span className="text-amber-300 shrink-0 whitespace-nowrap" data-testid="editor-dirty-indicator">●<span className="hidden [@container(min-width:460px)]:inline"> modificado</span></span> : <span className="text-slate-600 inline-flex items-center gap-1 shrink-0"><Check className="w-3 h-3" /><span className="hidden [@container(min-width:460px)]:inline">salvo</span></span>}
        <div className="ml-auto flex gap-1.5 shrink-0">
          <button data-testid="editor-revert-btn" title="Reverter" disabled={!dirty} onClick={() => setDraft(file.content)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 text-slate-300 disabled:opacity-40 hover:bg-slate-800">
            <RotateCcw className="w-3 h-3" /><span className="hidden [@container(min-width:520px)]:inline">Reverter</span>
          </button>
          <button data-testid="editor-review-save-btn" disabled={!dirty} onClick={() => setReview(true)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-40">
            <Save className="w-3 h-3" /><span className="hidden [@container(min-width:380px)]:inline whitespace-nowrap">Revisar diff e salvar</span><span className="[@container(min-width:380px)]:hidden">Salvar</span>
          </button>
        </div>
      </div>
      <div className="flex-1 min-h-0">
        <Editor
          theme="vs-dark"
          path={file.path}
          language={langOf(file.path)}
          value={draft}
          onChange={(v) => setDraft(v ?? "")}
          options={{ minimap: { enabled: false }, fontSize: 12.5, fontFamily: "JetBrains Mono", scrollBeyondLastLine: false, wordWrap: "on" }}
        />
      </div>
      <DiffDialog
        open={review}
        onOpenChange={setReview}
        path={file.path}
        original={file.content}
        modified={draft}
        title="Aprovar edição manual"
        footer={
          <div className="flex justify-end gap-2">
            <button onClick={() => setReview(false)} className="px-3 py-1.5 rounded-md text-sm bg-slate-800 text-slate-200 border border-slate-700">Cancelar</button>
            <button data-testid="editor-apply-btn" onClick={apply} disabled={saving} className="px-3 py-1.5 rounded-md text-sm bg-emerald-600 hover:bg-emerald-500 text-white font-semibold">
              {saving ? "Aplicando…" : "Aprovar e aplicar"}
            </button>
          </div>
        }
      />
    </div>
  );
};
