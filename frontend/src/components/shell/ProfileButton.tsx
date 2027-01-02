import { FormEvent, useState } from "react";
import { Fingerprint, Loader2, Lock, LockOpen } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { errMsg } from "@/lib/api";
import { biometricLogin, useBiometric } from "@/lib/biometric";
import { switchProfile, useProfile } from "@/lib/profile";

/** The private profile (NSFW, backend nsfw_profile.py) and the common one (SFW): opening it asks for the fingerprint
 *  (Android app) or the password; closing is one tap (someone arrived). The words stay neutral on purpose. */
const useProfileLock = () => {
  const profile = useProfile();
  const bio = useBiometric();
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const on = !!profile?.nsfw;

  const enter = async (pw: string) => {
    setBusy(true);
    try {
      await switchProfile(true, pw);
      setAsking(false);
      setPassword("");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const tap = async () => {
    if (on) {
      try {
        await switchProfile(false);
      } catch (e) {
        toast.error(errMsg(e));
      }
      return;
    }
    if (bio?.enrolled) {
      try {
        const login = await biometricLogin();
        if (login) return void enter(login.password);
      } catch (e) {
        toast.error(errMsg(e));
      }
    }
    setAsking(true);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (password) enter(password);
  };

  const dialog = (
  <Dialog open={asking} onOpenChange={(o) => !busy && setAsking(o)}>
    <DialogContent className="bg-tone-panel border-line max-w-sm" data-testid="profile-unlock">
      <DialogHeader>
        <DialogTitle className="font-display flex items-center gap-2"><Lock className="w-4 h-4" /> Perfil privado</DialogTitle>
        <DialogDescription className="text-fg-muted text-xs">Confirme que é você para abrir.</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-3">
        <Input type="password" autoFocus placeholder="Senha" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="profile-unlock-password" />
        <div className="flex gap-2">
          {bio?.enrolled && (
            <Button type="button" variant="outline" disabled={busy} onClick={() => { setAsking(false); tap(); }} className="border-line-strong text-fg" data-testid="profile-unlock-bio">
              <Fingerprint className="w-4 h-4 mr-1.5" /> Digital
            </Button>
          )}
          <Button type="submit" disabled={busy || !password} className="flex-1 bg-brand-500 hover:bg-brand-400 text-white" data-testid="profile-unlock-submit">
            {busy && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />} Abrir
          </Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
  );
  return { known: !!profile, on, tap, busy, dialog };
};

/** The padlock: closed, the common profile; open, the private one. */
export const ProfileButton = ({ className = "" }: { className?: string }) => {
  const { known, on, tap, dialog } = useProfileLock();
  if (!known) return null;
  return (
    <>
      <button onClick={tap} data-testid="profile-btn" data-state={on ? "private" : "common"} aria-label={on ? "Fechar o perfil privado" : "Abrir o perfil privado"}
        title={on ? "Perfil privado (toque para fechar)" : "Perfil comum"}
        className={`grid place-items-center rounded-md transition-colors ${on ? "text-danger-300 hover:text-danger-200" : "text-fg-muted hover:text-fg-strong"} ${className}`}>
        {on ? <LockOpen className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
      </button>
      {dialog}
    </>
  );
};

/** The same lock as a switch, behind her photo. `phone`: a row of her panel. */
export const PrivateSwitch = ({ phone, className = "" }: { phone?: boolean; className?: string }) => {
  const { known, on, tap, busy, dialog } = useProfileLock();
  if (!known) return null;
  const about = on ? "Aberto. Um toque fecha na hora." : "Fechado. Abre com a digital ou a senha.";
  return (
    <>
      {phone ? (
        <button className="lm-rw" role="switch" aria-checked={on} disabled={busy} onClick={tap} data-testid="self-private">
          {on ? <LockOpen strokeWidth={1.9} /> : <Lock strokeWidth={1.9} />}<span className="m"><b>Perfil privado</b><small>{about}</small></span><i className={`lm-sw ${on ? "on" : ""}`} />
        </button>
      ) : (
        <label className={`flex items-center gap-3 cursor-pointer ${className}`} data-testid="self-private">
          <span className="flex-1"><span className="block text-sm text-fg-strong">Perfil privado</span><span className="block text-[13px] text-fg-muted">{about}</span></span>
          <Switch checked={on} disabled={busy} onCheckedChange={tap} aria-label="Perfil privado" />
        </label>
      )}
      {dialog}
    </>
  );
};
