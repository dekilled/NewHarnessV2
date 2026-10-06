import {
  BookOpen, Brain, Briefcase, Bug, Code2, Compass, Cpu, Dumbbell, FolderGit2, Gamepad2, GraduationCap, Hammer, Heart, Languages, Lightbulb,
  MessageSquare, Music, Palette, PenLine, Sparkles,
} from "lucide-react";

/** The icons a mode or action can have (backend modes.py stores the name). */
export const MODE_ICONS: Record<string, any> = {
  MessageSquare, Compass, Cpu, Hammer, FolderGit2, BookOpen, GraduationCap, Lightbulb, Code2, Bug, Sparkles, Music, Dumbbell, Languages,
  Heart, Brain, PenLine, Gamepad2, Palette, Briefcase,
};
export const modeIcon = (name: string) => MODE_ICONS[name] || Sparkles;
