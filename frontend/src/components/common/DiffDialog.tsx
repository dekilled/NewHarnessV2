import { ReactNode, useEffect, useRef } from "react";
import { DiffEditor } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import "@/lib/monaco";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { langOf } from "@/lib/api";
import { useIsMobile } from "@/hooks/useIsMobile";

// @monaco-editor/react disposes the text models before the diff widget, which throws on close.
// Keep them and dispose them ourselves once the widget is gone.
const Diff = ({ path, original, modified, sideBySide }: { path: string; original: string; modified: string; sideBySide: boolean }) => {
  const models = useRef<editor.IDiffEditorModel | null>(null);
  useEffect(() => () => {
    const m = models.current;
    if (m) setTimeout(() => { m.original.dispose(); m.modified.dispose(); });
  }, []);
  return (
    <DiffEditor
      theme="vs-dark"
      language={langOf(path)}
      original={original}
      modified={modified}
      keepCurrentOriginalModel
      keepCurrentModifiedModel
      onMount={(ed) => { models.current = ed.getModel(); }}
      options={{ readOnly: true, renderSideBySide: sideBySide, minimap: { enabled: false }, fontSize: 12, fontFamily: "JetBrains Mono" }}
    />
  );
};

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
        <Diff path={path} original={original} modified={modified} sideBySide={!isMobile} />
      </div>
      {footer}
    </DialogContent>
  </Dialog>
  );
};
