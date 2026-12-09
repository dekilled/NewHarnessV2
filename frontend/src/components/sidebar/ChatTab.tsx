// Sidebar → Chat: the conversations where you are (chat livre or the open project): a new one,
// the favorites on top, then the history by day.
import { Plus, Star, Trash2 } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";
import { MODES } from "@/lib/modes";
import type { Session } from "@/lib/types";

const day = (iso: string) => {
  const d = new Date(iso), now = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86400000);
  return diff <= 0 ? "Hoje" : diff === 1 ? "Ontem" : diff < 7 ? "Esta semana" : "Antes";
};

export const SessionRow = ({ s }: { s: Session }) => {
  const { activeSessionId, setActiveSessionId, refreshSessions, setMode, activeProject } = useApp();
  const on = activeSessionId === s.id;
  const open = () => {
    setActiveSessionId(s.id);
    const m = MODES[s.mode] || MODES.chat;
    if (!m.requiresProject || activeProject) setMode(s.mode, s.mode_id);
  };
  const pin = async () => {
    await api.patch(`/sessions/${s.id}`, { pinned: !s.pinned });
    refreshSessions();
  };
  const remove = async () => {
    if (!window.confirm(`Apagar a conversa "${s.title}"?`)) return;
    await api.delete(`/sessions/${s.id}`);
    if (on) setActiveSessionId(null);
    refreshSessions();
  };
  return (
    <div className={`group flex items-center gap-1 rounded-lg px-2 h-9 text-[13px] transition-colors ${on ? "bg-surface-raised/80 text-fg-strong" : "text-fg-muted hover:bg-surface-raised/40 hover:text-fg"}`}>
      <button onClick={open} className="flex-1 min-w-0 text-left truncate" data-testid={`session-item-${s.id}`}>{s.title}</button>
      <button onClick={pin} aria-label={s.pinned ? "Tirar dos favoritos" : "Favoritar"} data-testid={`session-pin-${s.id}`}
        className={`w-6 h-6 grid place-items-center rounded shrink-0 ${s.pinned ? "text-warn-300" : "text-fg-faint opacity-0 group-hover:opacity-100 hover:text-warn-300"}`}>
        <Star className={`w-3.5 h-3.5 ${s.pinned ? "fill-current" : ""}`} />
      </button>
      <button onClick={remove} aria-label="Apagar" data-testid={`session-delete-${s.id}`} className="w-6 h-6 grid place-items-center rounded shrink-0 text-fg-faint opacity-0 group-hover:opacity-100 hover:text-danger-300">
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export const NewChatButton = ({ label = "Nova conversa" }: { label?: string }) => {
  const { setActiveSessionId } = useApp();
  return (
    <button onClick={() => setActiveSessionId(null)} data-testid="new-session-btn"
      className="w-full flex items-center justify-center gap-2 h-10 rounded-xl border border-brand-500/35 bg-brand-500/10 text-brand-200 text-[13px] hover:bg-brand-500/15 transition-colors">
      <Plus className="w-4 h-4" /> {label}
    </button>
  );
};

const Group = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="space-y-0.5">
    <div className="px-2 pt-3 pb-1 text-[10.5px] uppercase tracking-[0.14em] text-fg-subtle">{label}</div>
    {children}
  </div>
);

export const ChatTab = () => {
  const { sessions, activeProject } = useApp();
  const pinned = sessions.filter((s) => s.pinned);
  const rest = sessions.filter((s) => !s.pinned);
  const groups: [string, Session[]][] = [];
  for (const s of rest) {
    const g = day(s.updated_at);
    const last = groups[groups.length - 1];
    if (last && last[0] === g) last[1].push(s);
    else groups.push([g, [s]]);
  }
  return (
    <div className="p-3 space-y-1" data-testid="sidebar-chat-tab">
      <NewChatButton />
      <p className="px-2 pt-2 text-[11.5px] text-fg-subtle truncate">{activeProject ? `Em ${activeProject.name}` : "Chat livre"}</p>
      {!!pinned.length && <Group label="Favoritas">{pinned.map((s) => <SessionRow key={s.id} s={s} />)}</Group>}
      {groups.map(([g, list]) => <Group key={g} label={g}>{list.map((s) => <SessionRow key={s.id} s={s} />)}</Group>)}
      {!sessions.length && <p className="px-2 py-3 text-xs text-fg-subtle">Nenhuma conversa ainda.</p>}
    </div>
  );
};
