// The conversations of where he is: the Chat's, or one project's.
import { useState } from "react";
import { Search, Star } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { toast } from "@/components/ui/sonner";
import { MODES } from "@/lib/modes";
import { ago } from "@/lib/panel";
import { Folha } from "@/components/common/Folha";
import { ProfileButton } from "@/components/shell/ProfileButton";
import { ProjectSettingsDialog } from "@/components/sidebar/ProjectSettingsDialog";
import { ExtractMemoryDialog } from "@/components/chat/ExtractMemoryDialog";
import type { Session } from "@/lib/types";
import { Ic } from "./Ic";

export const TalksSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const { sessions, activeSessionId, setActiveSessionId, activeProject, refreshSessions, setPaletteOpen, setMode } = useApp();
  const [one, setOne] = useState<Session | null>(null);  // its own options
  const [name, setName] = useState("");
  const [settings, setSettings] = useState(false);
  const [extracting, setExtracting] = useState<string | null>(null);
  const pick = (s: Session | null) => {
    setActiveSessionId(s?.id ?? null);
    if (s && (!(MODES[s.mode] || MODES.chat).requiresProject || activeProject)) setMode(s.mode, s.mode_id);  // in the action it was in
    onClose();
  };
  const act = async (f: () => Promise<unknown>) => {
    try {
      await f();
      await refreshSessions();
      setOne(null);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const list = [...sessions].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  return (
    <>
      <Folha open={open} onClose={onClose} title={activeProject ? "Conversas do projeto" : "Conversas soltas"} testId="talks-sheet"
        tools={<>
          <button className="w-11 h-11 grid place-items-center" aria-label="Buscar" data-testid="mobile-palette-btn" onClick={() => { onClose(); setPaletteOpen(true); }}><Search className="w-5 h-5" /></button>
          <ProfileButton className="w-11 h-11" />
        </>}>
        {list.map((s) => (
          <div key={s.id} className="lm-rw" style={{ padding: 0 }}>
            <button className="lm-rw m" style={{ border: 0 }} onClick={() => pick(s)} data-testid={`session-item-${s.id}`} aria-current={s.id === activeSessionId}>
              <Ic n="chat" /><span className="m"><b className="truncate">{s.title}</b><small>{ago(s.updated_at)}{s.pinned && <Star className="inline w-3 h-3 ml-1.5 -mt-0.5 fill-current text-warn-300" />}</small></span>
            </button>
            <button className="w-11 h-11 grid place-items-center shrink-0" style={{ color: "var(--lm-dim)" }} aria-label={`Opções de ${s.title}`} onClick={() => { setOne(s); setName(s.title); }} data-testid={`session-more-${s.id}`}>•••</button>
          </div>
        ))}
        {!list.length && <p className="lm-hint">Nenhuma ainda.</p>}
        <button className="lm-new mt-4" onClick={() => pick(null)} data-testid="new-session-btn">Nova conversa</button>
        {activeProject && <button className="lm-rw" style={{ border: 0 }} onClick={() => { onClose(); setSettings(true); }} data-testid="project-settings-btn"><Ic n="aj" /><span className="m"><b>Ajustes do projeto</b></span></button>}
      </Folha>
      <Folha open={!!one} onClose={() => setOne(null)} title="Esta conversa" testId="talk-options">
        {one && (
          <>
            <div className="flex gap-2 mt-2">
              <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome da conversa" className="lm-ta" style={{ minHeight: 48, margin: 0 }} />
              <button className="lm-bt p" style={{ flex: "none" }} disabled={!name.trim()} onClick={() => act(() => api.patch(`/sessions/${one.id}`, { title: name.trim() }))}>Salvar</button>
            </div>
            <button className="lm-rw" onClick={() => act(() => api.patch(`/sessions/${one.id}`, { pinned: !one.pinned }))}><Star /><span className="m"><b>{one.pinned ? "Tirar dos favoritos" : "Favoritar"}</b></span></button>
            {activeProject && <button className="lm-rw" onClick={() => { setExtracting(one.id); setOne(null); onClose(); }} data-testid="extract-memory-btn"><Ic n="mem" /><span className="m"><b>Guardar memórias desta conversa</b></span></button>}
            <button className="lm-rw" style={{ border: 0, color: "#f87171" }} data-testid={`session-delete-${one.id}`} onClick={() => {
              if (!window.confirm(`Apagar a conversa "${one.title}"?`)) return;
              act(async () => { await api.delete(`/sessions/${one.id}`); if (one.id === activeSessionId) setActiveSessionId(null); });
            }}><Ic n="x" /><span className="m"><b>Apagar conversa</b></span></button>
          </>
        )}
      </Folha>
      {settings && activeProject && <ProjectSettingsDialog project={activeProject} onClose={() => setSettings(false)} />}
      {extracting && activeProject && <ExtractMemoryDialog sessionId={extracting} projectId={activeProject.id} onClose={() => setExtracting(null)} />}
    </>
  );
};
