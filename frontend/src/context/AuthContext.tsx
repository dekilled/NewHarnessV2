import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { api, clearTokens, setTokens } from "@/lib/api";

export type User = { user_id: string; email: string; name: string; role: string; picture: string };

interface AuthCtx {
  user: User | null | false;
  setUser: (u: User | false) => void;
  login: (email: string, password: string, remember?: boolean) => Promise<void>;
  logout: () => Promise<void>;
}

export const LAST_EMAIL = "harness_last_email";

const Ctx = createContext<AuthCtx>(null as any);
export const useAuth = () => useContext(Ctx);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null | false>(null);

  const checkAuth = useCallback(async () => {
    try {
      const { data } = await api.get<User>("/auth/me");
      setUser(data);
    } catch {
      setUser(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  useEffect(() => {
    const onUnauth = () => setUser(false);
    window.addEventListener("harness:unauthorized", onUnauth);
    return () => window.removeEventListener("harness:unauthorized", onUnauth);
  }, []);

  const login = async (email: string, password: string, remember = true) => {
    const { data } = await api.post<User & { access_token: string; refresh_token: string }>("/auth/login", { email, password, remember });
    try { localStorage.setItem(LAST_EMAIL, email); } catch {}
    setTokens(data.access_token, data.refresh_token);
    setUser(data);
  };
  const logout = async () => {
    await api.post("/auth/logout").catch(() => {});
    clearTokens();
    setUser(false);
  };

  return <Ctx.Provider value={{ user, setUser, login, logout }}>{children}</Ctx.Provider>;
};
