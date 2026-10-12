import { FormEvent, useState } from "react";
import { Fingerprint, Loader2, Lock, LockOpen } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { errMsg } from "@/lib/api";
import { biometricLogin, useBiometric } from "@/lib/biometric";
import { switchProfile, useProfile } from "@/lib/profile";

/** The padlock: the private profile (NSFW, backend nsfw_profile.py). Closed = the common profile
 *  (SFW); opening it asks for the fingerprint (Android app) or the password. Open = private; a tap
 *  closes it at once (someone arrived). The words stay neutral on purpose. */
export const ProfileButton = ({ className = "" }: { className?: string }) => {
  const profile = useProfile();
  const bio = useBiometric();
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  if (!profile) return null;
  const on = profile.nsfw;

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

  return (
    <>
      <button onClick={tap} data-testid="profile-btn" data-state={on ? "private" : "common"} aria-label={on ? "Fechar o perfil privado" : "Abrir o perfil privado"}
        title={on ? "Perfil privado (toque para fechar)" : "Perfil comum"}
        className={`grid place-items-center rounded-md transition-colors ${on ? "text-rose-300 hover:text-rose-200" : "text-slate-400 hover:text-slate-100"} ${className}`}>
        {on ? <LockOpen className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
      </button>
      <Dialog open={asking} onOpenChange={(o) => !busy && setAsking(o)}>
        <DialogContent className="bg-tone-panel border-slate-800 max-w-sm" data-testid="profile-unlock">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center gap-2"><Lock className="w-4 h-4" /> Perfil privado</DialogTitle>
            <DialogDescription className="text-slate-400 text-xs">Confirme que é você para abrir.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-3">
            <Input type="password" autoFocus placeholder="Senha" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="profile-unlock-password" />
            <div className="flex gap-2">
              {bio?.enrolled && (
                <Button type="button" variant="outline" disabled={busy} onClick={() => { setAsking(false); tap(); }} className="border-slate-700 text-slate-200" data-testid="profile-unlock-bio">
                  <Fingerprint className="w-4 h-4 mr-1.5" /> Digital
                </Button>
              )}
              <Button type="submit" disabled={busy || !password} className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white" data-testid="profile-unlock-submit">
                {busy && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />} Abrir
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};
