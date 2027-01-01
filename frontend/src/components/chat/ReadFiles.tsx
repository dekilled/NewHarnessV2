// "Ler bible": the Markdown files she wrote in this answer, opened formatted, one tap from the chat.
import { useState } from "react";
import { BookOpen, Loader2, Pencil } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";
import { Reading, isMarkdown } from "@/components/common/Reading";
import { useApp } from "@/context/AppContext";
import { useIsMobile } from "@/hooks/useIsMobile";
import { api, errMsg } from "@/lib/api";
import type { Action } from "@/lib/types";

const OPEN_FILE = "harness:open-file";
/** The phone's shell shows the Workspace when a file is opened from the chat. */
export const onOpenFile = (fn: () => void) => {
  window.addEventListener(OPEN_FILE, fn);
  return () => window.removeEventListener(OPEN_FILE, fn);
};

const MAX = 6;
const title = (path: string) => (path.split("/").pop() || path).replace(/\.(md|markdown)$/i, "");

export const ReadFiles = ({ files }: { files: Action[] }) => {
  const { activeProject, setActiveFile, setMode } = useApp();
  const isMobile = useIsMobile();
  const [loading, setLoading] = useState("");
  const [open, setOpen] = useState<{ a: Action; content: string } | null>(null);
  const mine = files.filter((a) => a.type === "edit" && a.status === "executed" && isMarkdown(a.path)).slice(0, MAX);
  if (!mine.length) return null;
  const read = async (a: Action) => {
    setLoading(a.id);
    try {
      const { data } = await api.get(`/projects/${a.project_id}/file`, { params: { path: a.path } });
      setOpen({ a, content: data.content });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoading("");
    }
  };
  const edit = (a: Action) => {
    setOpen(null);
    setActiveFile(a.path);
    if (isMobile) window.dispatchEvent(new Event(OPEN_FILE));
    else setMode("workspace");
  };
  return (
    <div className="mt-3 flex flex-wrap gap-2" data-testid="read-files">
      {mine.map((a) => (
        <button key={a.id} type="button" onClick={() => read(a)} disabled={!!loading} data-testid={`read-file-${a.path}`}
          className="inline-flex items-center gap-2 h-10 px-3.5 max-w-full rounded-full border border-line-strong text-[13px] text-fg-soft hover:bg-surface-raised transition-colors">
          {loading === a.id ? <Loader2 className="w-4 h-4 shrink-0 animate-spin" /> : <BookOpen className="w-4 h-4 shrink-0" />}
          <span className="truncate">Ler {title(a.path)}</span>
        </button>
      ))}
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <DialogContent className="bg-tone-panel border-line w-screen max-w-none h-[100dvh] md:w-[92vw] md:max-w-3xl md:h-[88vh] p-0 gap-0 flex flex-col" data-testid="read-dialog">
          <DialogHeader className="shrink-0 flex-row items-center gap-2 space-y-0 border-b border-line pl-4 pr-12 h-14 text-left">
            <DialogTitle className="min-w-0 flex-1 truncate font-mono text-xs font-normal text-fg-soft">{open?.a.path}</DialogTitle>
            <DialogDescription className="sr-only">Arquivo aberto para leitura</DialogDescription>
            {open && activeProject?.id === open.a.project_id && (
              <button type="button" onClick={() => edit(open.a)} data-testid="read-edit-btn" className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-line-strong text-xs text-fg-soft">
                <Pencil className="w-3.5 h-3.5" /> Editar
              </button>
            )}
          </DialogHeader>
          <div className="flex-1 min-h-0">{open && <Reading content={open.content} />}</div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
