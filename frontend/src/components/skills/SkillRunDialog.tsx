import { useState } from "react";
import { Play } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { extractVars, renderTemplate } from "@/lib/api";
import { MODES } from "@/lib/modes";
import type { Skill } from "@/lib/types";

export const SkillRunDialog = ({ skill, onClose, prefill = {} }: { skill: Skill; onClose: () => void; prefill?: Record<string, string> }) => {
  const { setMode, setQueuedPrompt, activeProject } = useApp();
  const vars = extractVars(skill.template).filter((v) => !(v in prefill));
  const [vals, setVals] = useState<Record<string, string>>(prefill);
  const m = MODES[skill.mode] || MODES.chat;
  const blocked = m.requiresProject && !activeProject;
  const rendered = renderTemplate(skill.template, vals);

  const run = () => {
    if (blocked) return toast.warning("Esta skill exige um projeto selecionado.");
    setMode(skill.mode);
    setQueuedPrompt({ content: rendered, mode: skill.mode, skill_id: skill.id });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-tone-panel border-slate-800 max-w-lg" data-testid="skill-run-dialog">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2">
            {skill.name}
            <span className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border ${m.bg} ${m.text} ${m.border}`}>{m.name}</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-400">{skill.description}</DialogDescription>
          {!!Object.keys(prefill).length && <div className="text-[11px] text-fuchsia-300" data-testid="skill-run-chained-note">Encadeada: recebe a saída da etapa anterior. Revise antes de executar.</div>}
        </DialogHeader>
        <div className="space-y-2.5">
          {vars.map((v, i) => (
            <div key={v}>
              <label className="text-[11px] uppercase tracking-wider text-slate-500 font-mono">{v}</label>
              <Input autoFocus={i === 0} data-testid={`skill-var-input-${v}`} value={vals[v] || ""} onChange={(e) => setVals({ ...vals, [v]: e.target.value })} />
            </div>
          ))}
          <pre className="text-xs font-mono whitespace-pre-wrap bg-slate-950 border border-slate-800 rounded p-3 text-slate-300 max-h-40 overflow-y-auto" data-testid="skill-run-preview">{rendered}</pre>
          {blocked && <div className="text-xs text-amber-300">Selecione um projeto para executar skills de {m.name}.</div>}
          <Button data-testid="skill-run-submit-btn" disabled={blocked} onClick={run} className="w-full bg-indigo-600 hover:bg-indigo-500 text-white">
            <Play className="w-3.5 h-3.5 mr-1.5" /> Executar no modo {m.name}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
