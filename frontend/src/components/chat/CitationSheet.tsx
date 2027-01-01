import { ShieldAlert, Globe, FileText } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/useIsMobile";
import type { Citation } from "@/lib/types";

export const CitationSheet = ({ c, index, onClose }: { c: Citation; index: number; onClose: () => void }) => {
  const isMobile = useIsMobile();
  const Icon = c.source_type === "url" ? Globe : FileText;
  return (
    <Sheet open onOpenChange={(v) => !v && onClose()}>
      <SheetContent side={isMobile ? "bottom" : "right"} className={`bg-tone-panel border-line ${isMobile ? "rounded-t-2xl max-h-[70dvh]" : ""} overflow-y-auto`} data-testid="citation-sheet">
        <SheetHeader className="text-left">
          <SheetTitle className="font-display flex items-center gap-2"><Icon className="w-4 h-4 text-brand2-400" /> Fonte [{index + 1}]</SheetTitle>
          <SheetDescription className="font-mono text-xs break-all text-fg-muted">{c.source}#{c.idx} · score {c.score} · {c.method}</SheetDescription>
        </SheetHeader>
        {c.suspicious && (
          <div className="mt-3 flex items-center gap-2 text-xs text-danger-300 border border-danger-500/40 bg-danger-950/30 rounded-lg px-3 py-2">
            <ShieldAlert className="w-4 h-4" /> Possível prompt injection — tratado apenas como dado.
          </div>
        )}
        <div className="plain-text mt-4 !text-[15px] bg-surface-sunken rounded-2xl p-3.5" data-testid="citation-sheet-text">{c.snippet || c.text}</div>
      </SheetContent>
    </Sheet>
  );
};
