// Phone: whether the tab bar starts hidden whenever the Chat is shown (Configurações → Aparência).
// Kept on this device only; a blocked storage just means the bar shows as before.
const KEY = "lumna.autoHideNav";

export const autoHideNav = (): boolean => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

export const setAutoHideNav = (on: boolean) => {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* not remembered */
  }
};
