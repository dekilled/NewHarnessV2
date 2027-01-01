import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Download, FileText, FolderInput, Loader2, X } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { api, downloadAttachment, errMsg, fmtSize } from "@/lib/api";
import { useApp } from "@/context/AppContext";
import { Reading, isProse } from "./Reading";

type Doc = { id: string; name: string; size: number; type: string; text: string };

/** Full-screen reader for a document attachment (text/code/PDF): its text, copy, save to project, download. */
export const FileViewer = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const { activeProject } = useApp();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api.get(`/attachments/${id}/text`).then(({ data }) => setDoc(data), (e) => toast.error(errMsg(e)));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id, onClose]);

  const copy = async () => {
    if (!doc) return;
    await navigator.clipboard.writeText(doc.text).catch(() => toast.error("Não consegui copiar"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const save = async () => {
    if (!activeProject) return;
    setSaving(true);
    try {
      const { data } = await api.post(`/attachments/${id}/save-to-project`, { project_id: activeProject.id });
      toast.success(`Salvo em ${activeProject.name}/${data.path}`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const btn = "inline-flex items-center gap-1.5 h-10 px-3 rounded-lg bg-surface/80 border border-line-strong text-sm text-fg-strong";
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/95 flex flex-col" data-testid="file-viewer">
      <div className="flex items-center gap-2 p-3 shrink-0">
        <FileText className="w-4 h-4 text-fg-muted shrink-0" />
        <span className="text-xs text-fg-soft truncate flex-1">{doc ? `${doc.name} · ${fmtSize(doc.size)}${doc.type === "pdf" ? " · texto extraído do PDF" : doc.type === "audio" ? " · o que foi dito no áudio" : ""}` : ""}</span>
        <button className={btn} onClick={copy} disabled={!doc} aria-label="Copiar texto" data-testid="file-viewer-copy">{copied ? <Check className="w-4 h-4 text-ok-400" /> : <Copy className="w-4 h-4" />}</button>
        {activeProject && (
          <button className={btn} onClick={save} disabled={saving} data-testid="file-viewer-save" aria-label="Salvar no projeto">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderInput className="w-4 h-4" />}<span className="hidden sm:inline">Salvar no projeto</span>
          </button>
        )}
        <button className={btn} onClick={() => downloadAttachment(id, doc?.name || "arquivo").catch((e) => toast.error(errMsg(e)))} aria-label="Baixar" data-testid="file-viewer-download"><Download className="w-4 h-4" /></button>
        <button className={btn} onClick={onClose} aria-label="Fechar" data-testid="file-viewer-close"><X className="w-4 h-4" /></button>
      </div>
      <div className="flex-1 min-h-0 overflow-auto px-3 pb-6">
        {doc && (doc.type !== "text" || isProse(doc.name)) ? (
          <div className="h-full" data-testid="file-viewer-text"><Reading content={doc.text} path={doc.type === "text" ? doc.name : "texto.txt"} /></div>
        ) : doc ? (
          <pre className="whitespace-pre-wrap break-words font-mono text-[12.5px] leading-relaxed text-fg" data-testid="file-viewer-text">{doc.text}</pre>
        ) : (
          <div className="grid place-items-center h-full"><Loader2 className="w-6 h-6 animate-spin text-fg-muted" /></div>
        )}
      </div>
    </div>,
    document.body,
  );
};

/** Compact card for a document attachment (composer and messages). */
export const FileChip = ({ name, size, type, onClick, onRemove, busy, failed, testId }: {
  name: string; size?: number; type?: string; onClick?: () => void; onRemove?: () => void; busy?: boolean; failed?: boolean; testId?: string;
}) => (
  <div className={`relative shrink-0 flex items-center gap-2 h-14 max-w-[220px] pl-2.5 pr-3 rounded-md border bg-surface/70 ${failed ? "border-danger-500 opacity-60" : "border-line-strong"}`} data-testid={testId}>
    <button onClick={onClick} disabled={!onClick} className="flex items-center gap-2 min-w-0 text-left">
      <span className={`w-8 h-8 shrink-0 grid place-items-center rounded text-[9px] font-bold uppercase ${type === "pdf" ? "bg-danger-500/20 text-danger-300" : "bg-brand2-500/15 text-brand2-300"}`}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : type === "pdf" ? "PDF" : (name.split(".").pop() || "txt").slice(0, 4)}
      </span>
      <span className="min-w-0">
        <span className="block text-[12px] text-fg truncate">{name}</span>
        {size !== undefined && <span className="block text-[10.5px] text-fg-subtle">{fmtSize(size)}</span>}
      </span>
    </button>
    {onRemove && <button onClick={onRemove} aria-label="Remover anexo" className="absolute -top-1.5 -right-1.5 w-5 h-5 grid place-items-center rounded-full bg-surface-raised border border-line-bold text-fg"><X className="w-3 h-3" /></button>}
  </div>
);
