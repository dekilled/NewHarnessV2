// Puts a text in the chat's message box from anywhere (a reminder → "Levar pro chat"): the chat fills
// the box and focuses it; on the phone the shell also goes to the Chat tab.
export const SEED_EVENT = "lumna:seed";

// Kept until a chat takes it: on the phone the Chat tab mounts only after the tap that seeded it.
let pending: string | null = null;

export const seedChat = (text: string) => {
  pending = text;
  window.dispatchEvent(new CustomEvent<string>(SEED_EVENT, { detail: text }));
};

/** The seeded text no chat has taken yet (a chat calls it when it mounts). */
export const takeSeed = (): string | null => {
  const t = pending;
  pending = null;
  return t;
};

export const onSeedChat = (f: (text: string) => void) => {
  const on = (e: Event) => f((e as CustomEvent<string>).detail);
  window.addEventListener(SEED_EVENT, on);
  return () => window.removeEventListener(SEED_EVENT, on);
};
