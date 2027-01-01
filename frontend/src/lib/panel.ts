// The data behind her photo (backend panel.py).
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Action, Artifact, ToolUse } from "@/lib/types";

export type Place = { session_id: string; session: string; project_id: string | null; project: string };
export type Act = Place & { id: string; message_id: string; at: string; title: string; detail: string; state: "ok" | "bad" | "no" | "held" };
export type Asked = Place & { at: string | null; allowed?: boolean } & ({ kind: "tool"; tool: ToolUse } | { kind: "action"; action: Action });
export type Kept = Place & Artifact & { at: string };
export type Talk = { id: string; title: string; updated_at: string; project_id: string | null };
export type Home = { projects: Record<string, { last: Talk; count: number }>; last: Talk | null };
export type Spot = { session_id: string; project_id: string | null };
export type Pulse = { waiting: Spot[]; working: Spot[] };

export const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(new Date(iso))) / 86400000);
  return m < 1 ? "agora" : m < 60 ? `há ${m} min` : days === 0 ? `há ${Math.round(m / 60)} h` : days === 1 ? "ontem" : days < 7 ? `há ${days} dias` : new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
};

/** Something of the panel, read again whenever `again` changes. null: still loading. */
export const usePanel = <T,>(what: string, params: Record<string, string | undefined>, again: unknown): [T | null, () => void] => {
  const [data, setData] = useState<T | null>(null);
  const key = JSON.stringify(params);
  const load = useCallback(() => {
    api.get<T>(`/panel/${what}`, { params: JSON.parse(key) }).then(({ data }) => setData(data)).catch(() => {});
  }, [what, key]);
  useEffect(() => { setData(null); }, [load]);
  useEffect(() => { load(); }, [load, again]);
  return [data, load];
};

const NONE: Pulse = { waiting: [], working: [] };
/** What she does anywhere, for the badges and her photo outside a conversation. Quiet while the screen is off. */
export const usePulse = (again: unknown): Pulse => {
  const [pulse, setPulse] = useState(NONE);
  useEffect(() => {
    const load = () => { if (!document.hidden) api.get<Pulse>("/panel/pulse").then(({ data }) => setPulse((p) => (JSON.stringify(p) === JSON.stringify(data) ? p : data))).catch(() => {}); };
    load();
    const t = setInterval(load, 8000);
    document.addEventListener("visibilitychange", load);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, [again]);
  return pulse;
};
