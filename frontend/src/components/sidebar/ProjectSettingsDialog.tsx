import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import type { Project } from "@/lib/types";

export const ProjectSettingsDialog = ({ project, onClose }: { project: Project; onClose: () => void }) => {
  const { refreshProjects, setActiveProjectId, activeProject } = useApp();
  const [f, setF] = useState({ name: project.name, description: project.description, personality: project.personality, system_prompt: project.system_prompt });

  const save = async () => {
    try {
      await api.patch(`/projects/${project.id}`, f);
      toast.success("Projeto atualizado");
      await refreshProjects();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const remove = async () => {
    if (!window.confirm("Desconectar projeto? Os arquivos na pasta são preservados; índice, memória e ações são removidos.")) return;
    await api.delete(`/projects/${project.id}`);
    if (activeProject?.id === project.id) setActiveProjectId(null);
    await refreshProjects();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-tone-panel border-slate-800 max-w-lg" data-testid="project-settings-dialog">
        <DialogHeader>
          <DialogTitle className="font-display">Configurar projeto</DialogTitle>
          <DialogDescription className="text-xs text-slate-400 font-mono">{project.folder}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Input data-testid="project-settings-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Input data-testid="project-settings-description" placeholder="Descrição" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          <Textarea data-testid="project-settings-personality" rows={2} placeholder="Personalidade específica do projeto (ex.: narrador sombrio, tech lead pragmático)" value={f.personality} onChange={(e) => setF({ ...f, personality: e.target.value })} />
          <Textarea data-testid="project-settings-system-prompt" rows={4} placeholder="Diretrizes/system prompt do projeto" value={f.system_prompt} onChange={(e) => setF({ ...f, system_prompt: e.target.value })} />
          <div className="flex gap-2">
            <Button data-testid="project-settings-delete" variant="ghost" onClick={remove} className="text-rose-300 hover:bg-rose-900/30">Desconectar</Button>
            <Button data-testid="project-settings-save" onClick={save} className="ml-auto bg-indigo-600 hover:bg-indigo-500 text-white">Salvar</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
