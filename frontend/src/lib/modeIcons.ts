import {
  BookOpen, Brain, Briefcase, Bug, Code2, Compass, Cpu, Dumbbell, Gamepad2, GraduationCap, Heart, Languages, Lightbulb,
  MessageSquare, Music, Palette, PenLine, Sparkles,
} from "lucide-react";

/** The icons a mode can have (backend modes.py stores the name). */
export const MODE_ICONS: Record<string, any> = {
  MessageSquare, Compass, Cpu, BookOpen, GraduationCap, Lightbulb, Code2, Bug, Sparkles, Music, Dumbbell, Languages,
  Heart, Brain, PenLine, Gamepad2, Palette, Briefcase,
};
export const modeIcon = (name: string) => MODE_ICONS[name] || Sparkles;
