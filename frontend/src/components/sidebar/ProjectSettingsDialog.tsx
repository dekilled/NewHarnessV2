// Configurar projeto: name, type, rédea (who leads) and, in a story, the author's guide
// (historia/guia.md, backend/story.py). The old free-form fields stay under "Avançado".
import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { modeIcon } from "@/lib/modeIcons";
import type { ModeSet, ModeSetTemplate, Project } from "@/lib/types";

type Rein = "autor" | "parceria" | "livre";
const REINS: { key: Rein; label: string; desc: string }[] = [
  { key: "autor", label: "Autor guia", desc: "Você conduz. Ela não decide pontos importantes, pergunta pouco e espera quando você diz que vai guiar." },
  { key: "parceria", label: "Parceria", desc: "Ela contribui com ideias, mas confirma antes de mudar o rumo." },
  { key: "livre", label: "Emma livre", desc: "Ela toma a iniciativa criativa e avisa o que inventou." },
];
const GUIDE: { key: string; label: string; hint: string; rows?: number }[] = [
  { key: "tom", label: "Tom", hint: "sombrio, épico, leve, melancólico…" },
  { key: "narracao", label: "Narração", hint: "1ª ou 3ª pessoa, tempo verbal, narrador que sabe tudo ou só o que a personagem vê" },
  { key: "estilo", label: "Estilo de escrita", hint: "frases curtas, muito diálogo, descritivo; autores de referência", rows: 2 },
  { key: "permitido", label: "Permitido", hint: "o que pode aparecer", rows: 2 },
  { key: "proibido", label: "Proibido", hint: "o que nunca entra", rows: 2 },
  { key: "capitulo", label: "Tamanho do capítulo", hint: "ex.: 1.500 a 2.500 palavras" },
  { key: "notas", label: "Outras notas", hint: "qualquer coisa que a Emma precise saber", rows: 2 },
];
const FORMULAS = ["Livre", "Três atos", "Jornada do Herói", "Save the Cat", "Kishōtenketsu", "Em episódios"];
const TPL = "tpl:";
type Choice = { key: string; name: string; tagline: string; icon: string; color: string; template: string };

