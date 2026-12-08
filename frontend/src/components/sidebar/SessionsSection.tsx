import { Plus, Trash2 } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { Section } from "@/components/shell/Section";
import { MODES } from "@/lib/modes";
import { useLookFor } from "@/lib/modeLook";
import type { Mode } from "@/lib/types";

const SessionDot = ({ mode, modeId }: { mode: Mode; modeId?: string | null }) => {
  const look = useLookFor(mode, modeId);
  return <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: look.hex }} />;
};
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
        <button data-testid="new-session-btn" onClick={() => setActiveSessionId(null)} className="p-1 rounded text-fg-muted hover:text-fg-strong hover:bg-surface-raised">
          <Plus className="w-3.5 h-3.5" />
        </button>
      }
    >
      {sessions.length === 0 && <div className="px-3 py-1 text-xs text-fg-subtle">Nenhuma sessão {activeProject ? "neste projeto" : "livre"} ainda.</div>}
      <div>
        {sessions.map((s) => {
          const m = MODES[s.mode] || MODES.chat;
          return (
            <div key={s.id} className={`group flex items-center gap-2 px-3 py-1.5 text-[13px] transition-colors ${activeSessionId === s.id ? "bg-surface-raised/70 text-fg-strong" : "text-fg-muted hover:bg-surface-raised/40"}`}>
              <button
                data-testid={`session-item-${s.id}`}
                className="flex items-center gap-2 flex-1 min-w-0 text-left"
                onClick={() => {
                  setActiveSessionId(s.id);
                  if (!m.requiresProject || activeProject) setMode(s.mode, s.mode_id);
                }}
              >
                <SessionDot mode={s.mode} modeId={s.mode_id} />
                <span className="truncate">{s.title}</span>
              </button>
              <button data-testid={`session-delete-${s.id}`} onClick={() => remove(s.id)} className="opacity-0 group-hover:opacity-100 text-fg-subtle hover:text-danger-300">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </Section>
  );
};
