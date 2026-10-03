import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { KIND } from "@/components/sidebar/MemorySection";
import type { MemoryKind } from "@/lib/types";

type Cand = { kind: MemoryKind; content: string; keep: boolean };

export const ExtractMemoryDialog = ({ sessionId, projectId, onClose }: { sessionId: string; projectId: string; onClose: () => void }) => {
  const { bumpMemory } = useApp();
  const [items, setItems] = useState<Cand[] | null>(null);

  useEffect(() => {
    api.post(`/sessions/${sessionId}/extract-memory`)
      .then(({ data }) => setItems(data.map((d: any) => ({ ...d, keep: true }))))
      .catch((e) => {
        toast.error(errMsg(e));
        setItems([]);
      });
  }, [sessionId]);

  const save = async () => {
    const keep = (items || []).filter((i) => i.keep);
    for (const i of keep) await api.post(`/projects/${projectId}/memories`, { kind: i.kind, content: i.content, source: "extraction" });
    toast.success(`${keep.length} memória(s) aprovada(s)`);
    bumpMemory();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-tone-panel border-slate-800 max-w-lg" data-testid="extract-memory-dialog">
        <DialogHeader>
          <DialogTitle className="font-display">Memórias sugeridas</DialogTitle>
          <DialogDescription className="text-xs text-slate-400">A AI sugere; você decide o que vira memória persistente do projeto.</DialogDescription>
        </DialogHeader>
        {!items && <div className="flex items-center gap-2 text-sm text-slate-400 py-6"><Loader2 className="w-4 h-4 animate-spin" /> Analisando a sessão…</div>}
        {items && !items.length && <div className="text-sm text-slate-500 py-4">Nada durável encontrado nesta sessão.</div>}
        <div className="space-y-1.5">
          {items?.map((it, i) => (
            <label key={i} className="flex items-start gap-2 text-sm text-slate-300 cursor-pointer" data-testid={`extract-memory-item-${i}`}>
              <input type="checkbox" checked={it.keep} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, keep: e.target.checked } : x)))} className="mt-1 accent-emerald-500" />
              <span className={`mt-0.5 shrink-0 px-1 rounded border text-[9.5px] uppercase ${KIND[it.kind].cls}`}>{KIND[it.kind].label}</span>
              <span>{it.content}</span>
            </label>
          ))}
        </div>
        {!!items?.length && <Button data-testid="extract-memory-save" onClick={save} className="bg-emerald-600 hover:bg-emerald-500 text-white">Aprovar selecionadas</Button>}
      </DialogContent>
    </Dialog>
  );
};
