// Opens how she is (behind her photo) from anywhere: on the phone her panel (MobileShell), on the computer her dialog
// (EmmaProfile). Asked while neither is on screen, it waits for the next one.
import { useEffect, useRef } from "react";

export type EmmaPlace = "self" | "voice";
let asked: EmmaPlace | null = null;
let take: ((p: EmmaPlace) => void) | null = null;

export const askEmma = (p: EmmaPlace) => (take ? take(p) : void (asked = p));
export const useEmmaAsked = (f: (p: EmmaPlace) => void) => {
  const now = useRef(f);
  now.current = f;
  useEffect(() => {
    const mine = (p: EmmaPlace) => now.current(p);
    take = mine;
    if (asked) { const p = asked; asked = null; mine(p); }
    return () => { if (take === mine) take = null; };
  }, []);
};
