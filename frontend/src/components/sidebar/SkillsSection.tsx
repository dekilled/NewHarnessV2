import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { Section } from "@/components/shell/Section";
import { MODES } from "@/lib/modes";
import { SkillIcon } from "@/components/skills/SkillIcon";
import { SkillEditorDialog } from "@/components/skills/SkillEditorDialog";
import { SkillRunDialog } from "@/components/skills/SkillRunDialog";
import type { Skill } from "@/lib/types";

export const SkillsSection = () => {
  const { skills } = useApp();
  const [editing, setEditing] = useState<Skill | "new" | null>(null);
  const [running, setRunning] = useState<Skill | null>(null);
  return (
    <Section
      title="Skills"
      id="skills"
      count={skills.length}
      action={
        <button data-testid="new-skill-btn" onClick={() => setEditing("new")} className="p-1 rounded text-fg-muted hover:text-fg-strong hover:bg-surface-raised">
          <Plus className="w-3.5 h-3.5" />
        </button>
      }
    >
      {skills.map((s) => {
        const m = MODES[s.mode] || MODES.chat;
        return (
          <div key={s.id} className="group flex items-center gap-2 px-3 py-1.5 text-[13px] text-fg-soft hover:bg-surface-raised/40 transition-colors">
            <button data-testid={`skill-runner-btn-${s.id}`} onClick={() => setRunning(s)} className="flex items-center gap-2 flex-1 min-w-0 text-left" title={s.description}>
              <SkillIcon name={s.icon} className={`w-3.5 h-3.5 shrink-0 ${m.text}`} />
              <span className="truncate">{s.name}</span>
              <span className={`ml-auto text-[9.5px] uppercase tracking-wider ${m.text} opacity-70`}>{m.label}</span>
            </button>
            <button data-testid={`skill-edit-btn-${s.id}`} onClick={() => setEditing(s)} className="opacity-0 group-hover:opacity-100 text-fg-subtle hover:text-fg">
              <Pencil className="w-3 h-3" />
            </button>
          </div>
        );
      })}
      {editing && <SkillEditorDialog skill={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {running && <SkillRunDialog skill={running} onClose={() => setRunning(null)} />}
    </Section>
  );
};
