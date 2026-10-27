import { FormEvent, useState } from "react";
import { Eye, EyeOff, Fingerprint, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useAuth } from "@/context/AuthContext";
import { api, errMsg, setTokens } from "@/lib/api";
import { DESKTOP, IN_ANDROID_APP, runNativeAction } from "@/lib/nativeApp";
import { clearBiometric, enrollBiometric, offerBiometric, useBiometric } from "@/lib/biometric";
import { KeepAliveSettings } from "./KeepAliveSettings";
import { Switch } from "@/components/ui/switch";
import { setOnStart, useProfile } from "@/lib/profile";
import { UpdateSection } from "./UpdateSection";
import { ApiTokensSection } from "./ApiTokensSection";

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
      if (IN_ANDROID_APP) {
        // The app forgets the fingerprint login (it held the old password) and offers it again.
        runNativeAction("password-changed");
        if (user) offerBiometric({ email: user.email, password: f.next });
      }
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
      <ApiTokensSection />
      {IN_ANDROID_APP && <BiometricSettings />}
      <PrivateOnStart />
      {IN_ANDROID_APP && <KeepAliveSettings />}
      {(IN_ANDROID_APP || DESKTOP) && <UpdateSection />}
    </div>
  );
};

/** "Abrir sempre no perfil privado": only shown inside the private profile (nothing to see in SFW). */
const PrivateOnStart = () => {
  const profile = useProfile();
  const [busy, setBusy] = useState(false);
  if (!profile?.nsfw) return null;
  const flip = async (on: boolean) => {
    setBusy(true);
    try {
      await api.put("/settings", { nsfw_on_start: on });
      setOnStart(on);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2 border-t border-slate-800 pt-6" data-testid="account-private-on-start">
      <label className="flex items-center gap-3 cursor-pointer">
        <span className="flex-1">
          <span className="block font-display text-base font-semibold text-slate-100">Abrir sempre no perfil privado</span>
          <span className="block text-xs text-slate-500 mt-0.5">Desligado (padrão), o LUMNA abre no perfil comum toda vez e pede a digital ou a senha para entrar no privado.</span>
        </span>
        <Switch checked={profile.on_start} disabled={busy} onCheckedChange={flip} data-testid="account-private-on-start-switch" />
      </label>
    </div>
  );
};

/** Android app only: turn "Entrar com digital" on (confirming the password) or off. */
const BiometricSettings = () => {
  const bio = useBiometric();
  const { user } = useAuth();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  if (!bio || !user) return null;

  const enable = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      // Checks the password (a wrong one must not be saved behind the fingerprint).
      const { data } = await api.post("/auth/login", { email: user.email, password, remember: true });
      setTokens(data.access_token, data.refresh_token);
      enrollBiometric({ email: user.email, password });
      setPassword("");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-slate-800 pt-6" data-testid="account-biometric">
      <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2"><Fingerprint className="w-4 h-4 text-indigo-300" /> Entrar com digital</h3>
      {!bio.supported ? (
        <p className="text-xs text-slate-500">Este aparelho não tem uma digital cadastrada (Android 11 ou mais novo).</p>
      ) : bio.enrolled ? (
        <div className="flex items-center gap-3">
          <span className="text-sm text-emerald-300 flex-1" data-testid="account-biometric-on">Ativada neste aparelho</span>
          <Button data-testid="account-biometric-off" variant="ghost" onClick={clearBiometric} className="text-rose-300 hover:text-rose-200">Desativar</Button>
        </div>
      ) : (
        <form onSubmit={enable} className="flex items-center gap-2">
          <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
          <Input data-testid="account-biometric-password" type="password" autoComplete="current-password" placeholder="Confirme sua senha" value={password} onChange={(e) => setPassword(e.target.value)} />
          <Button data-testid="account-biometric-on-btn" type="submit" disabled={!password || busy} className="bg-indigo-600 hover:bg-indigo-500 text-white shrink-0">
            {busy && <Loader2 className="w-4 h-4 animate-spin mr-1" />} Ativar
          </Button>
        </form>
      )}
      <p className="text-xs text-slate-500 leading-relaxed">A senha fica cifrada neste aparelho e só a sua digital a libera. Trocar a senha ou cadastrar outra digital no celular desativa.</p>
    </div>
  );
};
