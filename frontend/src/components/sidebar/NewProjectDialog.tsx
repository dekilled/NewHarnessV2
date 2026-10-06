import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { modeIcon } from "@/lib/modeIcons";
import type { ModeRecipe, ModeSet } from "@/lib/types";

const DEFAULT_MODE = "padrao";
type ModesListing = { modes: ModeSet[] };

export const NewProjectDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) => {
  const { refreshProjects, setActiveProjectId, actionDefs } = useApp();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [folder, setFolder] = useState("");
  const [folders, setFolders] = useState<string[]>([]);
  const [root, setRoot] = useState("");
  const [modes, setModes] = useState<ModeSet[]>([]);
  const [mode, setMode] = useState(DEFAULT_MODE);

  useEffect(() => {
    if (!open) return;
    api.get("/projects/folders").then(({ data }) => {
      setFolders(data.folders);
      setRoot(data.root);
    });
    api.get<ModesListing>("/modes").then(({ data }) => setModes(data.modes)).catch(() => setModes([]));
  }, [open]);
  const names = (m: ModeSet) => m.actions.map((k) => actionDefs.find((a: ModeRecipe) => a.key === k)?.name ?? k).join(" · ");

  const submit = async () => {
    try {
      const { data } = await api.post("/projects", { name, description, folder: folder || undefined, mode: modes.length ? mode : undefined });
      toast.success(`Projeto conectado. Indexando "${data.folder}"…`);
      await refreshProjects();
      setActiveProjectId(data.id);
      onOpenChange(false);
      setName(""); setDescription(""); setFolder(""); setMode(DEFAULT_MODE);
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
          {!!modes.length && (
            <div data-testid="new-project-modes" role="radiogroup" aria-label="Modo do projeto">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-1.5">Modo do projeto</div>
              <div className="space-y-1.5 max-h-56 overflow-y-auto thin-scroll pr-1">
                {modes.map((m) => {
                  const on = mode === m.key;
                  const Icon = modeIcon(m.icon);
                  return (
                    <button key={m.key} role="radio" aria-checked={on} onClick={() => setMode(m.key)} data-testid={`new-project-mode-${m.key}`} data-on={on}
                      className="w-full flex items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors"
                      style={{ borderColor: on ? m.color : "#1e293b", background: on ? `${m.color}12` : undefined }}>
                      <Icon className="w-4 h-4 shrink-0" style={{ color: m.color }} />
                      <span className="min-w-0">
                        <span className="block text-sm text-slate-100">{m.name}</span>
                        <span className="block text-[11px] text-slate-500 truncate">{names(m)}</span>
                      </span>
                      <span className="ml-auto w-4 h-4 rounded-full border-2 grid place-items-center shrink-0" style={{ borderColor: on ? m.color : "#475569" }}>
                        {on && <span className="w-2 h-2 rounded-full" style={{ background: m.color }} />}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500 mt-1">Dá para trocar depois na página Modos.</p>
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
