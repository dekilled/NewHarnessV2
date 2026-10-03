import { useEffect } from "react";
import { useApp } from "@/context/AppContext";

const OPEN_KEY = "lumna.open-session"; // written by the assistant panel ("Continuar no app")

/** The app came to the front after "Continuar no app" in the assistant panel: open that conversation. */
export const useOpenFromAssistant = () => {
  const { setActiveProjectId, setActiveSessionId, refreshSessions } = useApp();
  useEffect(() => {
    const check = () => {
      let id: string | null = null;
      try {
        id = localStorage.getItem(OPEN_KEY);
        if (id) localStorage.removeItem(OPEN_KEY);
      } catch {
        return;
      }
      if (!id) return;
      setActiveProjectId(null); // panel conversations are in "chat livre"
      setActiveSessionId(id);
      refreshSessions();
    };
    check();
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
    };
  }, [setActiveProjectId, setActiveSessionId, refreshSessions]);
};
