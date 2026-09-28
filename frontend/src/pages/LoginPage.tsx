import { FormEvent, useState } from "react";
import { Navigate } from "react-router-dom";
import { Loader2, LockKeyhole } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { errMsg } from "@/lib/api";

const googleLogin = () => {
  // REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
  const redirectUrl = window.location.origin + "/";
  window.location.href = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;
};

export default function LoginPage() {
  const { user, login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(email, password);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grain min-h-screen bg-[#0b0f19] text-slate-200 flex items-center" data-testid="login-page">
      <div className="relative z-10 w-full max-w-5xl mx-auto px-8 grid md:grid-cols-2 gap-16 items-center">
        <div className="rise">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md grid place-items-center border border-slate-700 bg-slate-900" style={{ boxShadow: "0 0 24px #818cf833" }}>
              <div className="w-3 h-3 rotate-45 bg-indigo-400" />
            </div>
            <span className="font-display font-bold text-lg tracking-tight">harness</span>
          </div>
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight mt-10 leading-[1.05]">
            Seu cockpit<br />de AI<span className="text-indigo-400">.</span>
          </h1>
          <p className="text-sm text-slate-400 mt-5 max-w-sm leading-relaxed">
            Acesso de usuário único. A AI planeja e propõe; nada é aplicado sem sua aprovação.
          </p>
        </div>
        <form onSubmit={submit} className="rise border border-slate-800 bg-[#0f1524]/80 backdrop-blur rounded-xl p-8 space-y-4" style={{ animationDelay: "80ms" }} data-testid="login-form">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-slate-500">
            <LockKeyhole className="w-3.5 h-3.5" /> Entrar
          </div>
          <input data-testid="login-email-input" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email"
            className="w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2.5 text-sm focus:outline-none focus:border-indigo-500 transition-colors" />
          <input data-testid="login-password-input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="senha"
            className="w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2.5 text-sm focus:outline-none focus:border-indigo-500 transition-colors" />
          {error && <div className="text-xs text-rose-300" data-testid="login-error">{error}</div>}
          <button data-testid="login-submit-btn" disabled={busy} className="w-full inline-flex justify-center items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white font-medium rounded-md py-2.5 text-sm transition-colors active:scale-[0.99] disabled:opacity-60">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} Entrar
          </button>
          <div className="flex items-center gap-3 text-[11px] text-slate-600"><div className="flex-1 h-px bg-slate-800" /> ou <div className="flex-1 h-px bg-slate-800" /></div>
          <button type="button" data-testid="login-google-btn" onClick={googleLogin} className="w-full inline-flex justify-center items-center gap-2 border border-slate-700 hover:border-slate-500 hover:bg-slate-900 rounded-md py-2.5 text-sm transition-colors">
            <svg viewBox="0 0 24 24" className="w-4 h-4"><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 3 14.7 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.2-.2-1.7H12z" /></svg>
            Entrar com Google
          </button>
        </form>
      </div>
    </div>
  );
}
