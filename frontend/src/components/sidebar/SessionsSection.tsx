import { Plus, Trash2 } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { Section } from "@/components/shell/Section";
import { MODES } from "@/lib/modes";
import { api } from "@/lib/api";

export const SessionsSection = () => {
  const { sessions, activeSessionId, setActiveSessionId, refreshSessions, setMode, activeProject } = useApp();

  const remove = async (id: string) => {
    await api.delete(`/sessions/${id}`);
    if (activeSessionId === id) setActiveSessionId(null);
    refreshSessions();
  };

  return (
    <Section
      title="Sessões"
      id="sessions"
      count={sessions.length}
      action={
        <button data-testid="new-session-btn" onClick={() => setActiveSessionId(null)} className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800">
          <Plus className="w-3.5 h-3.5" />
        </button>
      }
    >
      {sessions.length === 0 && <div className="px-3 py-1 text-xs text-slate-500">Nenhuma sessão {activeProject ? "neste projeto" : "livre"} ainda.</div>}
      <div className="max-h-56 overflow-y-auto thin-scroll">
        {sessions.map((s) => {
          const m = MODES[s.mode] || MODES.chat;
          return (
            <div key={s.id} className={`group flex items-center gap-2 px-3 py-1.5 text-[13px] transition-colors ${activeSessionId === s.id ? "bg-slate-800/70 text-slate-100" : "text-slate-400 hover:bg-slate-800/40"}`}>
              <button
                data-testid={`session-item-${s.id}`}
                className="flex items-center gap-2 flex-1 min-w-0 text-left"
                onClick={() => {
                  setActiveSessionId(s.id);
                  if (!m.requiresProject || activeProject) setMode(s.mode);
                }}
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${m.dot}`} />
                <span className="truncate">{s.title}</span>
              </button>
              <button data-testid={`session-delete-${s.id}`} onClick={() => remove(s.id)} className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-300">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </Section>
  );
};
