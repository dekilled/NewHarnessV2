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
  const { refreshProjects } = useApp();
  const [items, setItems] = useState<Memory[]>([]);
  const [all, setAll] = useState<Memory[]>([]);
  const [here, setHere] = useState(true);  // where a new one goes: this project, or every conversation
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<MemoryKind>("fact");
  const [text, setText] = useState("");

  const load = useCallback(async () => {
    api.get("/general-memories").then(({ data }) => setAll(data)).catch(() => {});
    if (!activeProject) return setItems([]);
    const { data } = await api.get(`/projects/${activeProject.id}/memories`);
    setItems(data);
  }, [activeProject]);

  useEffect(() => {
    load();
  }, [load, memoryVersion]);

  const remove = async (m: Memory) => {
    if (!(await askFirst({ title: "Apagar esta memória?", text: `“${m.content.length > 140 ? `${m.content.slice(0, 140)}…` : m.content}” A Emma deixa de lembrar disso${m.project_id ? " neste projeto" : ""}.` }))) return;
    try {
      await api.delete(`/memories/${m.id}`);
      load();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const lock = async () => {
    if (!activeProject) return;
    try {
      await api.patch(`/projects/${activeProject.id}`, { keep_here: !activeProject.keep_here });
      await refreshProjects();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const add = async () => {
    if (!text.trim()) return;
    try {
      await api.post(activeProject && here ? `/projects/${activeProject.id}/memories` : "/general-memories", { kind, content: text.trim() });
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
      count={items.length + all.length}
      action={(
        <button data-testid="add-memory-btn" onClick={() => setAdding(!adding)} className="p-1 rounded text-fg-muted hover:text-fg-strong hover:bg-surface-raised">
          <Plus className="w-3.5 h-3.5" />
        </button>
      )}
    >
      {adding && (
        <div className="px-3 pb-2 space-y-1.5" data-testid="memory-add-form">
          <div className="flex gap-1">
            {(Object.keys(KIND) as MemoryKind[]).map((k) => (
              <button key={k} data-testid={`memory-kind-${k}`} onClick={() => setKind(k)} className={`px-1.5 py-0.5 text-[10px] rounded border ${kind === k ? KIND[k].cls : "border-line-strong text-fg-subtle"}`}>
                {KIND[k].label}
              </button>
            ))}
          </div>
          {activeProject && (
            <div className="flex gap-1">
              {[true, false].map((x) => <button key={String(x)} onClick={() => setHere(x)} data-testid={x ? "memory-here" : "memory-everywhere"} aria-pressed={here === x}
                className={`px-1.5 py-0.5 text-[10px] rounded border ${here === x ? "border-brand-500/60 text-fg" : "border-line-strong text-fg-subtle"}`}>{x ? "Neste projeto" : "Em todas as conversas"}</button>)}
            </div>
          )}
          <input
            data-testid="memory-content-input"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder={activeProject && here ? "Ex.: Usar Tailwind, sem CSS-in-JS" : "Ex.: Prefiro tema escuro"}
            className="w-full bg-surface-sunken border border-line rounded px-2 py-1 text-xs focus:outline-none focus:border-brand-500"
          />
        </div>
      )}
      {([["Neste projeto", items], ["Em todas as conversas", all]] as const).filter((_, i) => (i ? true : !!activeProject)).map(([title, list]) => (
      <div key={title} className="pb-2">
        <div className="px-3 pt-1 pb-0.5 text-[11px] text-fg-subtle">{title}</div>
        {!list.length && <div className="px-3 text-xs text-fg-subtle">{title === "Neste projeto" ? "Nada guardado neste projeto." : "Nada ainda. A Emma guarda sozinha o que vale para depois."}</div>}
        {title === "Neste projeto" && activeProject && (
          <button type="button" role="switch" aria-checked={!!activeProject.keep_here} onClick={lock} data-testid="memory-keep-here" className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-xs text-fg-soft">
            <span className="flex-1">Não sai daqui<small className="block text-[11px] text-fg-subtle">O que ela guarda neste projeto não vai para as outras conversas</small></span>
            <span className={`w-8 h-[18px] rounded-full p-[2px] shrink-0 transition-colors ${activeProject.keep_here ? "bg-brand-500" : "bg-surface-raised"}`}><i className={`block w-[14px] h-[14px] rounded-full bg-white transition-transform ${activeProject.keep_here ? "translate-x-[14px]" : ""}`} /></span>
          </button>
        )}
        {list.map((m) => (
          <div key={m.id} className="group flex items-start gap-2 px-3 py-1 text-xs text-fg-soft" data-testid={`memory-item-${m.id}`}>
            <span className={`mt-0.5 shrink-0 px-1 rounded border text-[9.5px] uppercase ${KIND[m.kind]?.cls}`}>{KIND[m.kind]?.label}</span>
            <span className="flex-1 leading-snug">{m.content}</span>
            <button data-testid={`memory-delete-${m.id}`} aria-label="Apagar memória" onClick={() => remove(m)} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 max-md:-mt-3 text-fg-subtle hover:text-danger-300">
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>
      ))}
    </Section>
  );
};
