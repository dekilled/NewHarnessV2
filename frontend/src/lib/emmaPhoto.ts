import { useSyncExternalStore } from "react";

// Emma's photo. Default: public/emma.webp. One picked in Ajustes → Personalidade is kept in the
// settings (small data URL) and mirrored here, so the overlay and the voice page have it at once.
const KEY = "lumna-emma-photo";
const DEFAULT = `${process.env.PUBLIC_URL || ""}/emma.webp`;
let current = "";
try { current = localStorage.getItem(KEY) || ""; } catch { /* no storage: the default photo */ }
const subs = new Set<() => void>();

export const setEmmaPhoto = (data: string) => {
  if (data === current) return;
  current = data;
  try { data ? localStorage.setItem(KEY, data) : localStorage.removeItem(KEY); } catch { /* only this page then */ }
  subs.forEach((f) => f());
};

export const useEmmaPhoto = () =>
  useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => current) || DEFAULT;

/** A picked image → a square 512 px JPEG data URL (centred; a portrait keeps its upper part, where the face is). */
export const squarePhoto = async (file: File): Promise<string> => {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    c.getContext("2d")!.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) * 0.2, side, side, 0, 0, 512, 512);
    return c.toDataURL("image/jpeg", 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
};
