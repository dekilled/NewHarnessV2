import { FormEvent, useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useAuth } from "@/context/AuthContext";
import { api, errMsg, setTokens } from "@/lib/api";
import { IN_ANDROID_APP, runNativeAction } from "@/lib/nativeApp";

const MIN = 8;

export const AccountSection = () => {
  const { user } = useAuth();
  const [f, setF] = useState({ current: "", next: "", confirm: "" });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const mismatch = !!f.confirm && f.next !== f.confirm;
  const valid = !!f.current && f.next.length >= MIN && f.next === f.confirm;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      const { data } = await api.post("/auth/change-password", { current: f.current, new: f.next });
      // This session keeps going with fresh tokens; every other one is signed out.
      setTokens(data.access_token, data.refresh_token);
      if (IN_ANDROID_APP) runNativeAction("password-changed");
      setF({ current: "", next: "", confirm: "" });
      toast.success("Senha alterada. Outros aparelhos/abas precisam entrar de novo.");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const type = show ? "text" : "password";
  return (
    <div className="space-y-6 max-w-md" data-testid="account-section">
      <div className="text-sm text-slate-400">Conectado como <span className="text-slate-200 font-mono">{user ? user.email : ""}</span></div>
      <form onSubmit={submit} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-100">Trocar senha</h3>
        <input type="text" name="username" autoComplete="username" value={user ? user.email : ""} readOnly hidden />
        <Input data-testid="account-current" type={type} autoComplete="current-password" placeholder="Senha atual" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
        <Input data-testid="account-new" type={type} autoComplete="new-password" placeholder={`Nova senha (mínimo ${MIN} caracteres)`} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
        <Input data-testid="account-confirm" type={type} autoComplete="new-password" placeholder="Confirme a nova senha" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })}
          className={mismatch ? "border-rose-500/70" : ""} />
        {mismatch && <div className="text-xs text-rose-300">As senhas não conferem</div>}
        {!!f.next && f.next.length < MIN && <div className="text-xs text-amber-300">Faltam {MIN - f.next.length} caracteres</div>}
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" onClick={() => setShow(!show)} className="text-slate-300" aria-label={show ? "Esconder senhas" : "Mostrar senhas"}>
            {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </Button>
          <Button data-testid="account-save" type="submit" disabled={!valid || busy} className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white">
            {busy && <Loader2 className="w-4 h-4 animate-spin mr-1" />} Trocar senha
          </Button>
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          Ao trocar, todas as outras sessões são encerradas.{IN_ANDROID_APP ? " A senha gerada na instalação (menu ⋮ → Ver login) deixa de valer." : ""}
        </p>
      </form>
    </div>
  );
};
