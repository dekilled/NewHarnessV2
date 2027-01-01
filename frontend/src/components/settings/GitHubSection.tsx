import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { api, errMsg } from "@/lib/api";

// GitHub fills the form from the address; "All repositories" is the one thing it can't fill.
const NEW_TOKEN = "https://github.com/settings/personal-access-tokens/new?name=LUMNA&contents=write&administration=write&secrets=write&workflows=write&actions=write";
const NEEDS: [string, string][] = [
  ["Contents", "commits, enviar e trazer"], ["Workflows", "enviar o arquivo do build"], ["Actions", "acompanhar o build e baixar o APK"],
  ["Administration", "criar repositório"], ["Secrets", "criar a chave de assinatura"],
];
type Secret = { id: string; repo: string; name: string; created_at: string };
type Status = { connected: boolean; login: string; name: string };

export const GitHubSection = () => {
  const [st, setSt] = useState<Status | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [secrets, setSecrets] = useState<Secret[]>([]);
  const [seen, setSeen] = useState<Record<string, string>>({});
  const load = () => {
    api.get("/github/status").then(({ data }) => setSt(data));
    api.get<Secret[]>("/github/secrets").then(({ data }) => setSecrets(data)).catch(() => {});
  };
  const show = async (s: Secret) => {
    if (seen[s.id]) return setSeen(({ [s.id]: _, ...rest }) => rest);
    try {
      const { data } = await api.get<{ value: string }>(`/github/secrets/${s.id}`);
      setSeen((v) => ({ ...v, [s.id]: data.value }));
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const copy = (value: string) => navigator.clipboard.writeText(value).then(() => toast.success("Copiado"), () => toast.error("Não deu para copiar"));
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
        <div className="flex items-center gap-2 rounded-lg border border-ok-500/40 bg-ok-500/5 px-4 py-3 text-sm" data-testid="github-connected">
          <CheckCircle2 className="w-4 h-4 text-ok-400" /> Conectado como <b className="text-fg-strong">{st.login}</b>
          <Button data-testid="github-disconnect-btn" variant="ghost" onClick={disconnect} className="ml-auto text-danger-300 hover:bg-danger-900/30">Desconectar</Button>
        </div>
      ) : (
        <div className="text-sm text-fg-muted" data-testid="github-disconnected">Nenhuma conta conectada.</div>
      )}
      <div className="text-sm text-fg-muted leading-relaxed space-y-1">
        <p>Com um token, a Emma cria repositório, faz commit, envia, acompanha o build e traz o APK. O link já abre o formulário com as permissões, todas em <b className="text-fg">Read and write</b>:</p>
        <ul className="list-disc pl-5 text-[12.5px] text-fg-soft" data-testid="github-needs">{NEEDS.map(([name, why]) => <li key={name}><span className="font-mono text-xs">{name}</span>: {why}</li>)}</ul>
        <p>Em <b className="text-fg">Repository access</b>, escolha <b className="text-fg">All repositories</b>. Sem isso ela não consegue criar um repositório novo.</p>
        <a className="inline-flex items-center gap-1 min-h-9 text-brand-300 underline text-[13px]" href={NEW_TOKEN} target="_blank" rel="noreferrer" data-testid="github-new-token">
          Criar token no GitHub <ExternalLink className="w-3 h-3" />
        </a>
        <p className="text-xs text-fg-subtle">O token é criptografado no servidor e nunca aparece na tela, nos logs nem no .git/config. Hooks e scripts dos repositórios não são executados; enviar, criar repositório e criar segredo sempre pedem o seu OK.</p>
      </div>
      <Input data-testid="github-token-input" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={st?.connected ? "substituir token" : "github_pat_…"} />
      <Button data-testid="github-save-btn" disabled={busy || token.length < 20} onClick={save} className="bg-brand-500 hover:bg-brand-400 text-white">
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />} Salvar e validar
      </Button>
      {secrets.length > 0 && (
        <section className="space-y-2 pt-2" data-testid="github-secrets">
          <h3 className="text-sm font-semibold text-fg">Segredos que a Emma criou</h3>
          <p className="text-xs text-fg-subtle">Guarde a chave de assinatura: sem ela, uma versão nova do app não instala por cima da antiga. Faça também um backup com senha em Configurações → Backup. A Emma não vê esses valores.</p>
          {secrets.map((s) => (
            <div key={s.id} className="rounded-lg border border-line px-3 py-2 text-[12.5px]">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1"><b className="font-mono text-fg break-all">{s.name}</b><span className="block text-fg-subtle break-all">{s.repo}</span></span>
                <Button variant="ghost" size="sm" onClick={() => show(s)} data-testid={`github-secret-${s.name}`}>{seen[s.id] ? "Esconder" : "Ver"}</Button>
                {seen[s.id] && <Button variant="ghost" size="sm" onClick={() => copy(seen[s.id])}>Copiar</Button>}
              </div>
              {seen[s.id] && <code className="mt-1 block font-mono text-[12px] text-fg-soft break-all" data-testid="github-secret-value">{seen[s.id]}</code>}
            </div>
          ))}
        </section>
      )}
    </div>
  );
};
