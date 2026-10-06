import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { modeIcon } from "@/lib/modeIcons";
import type { ModeRecipe } from "@/lib/types";

type ModesListing = { modes: ModeRecipe[] };

export const NewProjectDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) => {
  const { refreshProjects, setActiveProjectId } = useApp();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [folder, setFolder] = useState("");
  const [folders, setFolders] = useState<string[]>([]);
  const [root, setRoot] = useState("");
  const [recipes, setRecipes] = useState<ModeRecipe[]>([]);
  const [modes, setModes] = useState<string[]>(["chat", "plan", "build"]);

  useEffect(() => {
    if (!open) return;
    api.get("/projects/folders").then(({ data }) => {
      setFolders(data.folders);
      setRoot(data.root);
    });
    api.get<ModesListing>("/modes").then(({ data }) => setRecipes(data.modes.filter((r) => r.active))).catch(() => setRecipes([]));
  }, [open]);
  const flip = (k: string) => setModes((m) => (m.includes(k) ? m.filter((x) => x !== k) : [...m, k]));

  const submit = async () => {
    try {
      const { data } = await api.post("/projects", { name, description, folder: folder || undefined, modes: recipes.length ? modes : undefined });
      toast.success(`Projeto conectado. Indexando "${data.folder}"…`);
      await refreshProjects();
      setActiveProjectId(data.id);
      onOpenChange(false);
      setName(""); setDescription(""); setFolder(""); setModes(["chat", "plan", "build"]);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-tone-panel border-slate-800" data-testid="new-project-dialog">
        <DialogHeader>
          <DialogTitle className="font-display">Conectar projeto</DialogTitle>
          <DialogDescription className="text-slate-400 text-xs">
            Pasta raiz única: <code className="font-mono text-slate-300">{root}</code>. A AI nunca acessa fora dela.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Input data-testid="new-project-name-input" placeholder="Nome do projeto" value={name} onChange={(e) => setName(e.target.value)} />
          <Input data-testid="new-project-description-input" placeholder="Descrição curta (opcional)" value={description} onChange={(e) => setDescription(e.target.value)} />
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-1.5">Pasta</div>
            <div className="flex flex-wrap gap-1.5">
              <button onClick={() => setFolder("")} data-testid="new-project-folder-new" className={`px-2 py-1 rounded text-xs border ${!folder ? "border-indigo-500 text-indigo-300 bg-indigo-500/10" : "border-slate-700 text-slate-400"}`}>
                + nova pasta
              </button>
              {folders.map((f) => (
                <button key={f} onClick={() => setFolder(f)} data-testid={`new-project-folder-${f}`} className={`px-2 py-1 rounded text-xs font-mono border ${folder === f ? "border-indigo-500 text-indigo-300 bg-indigo-500/10" : "border-slate-700 text-slate-400"}`}>
                  {f}
                </button>
              ))}
            </div>
          </div>
          {!!recipes.length && (
            <div data-testid="new-project-modes">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-1.5">Modos deste projeto</div>
              <div className="flex flex-wrap gap-1.5">
                {recipes.map((r) => {
                  const on = modes.includes(r.key);
                  const Icon = modeIcon(r.icon);
                  return (
                    <button key={r.key} onClick={() => flip(r.key)} data-testid={`new-project-mode-${r.key}`} data-on={on}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded text-xs border transition-colors ${on ? "bg-slate-800/80 text-slate-100" : "border-slate-700 text-slate-500"}`}
                      style={on ? { borderColor: `${r.color}99` } : undefined}>
                      <Icon className="w-3.5 h-3.5" style={{ color: on ? r.color : undefined }} /> {r.name}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500 mt-1">Dá para mudar depois na página Modos.</p>
            </div>
          )}
          <Button data-testid="new-project-submit-btn" disabled={!name.trim()} onClick={submit} className="w-full bg-indigo-600 hover:bg-indigo-500 text-white">
            Conectar e indexar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
