import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { api, errMsg } from "@/lib/api";

type Status = { connected: boolean; login: string; name: string };

export const GitHubSection = () => {
  const [st, setSt] = useState<Status | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => api.get("/github/status").then(({ data }) => setSt(data));
  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put("/github/token", { token });
      toast.success(`Conectado como ${data.login}`);
      setToken("");
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const disconnect = async () => {
    await api.delete("/github/token");
    toast.success("GitHub desconectado");
    load();
  };

  return (
    <div className="space-y-4 max-w-xl" data-testid="github-section">
      {st?.connected ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/5 px-4 py-3 text-sm" data-testid="github-connected">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Conectado como <b className="text-slate-100">{st.login}</b>
          <Button data-testid="github-disconnect-btn" variant="ghost" onClick={disconnect} className="ml-auto text-rose-300 hover:bg-rose-900/30">Desconectar</Button>
        </div>
      ) : (
        <div className="text-sm text-slate-400" data-testid="github-disconnected">Nenhuma conta conectada.</div>
      )}
      <div className="text-sm text-slate-400 leading-relaxed space-y-1">
        <p>Crie um <b className="text-slate-200">token fine-grained</b> limitado aos repositórios desejados, com permissões:</p>
        <ul className="list-disc pl-5 text-xs font-mono text-slate-300"><li>Contents: Read and write</li><li>Metadata: Read-only</li></ul>
        <a className="inline-flex items-center gap-1 text-indigo-300 underline text-xs" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
          Criar token no GitHub <ExternalLink className="w-3 h-3" />
        </a>
        <p className="text-xs text-slate-500">O token é criptografado no servidor e nunca aparece na tela, nos logs nem no .git/config. Hooks e scripts dos repositórios não são executados; todo push passa pela aprovação.</p>
      </div>
      <Input data-testid="github-token-input" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={st?.connected ? "substituir token" : "github_pat_…"} />
      <Button data-testid="github-save-btn" disabled={busy || token.length < 20} onClick={save} className="bg-indigo-600 hover:bg-indigo-500 text-white">
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />} Salvar e validar
      </Button>
    </div>
  );
};
