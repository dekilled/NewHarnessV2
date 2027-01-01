import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg, extractVars } from "@/lib/api";
import { MODE_LIST } from "@/lib/modes";
import { SKILL_ICONS } from "./SkillIcon";
import type { Mode, Skill } from "@/lib/types";

export const SkillEditorDialog = ({ skill, onClose }: { skill: Skill | null; onClose: () => void }) => {
  const { refreshSkills, skills } = useApp();
  const [f, setF] = useState({
    name: skill?.name || "",
    description: skill?.description || "",
    mode: (skill?.mode || "chat") as Mode,
    template: skill?.template || "",
    icon: skill?.icon || "Sparkles",
    tags: skill?.tags || [],
    next_skill_id: skill?.next_skill_id || null,
  });
  const vars = extractVars(f.template);

  const save = async () => {
    try {
      if (skill) await api.patch(`/skills/${skill.id}`, f);
      else await api.post("/skills", f);
      toast.success("Skill salva");
      await refreshSkills();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const remove = async () => {
    if (!skill) return;
    await api.delete(`/skills/${skill.id}`);
    await refreshSkills();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-tone-panel border-line max-w-xl" data-testid="skill-editor-dialog">
        <DialogHeader>
          <DialogTitle className="font-display">{skill ? "Editar skill" : "Nova skill"}</DialogTitle>
          <DialogDescription className="text-xs text-fg-muted">Use <code className="font-mono text-fg-soft">{"{{variavel}}"}</code> para campos preenchidos na execução.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex gap-2">
            <Input data-testid="skill-name-input" placeholder="Nome" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <div className="flex gap-1 items-center">
              {Object.entries(SKILL_ICONS).map(([k, Icon]) => (
                <button key={k} data-testid={`skill-icon-${k}`} onClick={() => setF({ ...f, icon: k })} className={`p-1.5 rounded border ${f.icon === k ? "border-brand-500 text-brand-300" : "border-transparent text-fg-subtle hover:text-fg-soft"}`}>
                  <Icon className="w-3.5 h-3.5" />
                </button>
              ))}
            </div>
          </div>
          <Input data-testid="skill-description-input" placeholder="Descrição" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          <div>
            <div className="text-[11px] uppercase tracking-wider text-fg-subtle mb-1.5">Tipo de trabalho</div>
            <div className="flex gap-1.5">
              {MODE_LIST.map((m) => (
                <button key={m.key} data-testid={`skill-mode-${m.key}`} onClick={() => setF({ ...f, mode: m.key })} className={`px-2.5 py-1 rounded text-xs border transition-colors ${f.mode === m.key ? `${m.bg} ${m.text} ${m.border}` : "border-line-strong text-fg-muted"}`}>
                  {m.name}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-fg-subtle mb-1.5">Encadear com (próxima etapa, com aprovação no meio)</div>
            <select data-testid="skill-next-select" value={f.next_skill_id || ""} onChange={(e) => setF({ ...f, next_skill_id: e.target.value || null })} className="w-full bg-surface-sunken border border-line rounded px-2 py-1.5 text-xs">
              <option value="">— nenhuma —</option>
              {skills.filter((s) => s.id !== skill?.id).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.mode})</option>)}
            </select>
            <div className="text-[11px] text-fg-subtle mt-1">A próxima skill recebe a resposta desta em <code className="font-mono">{"{{saida_anterior}}"}</code>.</div>
          </div>
          <Textarea data-testid="skill-template-input" rows={6} className="font-mono text-xs" placeholder="Template do prompt…" value={f.template} onChange={(e) => setF({ ...f, template: e.target.value })} />
          <div className="flex flex-wrap gap-1 text-[11px]" data-testid="skill-vars-preview">
            {vars.map((v) => <span key={v} className="px-1.5 py-0.5 rounded bg-surface-raised font-mono text-fg-soft">{v}</span>)}
            {!vars.length && <span className="text-fg-subtle">Sem variáveis</span>}
          </div>
          <div className="flex gap-2">
            {skill && <Button data-testid="skill-delete-btn" variant="ghost" onClick={remove} className="text-danger-300 hover:bg-danger-900/30">Excluir</Button>}
            <Button data-testid="skill-save-btn" disabled={!f.name.trim() || !f.template.trim()} onClick={save} className="ml-auto bg-brand-500 hover:bg-brand-400 text-white">Salvar skill</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
