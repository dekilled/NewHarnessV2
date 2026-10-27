import { FormEvent, useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, Loader2, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { api, errMsg } from "@/lib/api";

// Configurações → Conta → Tokens de API: a long-lived key for apps that can't type a password (the LUMNA OS panel, scripts).
type ApiToken = { id: string; name: string; preview: string; created_at: string | null; last_used_at: string | null };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "nunca");

export const ApiTokensSection = () => {
  const [tokens, setTokens] = useState<ApiToken[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(() => api.get("/auth/tokens").then(({ data }) => setTokens(data)).catch((e) => toast.error(errMsg(e))), []);
  useEffect(() => {
    load();
  }, [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const { data } = await api.post("/auth/tokens", { name });
      setFresh({ name: data.name, token: data.token });
      setCopied(false);
      setName("");
      await load();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!fresh) return;
    try {
      await navigator.clipboard.writeText(fresh.token);
      setCopied(true);
    } catch {
      toast.error("Não consegui copiar: selecione o token e copie à mão");
    }
  };

  const revoke = async (t: ApiToken) => {
    try {
      await api.delete(`/auth/tokens/${t.id}`);
      toast.success(`Token "${t.name}" revogado`);
      setConfirming(null);
      await load();
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  return (
    <div className="space-y-3 border-t border-slate-800 pt-6" data-testid="account-tokens">
      <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2"><KeyRound className="w-4 h-4 text-indigo-300" /> Tokens de API</h3>
      <p className="text-xs text-slate-500 leading-relaxed">
        Para o LUMNA OS e outros apps entrarem aqui sem e-mail e senha: eles usam o endereço deste servidor e um token. Cada app tem o seu, e dá para revogar um a qualquer hora.
      </p>
      {fresh && (
        <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 space-y-2" data-testid="account-token-fresh">
          <div className="text-sm text-emerald-200">Token "{fresh.name}" criado. Copie agora: ele não aparece de novo.</div>
          <div className="flex items-center gap-2">
            <code className="flex-1 min-w-0 break-all rounded bg-slate-900 px-2 py-1.5 text-xs text-slate-100 select-all" data-testid="account-token-value">{fresh.token}</code>
            <Button type="button" variant="ghost" onClick={copy} className="text-slate-200 shrink-0" aria-label="Copiar o token">
              {copied ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
            </Button>
          </div>
          <Button type="button" variant="ghost" onClick={() => setFresh(null)} className="text-slate-400 h-7 px-2 text-xs">Já guardei</Button>
        </div>
      )}
      <form onSubmit={create} className="flex items-center gap-2">
        <Input data-testid="account-token-name" placeholder="Nome do token (ex.: LUMNA OS)" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <Button data-testid="account-token-create" type="submit" disabled={!name.trim() || busy} className="bg-indigo-600 hover:bg-indigo-500 text-white shrink-0">
          {busy && <Loader2 className="w-4 h-4 animate-spin mr-1" />} Criar token
        </Button>
      </form>
      {tokens && tokens.length === 0 && <p className="text-xs text-slate-500">Nenhum token ainda.</p>}
      <ul className="space-y-1.5">
        {tokens?.map((t) => (
          <li key={t.id} data-testid={`account-token-${t.id}`} className="flex items-center gap-3 rounded-md border border-slate-800 px-3 py-2">
            <div className="flex-1 min-w-0">
              <div className="text-sm text-slate-100 truncate">{t.name}</div>
              <div className="text-xs text-slate-500 font-mono truncate">{t.preview} · criado {when(t.created_at)} · usado {when(t.last_used_at)}</div>
            </div>
            {confirming === t.id ? (
              <>
                <Button type="button" variant="ghost" onClick={() => setConfirming(null)} className="text-slate-400 h-8 px-2 text-xs">Cancelar</Button>
                <Button type="button" onClick={() => revoke(t)} className="bg-rose-600 hover:bg-rose-500 text-white h-8 px-3 text-xs">Revogar</Button>
              </>
            ) : (
              <Button type="button" variant="ghost" onClick={() => setConfirming(t.id)} className="text-rose-300 hover:text-rose-200 h-8 px-2" aria-label={`Revogar ${t.name}`}>
                <Trash2 className="w-4 h-4" />
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};
