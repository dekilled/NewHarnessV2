// What she is doing in the conversation on screen, for whoever shows it (the phone's header and panel).
// The chat reports it from what the server said; nothing here is read from her words.
import { useSyncExternalStore } from "react";
import type { EmmaState } from "@/components/common/EmmaAvatar";

export type EmmaNow = { state: EmmaState; label: string };
let now: EmmaNow | null = null;  // null: no conversation on screen
const subs = new Set<() => void>();

export const setEmmaNow = (n: EmmaNow | null) => {
  if (n?.state === now?.state && n?.label === now?.label) return;
  now = n;
  subs.forEach((f) => f());
};
export const useEmmaNow = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => now);
