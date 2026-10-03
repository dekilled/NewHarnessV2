import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Download, FolderInput, Loader2, X, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { api, authBlobUrl, downloadAttachment, errMsg } from "@/lib/api";
import { IN_ANDROID_APP } from "@/lib/nativeApp";
import { useApp } from "@/context/AppContext";

/**
 * Full-screen image viewer. `attachmentId` enables "Salvar no projeto" (copies the image into the
 * active project's assets/); `path` is the authenticated API path of the image.
 */
export const ImageLightbox = ({ path, name, attachmentId, onClose }: { path: string; name?: string; attachmentId?: string; onClose: () => void }) => {
  const { activeProject } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    authBlobUrl(path).then(setUrl, () => toast.error("Não consegui carregar a imagem"));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [path, onClose]);

  const save = async () => {
    if (!activeProject || !attachmentId) return;
    setSaving(true);
    try {
      const { data } = await api.post(`/attachments/${attachmentId}/save-to-project`, { project_id: activeProject.id });
      toast.success(`Salva em ${activeProject.name}/${data.path}`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const btn = "inline-flex items-center gap-1.5 h-10 px-3 rounded-lg bg-slate-900/80 border border-slate-700 text-sm text-slate-100";
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/95 flex flex-col" data-testid="image-lightbox" onClick={onClose}>
      <div className="flex items-center gap-2 p-3 shrink-0" onClick={(e) => e.stopPropagation()}>
        <span className="text-xs text-slate-400 truncate flex-1">{name}</span>
        <button className={btn} onClick={() => setZoom(!zoom)} aria-label="Zoom">{zoom ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}</button>
        {attachmentId && activeProject && (
          <button className={btn} onClick={save} disabled={saving} data-testid="lightbox-save-to-project">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderInput className="w-4 h-4" />} Salvar no projeto
          </button>
        )}
        {attachmentId ? (
          <button className={btn} onClick={() => downloadAttachment(attachmentId, name || "imagem").catch((e) => toast.error(errMsg(e)))} aria-label="Baixar" data-testid="lightbox-download"><Download className="w-4 h-4" /></button>
        ) : url && !IN_ANDROID_APP && <a className={btn} href={url} download={name || "imagem"} aria-label="Baixar"><Download className="w-4 h-4" /></a>}
        <button className={btn} onClick={onClose} aria-label="Fechar" data-testid="lightbox-close"><X className="w-4 h-4" /></button>
      </div>
      <div className={`flex-1 min-h-0 ${zoom ? "overflow-auto" : "grid place-items-center overflow-hidden"} p-2`}>
        {url ? (
          <img
            src={url}
            alt={name || ""}
            onClick={(e) => { e.stopPropagation(); setZoom(!zoom); }}
            className={zoom ? "max-w-none w-[250%] md:w-auto cursor-zoom-out" : "max-w-full max-h-full object-contain cursor-zoom-in"}
            data-testid="lightbox-image"
          />
        ) : (
          <Loader2 className="w-6 h-6 animate-spin text-slate-500" />
        )}
      </div>
    </div>,
    document.body,
  );
};
