import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";

// SFW / NSFW (backend nsfw_profile.py). The server holds the current profile; the page keeps a copy
// here so the theme and the lists follow it. null = not known yet: everything looks SFW meanwhile,
// so the NSFW wallpaper never flashes on someone else's eyes.
export type ProfileState = { nsfw: boolean; on_start: boolean };

let state: ProfileState | null = null;
const listeners = new Set<() => void>();
const set = (s: ProfileState) => {
  state = s;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useProfile = () => useSyncExternalStore(subscribe, () => state);
/** True only when the NSFW profile is confirmed (unknown counts as SFW). */
export const useNsfw = () => !!useProfile()?.nsfw;

/** The app opened: SFW, unless "Abrir sempre no NSFW" is on. The assistant panel only reads it (it is
 *  not the app opening, and must not throw the open app out of NSFW). */
let booted = false;  // once per page load: moving between screens is not opening the app
export const bootProfile = async (readOnly = false) => {
  if (booted) readOnly = true;
  booted = true;
  const { data } = readOnly ? await api.get<ProfileState>("/profile") : await api.post<ProfileState>("/profile/boot");
  set(data);
  return data;
};

/** To NSFW needs the password (the fingerprint gives the saved one on the phone); to SFW is free. */
export const switchProfile = async (nsfw: boolean, password = "") => {
  const { data } = await api.post<ProfileState>("/profile", { nsfw, password });
  set(data);
  return data;
};

export const setOnStart = (on: boolean) => state && set({ ...state, on_start: on });
