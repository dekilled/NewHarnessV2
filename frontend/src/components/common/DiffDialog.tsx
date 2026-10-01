import { ReactNode } from "react";
import { DiffEditor } from "@monaco-editor/react";
import "@/lib/monaco";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { langOf } from "@/lib/api";
import { useIsMobile } from "@/hooks/useIsMobile";

export const DiffDialog = ({ open, onOpenChange, path, original, modified, footer, title = "Revisar diff" }: {
  open: boolean; onOpenChange: (v: boolean) => void; path: string; original: string; modified: string; footer?: ReactNode; title?: string;
}) => {
  const isMobile = useIsMobile();
  return (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="bg-tone-panel border-slate-800 max-w-5xl w-[96vw] md:w-[92vw] p-3 md:p-6" data-testid="diff-dialog">
      <DialogHeader>
        <DialogTitle className="font-display">{title}</DialogTitle>
        <DialogDescription className="font-mono text-xs text-slate-400">{path} · esquerda: atual · direita: proposto</DialogDescription>
      </DialogHeader>
      <div className="h-[60vh] border border-slate-800 rounded overflow-hidden">
        <DiffEditor
          theme="vs-dark"
          language={langOf(path)}
          original={original}
          modified={modified}
          options={{ readOnly: true, renderSideBySide: !isMobile, minimap: { enabled: false }, fontSize: 12, fontFamily: "JetBrains Mono" }}
        />
      </div>
      {footer}
    </DialogContent>
  </Dialog>
  );
};
