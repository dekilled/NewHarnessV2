import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { Section } from "@/components/shell/Section";
import { askFirst } from "@/components/common/AskFirst";
import { toast } from "@/components/ui/sonner";
import { api, errMsg } from "@/lib/api";
import type { Memory, MemoryKind } from "@/lib/types";

export const KIND: Record<MemoryKind, { label: string; cls: string }> = {
  preference: { label: "Pref", cls: "text-sky-300 bg-sky-500/10 border-sky-500/30" },
  decision: { label: "Decisão", cls: "text-ok-300 bg-ok-500/10 border-ok-500/30" },
  fact: { label: "Fato", cls: "text-violet-300 bg-violet-500/10 border-violet-500/30" },
};

export const MemorySection = () => {
  const { activeProject, memoryVersion } = useApp();
  const [items, setItems] = useState<Memory[]>([]);
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<MemoryKind>("fact");
  const [text, setText] = useState("");

  const load = useCallback(async () => {
    if (!activeProject) return setItems([]);
    const { data } = await api.get(`/projects/${activeProject.id}/memories`);
    setItems(data);
  }, [activeProject]);

  useEffect(() => {
    load();
  }, [load, memoryVersion]);

  const remove = async (m: Memory) => {
    if (!(await askFirst({ title: "Apagar esta memória?", text: `“${m.content.length > 140 ? `${m.content.slice(0, 140)}…` : m.content}” A Emma deixa de lembrar disso neste projeto.` }))) return;
    try {
      await api.delete(`/memories/${m.id}`);
      load();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const add = async () => {
    if (!text.trim() || !activeProject) return;
    try {
      await api.post(`/projects/${activeProject.id}/memories`, { kind, content: text.trim() });
      setText("");
      setAdding(false);
      load();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <Section
      title="Memória"
      id="memory"
      count={activeProject ? items.length : undefined}
      action={activeProject && (
        <button data-testid="add-memory-btn" onClick={() => setAdding(!adding)} className="p-1 rounded text-fg-muted hover:text-fg-strong hover:bg-surface-raised">
          <Plus className="w-3.5 h-3.5" />
        </button>
      )}
    >
      {!activeProject && <div className="px-3 text-xs text-fg-subtle">Memória é por projeto. Selecione um projeto.</div>}
      {adding && (
        <div className="px-3 pb-2 space-y-1.5" data-testid="memory-add-form">
          <div className="flex gap-1">
            {(Object.keys(KIND) as MemoryKind[]).map((k) => (
              <button key={k} data-testid={`memory-kind-${k}`} onClick={() => setKind(k)} className={`px-1.5 py-0.5 text-[10px] rounded border ${kind === k ? KIND[k].cls : "border-line-strong text-fg-subtle"}`}>
                {KIND[k].label}
              </button>
            ))}
          </div>
          <input
            data-testid="memory-content-input"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder="Ex.: Usar Tailwind, sem CSS-in-JS"
            className="w-full bg-surface-sunken border border-line rounded px-2 py-1 text-xs focus:outline-none focus:border-brand-500"
          />
        </div>
      )}
      <div>
        {items.map((m) => (
          <div key={m.id} className="group flex items-start gap-2 px-3 py-1 text-xs text-fg-soft" data-testid={`memory-item-${m.id}`}>
            <span className={`mt-0.5 shrink-0 px-1 rounded border text-[9.5px] uppercase ${KIND[m.kind]?.cls}`}>{KIND[m.kind]?.label}</span>
            <span className="flex-1 leading-snug">{m.content}</span>
            <button data-testid={`memory-delete-${m.id}`} aria-label="Apagar memória" onClick={() => remove(m)} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 max-md:-mt-3 text-fg-subtle hover:text-danger-300">
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>
    </Section>
  );
};
