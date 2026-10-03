import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";

const pickDecisions = (content: string) => {
  const m = content.match(/decis[õo]es a registrar\**:?\**\s*\n([\s\S]*?)(\n#{1,3} |\n\*\*[A-Z]|$)/i);
  const block = m ? m[1] : content.slice(0, 400);
  return block.split("\n").map((l) => l.replace(/^[\s*\-\d.]+/, "").trim()).filter(Boolean).slice(0, 6).join("\n");
};

export const SaveDecisionDialog = ({ content, projectId, onClose }: { content: string; projectId: string; onClose: () => void }) => {
  const { bumpMemory } = useApp();
  const [text, setText] = useState(() => pickDecisions(content));

  const save = async () => {
    try {
      const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
      for (const l of lines) await api.post(`/projects/${projectId}/memories`, { kind: "decision", content: l, source: "plan" });
      toast.success(`${lines.length} decisão(ões) registrada(s) na memória`);
      bumpMemory();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-tone-panel border-slate-800" data-testid="save-decision-dialog">
        <DialogHeader>
          <DialogTitle className="font-display">Registrar decisões</DialogTitle>
          <DialogDescription className="text-xs text-slate-400">Uma decisão por linha. Ficam na memória do projeto e entram no contexto das próximas conversas.</DialogDescription>
        </DialogHeader>
        <Textarea data-testid="save-decision-textarea" rows={7} value={text} onChange={(e) => setText(e.target.value)} className="text-sm" />
        <Button data-testid="save-decision-submit" onClick={save} className="bg-emerald-600 hover:bg-emerald-500 text-white">Salvar na memória</Button>
      </DialogContent>
    </Dialog>
  );
};
