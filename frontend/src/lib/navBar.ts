// How the phone's bottom bar leaves a conversation, one way or the other (Configurações → Aparência):
// "grip": he drags the grip over the message box; each conversation opens with the bar showing, or hidden when
// he turned that on. "keyboard": it goes while the keyboard is up and comes back with it closed.
// Kept on this device only.
import { useEffect, useState, useSyncExternalStore } from "react";

export type NavWay = "keyboard" | "grip";
const WAY = "lumna.navWay";
const START = "lumna.autoHideNav";  // (the key the option always had: who had it on keeps it on)
const read = (key: string) => {
  try { return localStorage.getItem(key); } catch { return null; }
};
const keep = (key: string, value: string) => {
  try { localStorage.setItem(key, value); } catch { /* kept until the app closes */ }
};
let way: NavWay = read(WAY) === "keyboard" ? "keyboard" : "grip";
let startHidden = read(START) === "1";
let hidden = startHidden;
const heard = new Set<() => void>();
const hear = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
const tell = () => heard.forEach((f) => f());

export const setNavWay = (to: NavWay) => { way = to; keep(WAY, to); tell(); };
export const useNavWay = () => useSyncExternalStore(hear, () => way);
export const hideNav = (on: boolean) => {
  if (on === hidden) return;
  hidden = on;
  tell();
};
export const setStartHidden = (on: boolean) => { startHidden = on; keep(START, on ? "1" : "0"); hidden = on; tell(); };
export const useStartHidden = () => useSyncExternalStore(hear, () => startHidden);
/** A conversation opened: the bar is as he set it to start. */
export const navAtStart = () => hideNav(startHidden);
export const useNavHidden = () => useSyncExternalStore(hear, () => hidden);

const writing = () => document.activeElement?.matches("textarea, input, [contenteditable='true']") ?? false;
const KEYBOARD = 140;  // px: the least a virtual keyboard takes; a suggestion strip or the browser's bar take less

/** The virtual keyboard is up for a text box. The Android back button closes it and leaves the focus
 *  where it was, so the screen's height tells, not the focus alone. */
export const useKeyboard = () => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const height = () => Math.min(window.innerHeight, window.visualViewport?.height ?? Infinity);
    let full = height();
    let width = window.innerWidth;
    const look = () => {
      if (window.innerWidth !== width) { width = window.innerWidth; full = height(); }  // turned on its side
      else if (!writing()) full = Math.max(full, height());
      else if (height() > full) full = height();
      setOpen(writing() && full - height() > KEYBOARD);
    };
    const later = () => window.setTimeout(look, 0);
    window.addEventListener("resize", look);
    window.visualViewport?.addEventListener("resize", look);
    document.addEventListener("focusin", later);
    document.addEventListener("focusout", later);
    return () => {
      window.removeEventListener("resize", look);
      window.visualViewport?.removeEventListener("resize", look);
      document.removeEventListener("focusin", later);
      document.removeEventListener("focusout", later);
    };
  }, []);
  return open;
};
