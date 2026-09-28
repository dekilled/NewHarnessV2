import { ReactNode } from "react";
import { DiffEditor } from "@monaco-editor/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { langOf } from "@/lib/api";

export const DiffDialog = ({ open, onOpenChange, path, original, modified, footer, title = "Revisar diff" }: {
  open: boolean; onOpenChange: (v: boolean) => void; path: string; original: string; modified: string; footer?: ReactNode; title?: string;
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="bg-[#0f1524] border-slate-800 max-w-5xl w-[92vw]" data-testid="diff-dialog">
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
          options={{ readOnly: true, renderSideBySide: true, minimap: { enabled: false }, fontSize: 12, fontFamily: "JetBrains Mono" }}
        />
      </div>
      {footer}
    </DialogContent>
  </Dialog>
);
