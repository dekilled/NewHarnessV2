import { useState } from "react";
import { AuthImage } from "@/components/common/AuthImage";
import { ImageLightbox } from "@/components/common/ImageLightbox";

export const IMAGE_FILE = /\.(png|jpe?g|gif|webp)$/i;

/** Shows an image file of the project (Workspace), opening it full screen on tap. */
export const ImageFileView = ({ projectId, path }: { projectId: string; path: string }) => {
  const [open, setOpen] = useState(false);
  const src = `/projects/${projectId}/raw?path=${encodeURIComponent(path)}`;
  return (
    <div className="flex-1 min-h-0 overflow-auto grid place-items-center p-4 bg-[repeating-conic-gradient(#0f172a_0_25%,#111827_0_50%)] bg-[length:24px_24px]" data-testid="image-file-view">
      <AuthImage path={src} alt={path} onClick={() => setOpen(true)} className="max-w-full max-h-[70vh] object-contain shadow-lg" testId="image-file-img" />
      {open && <ImageLightbox path={src} name={path.split("/").pop()} onClose={() => setOpen(false)} />}
    </div>
  );
};
