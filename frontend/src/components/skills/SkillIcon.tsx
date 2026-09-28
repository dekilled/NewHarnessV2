import { BookOpen, Code2, Compass, Feather, FileText, FolderSearch, Lightbulb, ShieldCheck, Sparkles, Wand2 } from "lucide-react";

export const SKILL_ICONS: Record<string, any> = { Sparkles, Compass, ShieldCheck, BookOpen, Feather, FileText, FolderSearch, Wand2, Code2, Lightbulb };

export const SkillIcon = ({ name, className }: { name: string; className?: string }) => {
  const Icon = SKILL_ICONS[name] || Sparkles;
  return <Icon className={className} />;
};
