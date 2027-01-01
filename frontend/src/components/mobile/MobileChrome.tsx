import { createContext, useContext } from "react";

/** Lets the chat composer hide/show the mobile tab bar (MobileShell provides it; absent on desktop). */
export type MobileChrome = { navHidden: boolean; setNavHidden: (v: boolean) => void; handle: boolean };

export const MobileChromeContext = createContext<MobileChrome | null>(null);
export const useMobileChrome = () => useContext(MobileChromeContext);
