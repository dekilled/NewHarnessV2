import { FormEvent, useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { Fingerprint, Loader2, LockKeyhole } from "lucide-react";
import { biometricLogin, clearBiometric, offerBiometric, useBiometric } from "@/lib/biometric";
import { LAST_EMAIL, useAuth } from "@/context/AuthContext";
import { IN_ANDROID_APP, runNativeAction } from "@/lib/nativeApp";
import { Crystal, Wordmark } from "@/components/common/Brand";
import { errMsg } from "@/lib/api";

export default function LoginPage() {
  const { user, login } = useAuth();
  // The last email used (or the app's admin account inside the Android app) comes prefilled.
  const [email, setEmail] = useState(() => { try { return localStorage.getItem(LAST_EMAIL) || (IN_ANDROID_APP ? "admin@harness.app" : ""); } catch { return ""; } });
  const [remember, setRemember] = useState(true);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const bio = useBiometric();

  const withFingerprint = useCallback(async () => {
    setError("");
    try {
      const saved = await biometricLogin();
      if (!saved) return; // "Usar senha"
      setBusy(true);
      await login(saved.email, saved.password, true);
    } catch (err: any) {
      if (err?.response?.status === 401) {
        // The password changed since the fingerprint was enabled: forget the stale one.
        clearBiometric();
        setError("A senha mudou desde que a digital foi ativada. Entre com a senha para ativar de novo.");
      } else {
        setError(errMsg(err));
      }
    } finally {
      setBusy(false);
    }
  }, [login]);

  // Opening the app goes straight to the fingerprint, once (not again after signing out).
  useEffect(() => {
    if (!bio?.enrolled) return;
    try {
      if (sessionStorage.getItem("lumna.bio.auto")) return;
      sessionStorage.setItem("lumna.bio.auto", "1");
    } catch {
      return;
    }
    withFingerprint();
  }, [bio?.enrolled, withFingerprint]);

  if (user) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(email.trim(), password, remember);
      if (bio?.supported && !bio.enrolled) offerBiometric({ email: email.trim(), password });
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grain min-h-screen bg-tone-app text-fg flex items-center" data-testid="login-page">
      <div className="relative z-10 w-full max-w-5xl mx-auto px-8 grid md:grid-cols-2 gap-16 items-center">
        <div className="rise">
          <div className="flex items-center gap-2.5">
            <Crystal size={40} />
            <Wordmark className="text-lg text-fg-strong" />
          </div>
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight mt-10 leading-[1.05]">
            Seu cockpit<br />de AI<span className="text-brand-400">.</span>
          </h1>
          <p className="text-sm text-fg-muted mt-5 max-w-sm leading-relaxed">
            Acesso de usuário único. A AI planeja e propõe; nada é aplicado sem sua aprovação.
          </p>
        </div>
        <form onSubmit={submit} className="rise border border-line bg-tone-panel/80 backdrop-blur rounded-xl p-8 space-y-4" style={{ animationDelay: "80ms" }} data-testid="login-form">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
            <LockKeyhole className="w-3.5 h-3.5" /> Entrar
          </div>
          <input data-testid="login-email-input" type="email" name="username" autoComplete="username" required autoFocus={!email} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email"
            className="w-full bg-surface-sunken border border-line rounded-md px-3 py-2.5 text-sm focus:outline-none focus:border-brand-500 transition-colors" />
          <input data-testid="login-password-input" type="password" name="password" autoComplete="current-password" required autoFocus={!!email} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="senha"
            className="w-full bg-surface-sunken border border-line rounded-md px-3 py-2.5 text-sm focus:outline-none focus:border-brand-500 transition-colors" />
          <label className="flex items-center gap-2 text-xs text-fg-muted select-none cursor-pointer">
            <input data-testid="login-remember" type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="w-4 h-4 accent-brand-500" />
            Manter conectado neste aparelho (180 dias)
          </label>
          {error && <div className="text-xs text-danger-300" data-testid="login-error">{error}</div>}
          <button data-testid="login-submit-btn" disabled={busy} className="w-full inline-flex justify-center items-center gap-2 bg-brand-500 hover:bg-brand-400 text-white font-medium rounded-md py-2.5 text-sm transition-colors active:scale-[0.99] disabled:opacity-60">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} Entrar
          </button>
          {bio?.enrolled && (
            <button type="button" data-testid="login-bio-btn" onClick={withFingerprint} disabled={busy}
              className="w-full inline-flex justify-center items-center gap-2 border border-brand-500/40 text-brand-200 hover:bg-brand-400/10 rounded-md py-2.5 text-sm transition-colors disabled:opacity-60">
              <Fingerprint className="w-4 h-4" /> Entrar com digital
            </button>
          )}
          {IN_ANDROID_APP && (
            <button type="button" data-testid="login-forgot-btn" onClick={() => runNativeAction("reset-password")}
              className="w-full text-center text-xs text-fg-muted hover:text-fg py-1">
              Esqueci a senha
            </button>
          )}
          {!IN_ANDROID_APP && <p className="text-[11px] text-fg-subtle text-center">Esqueceu a senha? No servidor: <code className="font-mono">python backend/reset_password.py</code></p>}
        </form>
      </div>
    </div>
  );
}
