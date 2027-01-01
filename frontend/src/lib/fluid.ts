// Fluid conversation (Beta, Configurações → Aparência): one chat, no Chat / Plan / Build tabs. Talking
// and planning go together; what the user writes says when to build (backend/intent.py reads only
// their message): "constrói", "escreve o capítulo 1", "desfaz isso". On by default; this device only.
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

// The pen (Aparência → Caneta de construção): a button by the mic; armed, the next message is a build
// whatever the words. Training wheels: on by default, off once the words alone are enough.
const PEN_KEY = "lumna.pen";
export const penOn = (): boolean => {
  try {
    return localStorage.getItem(PEN_KEY) !== "0";
  } catch {
    return true;
  }
};
export const setPen = (on: boolean) => {
  try {
    localStorage.setItem(PEN_KEY, on ? "1" : "0");
  } catch {
    /* not remembered */
  }
  window.dispatchEvent(new Event(EVENT));
};
export const usePen = (): boolean => {
  const [on, setOn] = useState(penOn);
  useEffect(() => {
    const sync = () => setOn(penOn());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return on;
};

export type IntentOption = { key: "build" | "chat"; label: string; desc: string };
export type Intent = {
  intent: "chat" | "plan" | "build" | "plan_build" | "undo" | "continue" | "ask";
  action: string | null;
  plan_id?: string | null;
  build_id?: string;
  missing?: string[];
  question?: { text: string; options: IntentOption[] };
  /** A yes to her offer: the message whose offer is built (and what it was). */
  offer_of?: string;
  offer?: string;
};
