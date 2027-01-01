import { useEffect, useRef } from "react";

// The phone's back button closes what is open on top. One entry in the page's history stands for everything open
// (not one each): closing two things and opening another in the same tap would otherwise step on each other.
type Over = { close: () => void };
const open: Over[] = [];
let armed = false;
const here = () => !!window.history.state?.over;

const settle = () => {
  if (open.length && !armed) {
    window.history.pushState({ ...window.history.state, over: 1 }, "");
    armed = true;
  } else if (!open.length && armed) {
    armed = false;
    if (here()) window.history.back();
  }
};
let timer = 0;
const later = () => {
  window.clearTimeout(timer);
  timer = window.setTimeout(settle, 60);
};
window.addEventListener("popstate", () => {
  if (!armed || here()) return;
  armed = false;
  open[open.length - 1]?.close();
  later();
});

export const useBackCloses = (isOpen: boolean, onClose: () => void) => {
  const closing = useRef(onClose);
  closing.current = onClose;
  useEffect(() => {
    if (!isOpen) return;
    const me: Over = { close: () => closing.current() };
    open.push(me);
    later();
    return () => {
      open.splice(open.indexOf(me), 1);
      later();
    };
  }, [isOpen]);
};