export const ProjectSettingsDialog = ({ project, onClose }: { project: Project; onClose: () => void }) => {
  const { refreshProjects, setActiveProjectId, activeProject, refreshConfig } = useApp();
  const [f, setF] = useState({ name: project.name, description: project.description, personality: project.personality, system_prompt: project.system_prompt });
  const [choices, setChoices] = useState<Choice[]>([]);
  const [type, setType] = useState(project.mode || "padrao");
  const [rein, setRein] = useState<Rein | "">(project.rein || "");
  const [guide, setGuide] = useState<Record<string, string>>({});
  const [guideLoaded, setGuideLoaded] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get<{ modes: ModeSet[]; templates?: ModeSetTemplate[] }>("/modes").then(({ data }) => setChoices([
      ...data.modes.filter((m) => m.key !== "chat").map((m) => ({ ...m })),
      ...(data.templates || []).filter((t) => !t.added).map((t) => ({ ...t, key: TPL + t.key, template: t.key })),
    ])).catch(() => {});
    api.get(`/projects/${project.id}/story-guide`).then(({ data }) => { setGuide(data.fields || {}); setGuideLoaded(true); }).catch(() => setGuideLoaded(true));
  }, [project.id]);

  const current = choices.find((c) => c.key === type);
  const story = current?.template === "historia";
  const reinShown: Rein = rein || (story ? "autor" : "parceria");

  const save = async () => {
    setSaving(true);
    try {
      let mode = type;
      if (mode.startsWith(TPL)) mode = (await api.post(`/modes/templates/${mode.slice(TPL.length)}`)).data.key;
      await api.patch(`/projects/${project.id}`, { ...f, mode, rein });
      if (story && guideLoaded) await api.put(`/projects/${project.id}/story-guide`, { fields: guide });
      toast.success("Projeto atualizado");
      await refreshProjects();
      refreshConfig?.();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!window.confirm("Desconectar projeto? Os arquivos na pasta ficam e as conversas vão para as soltas; índice, memória e ações são removidos.")) return;
    await api.delete(`/projects/${project.id}`);
    if (activeProject?.id === project.id) setActiveProjectId(null);
    await refreshProjects();
    onClose();
  };

  const label = "text-[11px] uppercase tracking-wider text-fg-subtle mb-1.5";
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-tone-panel border-line max-w-xl max-h-[90vh] overflow-y-auto thin-scroll" data-testid="project-settings-dialog">
        <DialogHeader>
          <DialogTitle className="font-display">Configurar projeto</DialogTitle>
          <DialogDescription className="text-xs text-fg-muted font-mono">{project.folder}</DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          <Input data-testid="project-settings-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Nome" />

          <div data-testid="project-settings-type">
            <div className={label}>Tipo</div>
            <div className="flex flex-wrap gap-1.5">
              {choices.map((c) => {
                const on = c.key === type;
                const Icon = modeIcon(c.icon);
                return (
                  <button key={c.key} onClick={() => setType(c.key)} data-testid={`project-type-${c.key}`} data-on={on} title={c.tagline}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs transition-colors"
                    style={{ borderColor: on ? c.color : undefined, background: on ? `${c.color}18` : undefined, color: on ? undefined : "rgb(var(--fg-muted))" }}>
                    <Icon className="w-3.5 h-3.5" style={{ color: c.color }} /> {c.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div data-testid="project-settings-rein">
            <div className={label}>Rédea · quem conduz</div>
            <div className="grid gap-1.5">
              {REINS.map((r) => {
                const on = reinShown === r.key;
                return (
                  <button key={r.key} onClick={() => setRein(r.key)} data-testid={`project-rein-${r.key}`} data-on={on}
                    className={`text-left rounded-lg border px-3 py-2 transition-colors ${on ? "border-brand-500/60 bg-brand-500/10" : "border-line hover:border-line-strong"}`}>
                    <span className="block text-[13px] text-fg-strong">{r.label}{!rein && on && <span className="ml-1.5 text-[10.5px] text-fg-subtle">padrão</span>}</span>
                    <span className="block text-[11.5px] text-fg-muted">{r.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {story && (
            <div data-testid="project-settings-guide">
              <div className={label}>Guia da história</div>
              <p className="text-[11.5px] text-fg-subtle -mt-1 mb-2">Fica em <code className="font-mono">historia/guia.md</code>, e a Emma lê em toda resposta. Tudo opcional, e dá pra ajustar conversando.</p>
              <div className="space-y-2.5">
                {GUIDE.slice(0, 5).map((g) => (
                  <label key={g.key} className="block">
                    <span className="block text-[12px] text-fg-soft mb-1">{g.label}</span>
                    <Textarea data-testid={`guide-${g.key}`} rows={g.rows || 1} placeholder={g.hint} value={guide[g.key] || ""} onChange={(e) => setGuide({ ...guide, [g.key]: e.target.value })} className="min-h-0" />
                  </label>
                ))}
                <div>
                  <span className="block text-[12px] text-fg-soft mb-1">Fórmula de desenvolvimento</span>
                  <div className="flex flex-wrap gap-1.5">
                    {FORMULAS.map((x) => (
                      <button key={x} onClick={() => setGuide({ ...guide, formula: x })} data-testid={`guide-formula-${x}`}
                        className={`h-7 px-2.5 rounded-md border text-[11.5px] ${(guide.formula || "Livre") === x ? "border-brand2-500/60 bg-brand2-500/10 text-brand2-200" : "border-line text-fg-muted hover:border-line-strong"}`}>{x}</button>
                    ))}
                  </div>
                </div>
                {GUIDE.slice(5).map((g) => (
                  <label key={g.key} className="block">
                    <span className="block text-[12px] text-fg-soft mb-1">{g.label}</span>
                    <Textarea data-testid={`guide-${g.key}`} rows={g.rows || 1} placeholder={g.hint} value={guide[g.key] || ""} onChange={(e) => setGuide({ ...guide, [g.key]: e.target.value })} className="min-h-0" />
                  </label>
                ))}
              </div>
            </div>
          )}

          <div>
            <button onClick={() => setAdvanced(!advanced)} className="inline-flex items-center gap-1 text-[12px] text-fg-subtle hover:text-fg" data-testid="project-settings-advanced">
              {advanced ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />} Avançado
            </button>
            {advanced && (
              <div className="mt-2 space-y-2">
                <Input data-testid="project-settings-description" placeholder="Descrição" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
                <Textarea data-testid="project-settings-personality" rows={2} placeholder="Personalidade específica do projeto (ex.: narrador sombrio, tech lead pragmático)" value={f.personality} onChange={(e) => setF({ ...f, personality: e.target.value })} />
                <Textarea data-testid="project-settings-system-prompt" rows={3} placeholder="Diretrizes/system prompt do projeto" value={f.system_prompt} onChange={(e) => setF({ ...f, system_prompt: e.target.value })} />
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <Button data-testid="project-settings-delete" variant="ghost" onClick={remove} className="text-danger-300 hover:bg-danger-900/30">Desconectar</Button>
            <Button data-testid="project-settings-save" onClick={save} disabled={saving} className="ml-auto bg-brand-500 hover:bg-brand-400 text-white">Salvar</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
