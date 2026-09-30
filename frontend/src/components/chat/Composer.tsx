import { KeyboardEvent, PointerEvent, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Database, Loader2, Sparkles } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useApp } from "@/context/AppContext";
import { MODES, MODE_LIST } from "@/lib/modes";
import { useMobileChrome } from "@/components/mobile/MobileChrome";
import { SkillIcon } from "@/components/skills/SkillIcon";
import { SkillRunDialog } from "@/components/skills/SkillRunDialog";
import type { Skill } from "@/lib/types";

const SWIPE_MIN = 24;
// Touch screens: Enter adds a line and Shift+Enter sends (the send button is the usual way there);
// with a mouse/keyboard, Enter sends and Shift+Enter adds a line.
const TOUCH = window.matchMedia("(pointer: coarse)").matches;

/**
 * Mobile-only grip on the composer's top edge: tap or swipe down/up hides/shows the tab bar,
 * swipe left/right switches to the next/previous chat mode (skipping modes that need a project).
 */
const ComposerHandle = () => {
  const chrome = useMobileChrome();
  const { mode, setMode, activeProject } = useApp();
  const start = useRef<{ x: number; y: number } | null>(null);
  if (!chrome) return null;
  const m = MODES[mode];
  const available = MODE_LIST.filter((x) => !x.requiresProject || activeProject);
  const cycle = (dir: 1 | -1) => {
    const i = Math.max(0, available.findIndex((x) => x.key === mode));
    const next = available[(i + dir + available.length) % available.length];
    if (next.key !== mode) setMode(next.key);
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    start.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    const s0 = start.current;
    start.current = null;
    if (!s0) return;
    const dx = e.clientX - s0.x;
    const dy = e.clientY - s0.y;
    if (Math.abs(dx) < SWIPE_MIN && Math.abs(dy) < SWIPE_MIN) chrome.setNavHidden(!chrome.navHidden);
    else if (Math.abs(dy) >= Math.abs(dx)) chrome.setNavHidden(dy > 0);
    else cycle(dx < 0 ? 1 : -1);
  };
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${chrome.navHidden ? "Mostrar" : "Esconder"} barra de abas; deslize para os lados para trocar o modo`}
      data-testid="composer-handle"
      data-nav-hidden={chrome.navHidden}
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerCancel={() => (start.current = null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") cycle(-1);
        if (e.key === "ArrowRight") cycle(1);
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); chrome.setNavHidden(!chrome.navHidden); }
      }}
      className="mx-auto -mt-1 mb-1 w-32 h-6 flex items-center justify-center gap-1.5 touch-none select-none cursor-grab"
    >
      {available.map((x) => (
        <span key={x.key} className="h-1.5 rounded-full transition-all duration-200" style={{ width: x.key === mode ? 28 : 6, background: x.key === mode ? m.hex : "#334155" }} />
      ))}
    </div>
  );
};

export const Composer = ({ onSend, busy, useRag, setUseRag }: { onSend: (t: string) => void; busy: boolean; useRag: boolean; setUseRag: (v: boolean) => void }) => {
  const { mode, activeProject, skills, routeFor, activeFile } = useApp();
  const [text, setText] = useState("");
  const [skill, setSkill] = useState<Skill | null>(null);
  const [sheet, setSheet] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);

  // Grows with the text (line breaks, wrapping) up to 40% of the screen, then scrolls.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    const max = Math.round(window.innerHeight * 0.4);
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [text]);
  const isMobile = useIsMobile();
  const m = MODES[mode];
  const r = routeFor(mode, useRag);

  const submit = () => {
    if (!text.trim() || busy) return;
    onSend(text.trim());
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && e.shiftKey === TOUCH && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="p-3 pt-2">
      <ComposerHandle />
      <div className={`rounded-lg border bg-slate-950/80 transition-colors focus-within:${m.border} ${m.border}`} style={{ boxShadow: `0 0 0 1px ${m.hex}14, 0 8px 30px -12px ${m.hex}30` }}>
        <textarea
          ref={input}
          data-testid="chat-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          enterKeyHint={TOUCH ? "enter" : "send"}
          rows={2}
          placeholder={mode === "build" || mode === "workspace" ? "Peça uma mudança — a AI propõe, você aprova…" : mode === "plan" ? "Descreva o que quer planejar…" : "Converse livremente…"}
          className="w-full resize-none bg-transparent px-3.5 pt-3 text-base md:text-[13.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
        />
        <div className="flex items-center gap-2 px-2.5 pb-2">
          <span className={`text-[10px] uppercase tracking-[0.14em] px-1.5 py-0.5 rounded ${m.bg} ${m.text}`} data-testid="composer-mode-badge">{m.name}</span>
          {activeProject && (
            <button data-testid="composer-rag-toggle" onClick={() => setUseRag(!useRag)} className={`inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded border transition-colors ${useRag ? "border-cyan-500/40 text-cyan-300 bg-cyan-500/10" : "border-slate-700 text-slate-500"}`}>
              <Database className="w-3 h-3" /> RAG {useRag ? "on" : "off"}
            </button>
          )}
          {isMobile ? (
            <button data-testid="composer-skills-btn" onClick={() => setSheet(true)} className="inline-flex items-center gap-1 text-[12px] px-2 py-1 rounded border border-slate-700 text-slate-400">
              <Sparkles className="w-3.5 h-3.5" /> Skills
            </button>
          ) : (
          <Popover>
            <PopoverTrigger asChild>
              <button data-testid="composer-skills-btn" className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded border border-slate-700 text-slate-400 hover:text-fuchsia-300 hover:border-fuchsia-500/40 transition-colors">
                <Sparkles className="w-3 h-3" /> Skills
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 p-1 bg-[#0f1524] border-slate-800" data-testid="composer-skills-popover">
              {skills.map((s) => (
                <button key={s.id} data-testid={`composer-skill-${s.id}`} onClick={() => setSkill(s)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-left text-xs text-slate-300 hover:bg-slate-800">
                  <SkillIcon name={s.icon} className={`w-3.5 h-3.5 ${MODES[s.mode]?.text}`} />
                  <span className="truncate">{s.name}</span>
                  <span className={`ml-auto text-[9.5px] uppercase ${MODES[s.mode]?.text}`}>{MODES[s.mode]?.label}</span>
                </button>
              ))}
            </PopoverContent>
          </Popover>
          )}
          {mode === "workspace" && activeFile && <span className="text-[11px] font-mono text-cyan-300/80 truncate max-w-[160px]" data-testid="composer-active-file">@{activeFile}</span>}
          <span className="flex-1" />
          {mode !== "workspace" && <span className="text-[10.5px] font-mono text-slate-500 hidden md:inline" data-testid="composer-route">{r.task} → {r.model}</span>}
          <button data-testid="chat-send-btn" onClick={submit} disabled={busy || !text.trim()} className="w-7 h-7 grid place-items-center rounded-md text-white disabled:opacity-40 transition-transform active:scale-95" style={{ background: m.hex }}>
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-900" /> : <ArrowUp className="w-4 h-4 text-slate-900" />}
          </button>
        </div>
      </div>
      {skill && <SkillRunDialog skill={skill} onClose={() => setSkill(null)} />}
      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent side="bottom" className="bg-[#0f1524] border-slate-800 rounded-t-2xl max-h-[70dvh] overflow-y-auto" data-testid="composer-skills-sheet">
          <SheetHeader><SheetTitle className="font-display text-left">Skills</SheetTitle></SheetHeader>
          <div className="mt-2">
            {skills.map((s) => (
              <button key={s.id} data-testid={`composer-skill-sheet-${s.id}`} onClick={() => { setSheet(false); setSkill(s); }} className="w-full flex items-center gap-3 px-2 min-h-[48px] rounded-lg text-left text-sm text-slate-200 active:bg-slate-800">
                <SkillIcon name={s.icon} className={`w-4 h-4 ${MODES[s.mode]?.text}`} />
                <span className="truncate">{s.name}</span>
                <span className={`ml-auto text-[10px] uppercase ${MODES[s.mode]?.text}`}>{MODES[s.mode]?.label}</span>
              </button>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
};
