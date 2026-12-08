// Fluid conversation (Beta, Configurações → Aparência): one chat, no Chat / Plan / Build tabs. What
// the user writes picks the action (backend/intent.py reads only their message): "vamos planejar",
// "pode construir", "desfaz isso". On by default; kept on this device only.
import { useEffect, useState } from "react";

const KEY = "lumna.fluid";
const EVENT = "lumna-fluid";

export const fluidOn = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
};

export const setFluid = (on: boolean) => {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* not remembered */
  }
  window.dispatchEvent(new Event(EVENT));
};

export const useFluid = (): boolean => {
  const [on, setOn] = useState(fluidOn);
  useEffect(() => {
    const sync = () => setOn(fluidOn());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return on;
};

export type IntentOption = { key: "plan" | "build" | "chat"; label: string; desc: string };
export type Intent = {
  intent: "chat" | "plan" | "build" | "plan_build" | "undo" | "continue" | "ask";
  action: string | null;
  plan_id?: string | null;
  build_id?: string;
  missing?: string[];
  question?: { text: string; options: IntentOption[] };
};
