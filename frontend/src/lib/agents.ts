// The agents working for a conversation (backend agents.py): read again and again while one isn't finished.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { ToolUse } from "@/lib/types";

export type AgentStatus = "running" | "paused" | "waiting" | "done" | "failed" | "stopped";
export type Agent = {
  id: string; n: number; title: string; task: string; status: AgentStatus; why: string; closing: boolean; batch: string; files: string[]; changed: string[]; told: string[]; unread: number;
  waits: string[]; now: string; line: string; ask: ToolUse | null; spent?: { usd: number; tokens: number; guessed: boolean } | null; message_id?: string | null;
};
export const OPEN = new Set<AgentStatus>(["running", "paused", "waiting"]);

/** `again`: something happened that may have started one (her answer ended). */
export const useAgents = (sid: string | null, again: unknown): [Agent[], () => void] => {
  const [list, setList] = useState<{ sid: string | null; of: Agent[] }>({ sid: null, of: [] });
  const now = useRef(sid);
  now.current = sid;
  const load = useCallback(() => {
    if (!sid) return;
    api.get<Agent[]>(`/sessions/${sid}/agents`).then(({ data }) => {
      if (now.current === sid) setList((p) => (p.sid === sid && JSON.stringify(p.of) === JSON.stringify(data) ? p : { sid, of: data }));
    }).catch(() => {});
  }, [sid]);
  useEffect(() => { load(); }, [load, again]);
  const of = list.sid === sid ? list.of : NONE;
  const live = of.some((a) => OPEN.has(a.status));
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => { if (!document.hidden) load(); }, 1500);
    document.addEventListener("visibilitychange", load);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, [live, load]);
  return [of, load];
};
const NONE: Agent[] = [];
