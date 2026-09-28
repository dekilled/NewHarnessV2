import { useState } from "react";
import { ArrowRightCircle } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { MODES } from "@/lib/modes";
import { SkillRunDialog } from "@/components/skills/SkillRunDialog";

export const ChainButton = ({ skillId, output, msgId }: { skillId: string; output: string; msgId: string }) => {
  const { skills } = useApp();
  const [open, setOpen] = useState(false);
  const current = skills.find((s) => s.id === skillId);
  const next = skills.find((s) => s.id === current?.next_skill_id);
  if (!next) return null;
  const m = MODES[next.mode] || MODES.chat;
  return (
    <>
      <button
        data-testid={`chain-next-skill-btn-${msgId}`}
        onClick={() => setOpen(true)}
        className={`mt-3 inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs transition-colors ${m.border} ${m.text} ${m.bg} hover:brightness-125`}
      >
        <ArrowRightCircle className="w-3.5 h-3.5" />
        Encadear → {next.name} <span className="opacity-70">({m.name})</span>
      </button>
      {open && <SkillRunDialog skill={next} prefill={{ saida_anterior: output }} onClose={() => setOpen(false)} />}
    </>
  );
};
