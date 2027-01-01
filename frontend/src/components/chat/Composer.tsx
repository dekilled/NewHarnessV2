import { useRef, useState, useEffect } from "react";
import { ArrowUp, AudioLines, Camera, Database, FileText, ImagePlus, Loader2, Mic, Paperclip, PenLine, Plus, Sparkles, Square, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { AddSheet } from "@/components/mobile/AddSheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useApp } from "@/context/AppContext";
import { MODES } from "@/lib/modes";
import { useLook } from "@/lib/modeLook";
import { Ic } from "@/components/mobile/Ic";
import { NavGrip } from "@/components/mobile/NavGrip";
import { SkillIcon } from "@/components/skills/SkillIcon";
import { SkillRunDialog } from "@/components/skills/SkillRunDialog";
import type { Skill } from "@/lib/types";
import { toast } from "@/components/ui/sonner";
import { errMsg, uploadAttachment } from "@/lib/api";
import { transcribe } from "@/lib/voice";
import { listen, useVoiceEngine, type Engine, type Listening } from "@/lib/voiceMode";
import { FileChip } from "@/components/common/FileViewer";
import { ComposerInput, ComposerInputHandle, TOUCH } from "./ComposerInput";

// An attachment being uploaded: images show a preview, documents a chip.
type Pending = { key: string; preview?: string; name: string; size: number; type?: string; id?: string; failed?: boolean };
const MAX_IMAGES = 6;
const DOC_ACCEPT = "image/*,audio/*,.pdf,.txt,.md,.markdown,.json,.csv,.tsv,.log,.xml,.yml,.yaml,.toml,.ini,.env,.sh,.sql,.py,.js,.jsx,.ts,.tsx,.html,.css,.scss,.java,.kt,.go,.rs,.c,.h,.cpp,.cs,.rb,.php,.swift,.dart,.lua,text/*";
// Pasting more than this becomes a "colado-N.txt" attachment instead of flooding the composer.
const BIG_PASTE_CHARS = 4000;
const BIG_PASTE_LINES = 80;
export const IMAGE_CMD = /^\/imagem(\s+|$)/i;
const CAN_RECORD = typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
const RECORD_TYPE = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((t) => CAN_RECORD && MediaRecorder.isTypeSupported(t));

type Rec = { state: "idle" } | { state: "recording"; recorder?: MediaRecorder; live?: Listening } | { state: "transcribing" };

// Mic: the text heard is appended to the message for review before sending. The device's own
// recognition when there is one (Android app: the system recognizer; browser: its SpeechRecognition),
// live and free; otherwise records until tapped again and transcribes with Fish Audio.
const useDictation = (onText: (t: string) => void, engine: Engine | null) => {
  const [rec, setRec] = useState<Rec>({ state: "idle" });
  const startLive = (e: Engine) => {
    const live = listen(e, {});
    setRec({ state: "recording", live });
    live.done
      .then((r) => {
        if (r.cancelled) return;
        r.text.trim() ? onText(r.text.trim()) : toast.message("Não entendi nada");
      })
      .catch((err) => toast.error(errMsg(err)))
      .finally(() => setRec({ state: "idle" }));
  };
  const start = async () => {
    if (engine === "native" || engine === "browser") return startLive(engine);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return toast.error("Sem acesso ao microfone — verifique a permissão");
    }
    const recorder = new MediaRecorder(stream, RECORD_TYPE ? { mimeType: RECORD_TYPE } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: recorder.mimeType || RECORD_TYPE || "audio/webm" });
      if (!blob.size) return setRec({ state: "idle" });
      setRec({ state: "transcribing" });
      try {
        const text = await transcribe(blob);
        text ? onText(text) : toast.message("Não entendi nada no áudio");
      } catch (e) {
        toast.error(errMsg(e));
      } finally {
        setRec({ state: "idle" });
      }
    };
    recorder.start();
    setRec({ state: "recording", recorder });
  };
  const toggle = () => {
    if (rec.state === "recording") rec.live ? rec.live.finish() : rec.recorder?.stop();
    else if (rec.state === "idle") start();
  };
  // Ctrl+M opens the microphone, Ctrl+Shift+M closes it (and transcribes what was said).
  const recRef = useRef(rec);
  recRef.current = rec;
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "m" || !engine) return;
      e.preventDefault();
      const recording = recRef.current.state === "recording";
      if (e.shiftKey ? recording : recRef.current.state === "idle") toggleRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [engine]);
  return { rec, toggle };
};

type ComposerProps = {
  onSend: (t: string, attachments: string[]) => void; onStop?: () => void; onVoice?: () => void; busy: boolean; free?: boolean; useRag: boolean; setUseRag: (v: boolean) => void;
  /** The file open in the Workspace that goes along with this message (Build), and how to leave it out. */
  file?: string | null; onDropFile?: () => void;
  /** Fluid conversation's pen: armed, the next message is a build (lib/fluid.ts). */
  pen?: { armed: boolean; onToggle: () => void };
  /** Text to start the box with ("Pedir ajuste"): a new n puts it there and focuses. */
  seed?: { text: string; n: number };
  /** A narrow panel (the Workspace's chat on the PC): fewer labels. */
  compact?: boolean;
  /** The phone's box (components/mobile/lm.css): one line with +, the text and one round button; Parar is in the pill above. */
  slim?: boolean;
};

export const Composer = ({ onSend, onStop, onVoice, busy, free = false, useRag, setUseRag, file, onDropFile, seed, compact = false, slim = false, pen }: ComposerProps) => {
  const { mode: chosen, activeProject, skills, settings, projectMode, recipes, wsAction } = useApp();
  // In the Workspace its chat's action decides (Planner plans there too).
  const mode = chosen === "workspace" ? recipes.find((r) => r.key === wsAction)?.engine ?? "workspace" : chosen;
  const canGenerate = !!settings?.image_gen.enabled;
  const [imageMode, setImageMode] = useState(false);
  const [text, setText] = useState("");
  const generating = canGenerate && (imageMode || IMAGE_CMD.test(text));
  const [skill, setSkill] = useState<Skill | null>(null);
  const [sheet, setSheet] = useState(false);
  const input = useRef<ComposerInputHandle | null>(null);
  const voiceEngine = useVoiceEngine(!!settings?.voice.server_stt, settings?.voice.stt_engine === "local");
  const { rec, toggle: toggleMic } = useDictation((t) => {
    setText((prev) => (prev.trim() ? `${prev.replace(/\s+$/, "")} ${t}` : t));
    input.current?.focus();
  }, voiceEngine);
  useEffect(() => {
    if (!seed) return;
    setText(seed.text);
    setTimeout(() => input.current?.focus(), 50);
  }, [seed]);
  const picker = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const photos = useRef<HTMLInputElement>(null);
  const audio = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  // An audio file goes along as what was said in it, so something has to be able to hear it.
  const pickAudio = () =>
    settings?.voice.server_stt ? audio.current?.click()
      : toast.message("Para eu ouvir arquivos de áudio, falta a transcrição", { description: "É a chave do Fish Audio, em Configurações → Voz.", action: { label: "Abrir", onClick: () => navigate("/config?tab=voice") } });
  const [images, setImages] = useState<Pending[]>([]);
  const uploading = images.some((i) => !i.id && !i.failed);

  // Files upload as soon as they are picked/pasted; the message only carries their ids.
  const pasteSeq = useRef(0);
  const addFiles = (files: File[]) => {
    const room = MAX_IMAGES - images.length;
    if (files.length > room) toast.warning(`Até ${MAX_IMAGES} anexos por mensagem`);
    files.slice(0, Math.max(0, room)).forEach((file) => {
      const key = `${Date.now()}-${Math.random()}`;
      const isImage = file.type.startsWith("image/");
      setImages((prev) => [...prev, { key, preview: isImage ? URL.createObjectURL(file) : undefined, name: file.name, size: file.size, type: isImage ? "image" : file.type.startsWith("audio/") ? "audio" : file.name.toLowerCase().endsWith(".pdf") ? "pdf" : "text" }]);
      uploadAttachment(file).then(
        (a) => setImages((prev) => prev.map((i) => (i.key === key ? { ...i, id: a.id, type: a.type } : i))),
        (e) => {
          toast.error(`${file.name}: ${errMsg(e)}`);
          setImages((prev) => prev.map((i) => (i.key === key ? { ...i, failed: true } : i)));
        },
      );
    });
  };
  const removeImage = (key: string) =>
    setImages((prev) => prev.filter((i) => {
      if (i.key === key && i.preview) URL.revokeObjectURL(i.preview);
      return i.key !== key;
    }));
  const onPaste = (e: ClipboardEvent) => {
    if (!e.clipboardData) return;
    const files = Array.from(e.clipboardData.files);
    if (files.length) {
      e.preventDefault();
      return addFiles(files);
    }
    const pasted = e.clipboardData.getData("text/plain");
    if (pasted.length > BIG_PASTE_CHARS || pasted.split("\n").length > BIG_PASTE_LINES) {
      e.preventDefault();
      const name = `colado-${++pasteSeq.current}.txt`;
      addFiles([new File([pasted], name, { type: "text/plain" })]);
      toast.message(`Texto grande colado como anexo (${name})`, {
        action: {
          label: "Colar no texto",
          onClick: () => {
            setImages((prev) => prev.filter((i) => i.name !== name));
            setText((prev) => prev + pasted);
          },
        },
      });
    }
  };

  const isMobile = useIsMobile();
  const m = useLook();
  const icon = "w-9 h-9 shrink-0 grid place-items-center rounded-lg";

  const ready = images.filter((i) => i.id).map((i) => i.id!);
  const canSend = (!busy || (free && !generating)) && (generating ? !!text.replace(IMAGE_CMD, "").trim() : !uploading && (!!text.trim() || ready.length > 0));
  const submit = () => {
    if (!canSend) return;
    // Image generation travels as "/imagem <prompt>"; ChatView routes it to the image endpoint.
    setText("");
    if (generating) return onSend(`/imagem ${text.replace(IMAGE_CMD, "").trim()}`, []);
    onSend(text.trim(), ready);
    images.forEach((i) => i.preview && URL.revokeObjectURL(i.preview));
    setImages([]);
  };

  const fileChip = file && (
    <div className="px-3 pt-2.5">
            <span className="inline-flex items-center gap-1.5 max-w-full h-7 pl-2 pr-1 rounded-md text-xs border" data-testid="composer-active-file" title={file}
              style={{ borderColor: `${m.hex}55`, background: `${m.hex}12`, color: m.hex }}>
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono truncate">{file.split("/").pop()}</span>
              <span className="text-fg-subtle shrink-0 hidden sm:inline">· aberto no Workspace</span>
              {onDropFile ? (
                <button onClick={onDropFile} aria-label="Não mandar o arquivo" data-testid="composer-drop-file" className="w-5 h-5 grid place-items-center rounded text-fg-muted hover:text-fg-strong hover:bg-surface-raised">
                  <X className="w-3 h-3" />
                </button>
              ) : <span className="w-1" />}
            </span>
          </div>
  );
  const pending = images.length > 0 && (
          <div className="flex gap-2 px-3 pt-3 overflow-x-auto" data-testid="composer-attachments">
            {images.map((i) => !i.preview ? (
              <FileChip key={i.key} name={i.name} size={i.size} type={i.type} busy={!i.id && !i.failed} failed={i.failed} onRemove={() => removeImage(i.key)} testId="composer-file-chip" />
            ) : (
              <div key={i.key} className="relative shrink-0">
                <img src={i.preview} alt="" className={`w-14 h-14 rounded-md object-cover border ${i.failed ? "border-danger-500 opacity-50" : "border-line-strong"}`} />
                {!i.id && !i.failed && <div className="absolute inset-0 grid place-items-center bg-black/50 rounded-md"><Loader2 className="w-4 h-4 animate-spin text-white" /></div>}
                <button onClick={() => removeImage(i.key)} aria-label="Remover imagem" className="absolute -top-1.5 -right-1.5 w-5 h-5 grid place-items-center rounded-full bg-surface-raised border border-line-bold text-fg"><X className="w-3 h-3" /></button>
              </div>
            ))}
          </div>
  );
  const pickers = (
    <>
          <input ref={picker} type="file" accept={DOC_ACCEPT} multiple className="hidden" data-testid="composer-file-input"
            onChange={(e) => { addFiles(Array.from(e.target.files || [])); e.target.value = ""; }} />
          <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" data-testid="composer-camera-input"
            onChange={(e) => { addFiles(Array.from(e.target.files || [])); e.target.value = ""; }} />
          <input ref={photos} type="file" accept="image/*" multiple className="hidden" data-testid="composer-photo-input"
            onChange={(e) => { addFiles(Array.from(e.target.files || [])); e.target.value = ""; }} />
          <input ref={audio} type="file" accept="audio/*" multiple className="hidden" data-testid="composer-audio-input"
            onChange={(e) => { addFiles(Array.from(e.target.files || [])); e.target.value = ""; }} />
    </>
  );
  const skillSheets = (
    <>
      {skill && <SkillRunDialog skill={skill} onClose={() => setSkill(null)} />}
      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent side="bottom" className="bg-tone-panel border-line rounded-t-2xl max-h-[70dvh] overflow-y-auto" data-testid="composer-skills-sheet">
          <SheetHeader><SheetTitle className="font-display text-left">Skills</SheetTitle></SheetHeader>
          <div className="mt-2">
            {skills.map((s) => (
              <button key={s.id} data-testid={`composer-skill-sheet-${s.id}`} onClick={() => { setSheet(false); setSkill(s); }} className="w-full flex items-center gap-3 px-2 min-h-[48px] rounded-lg text-left text-sm text-fg active:bg-surface-raised">
                <SkillIcon name={s.icon} className={`w-4 h-4 ${MODES[s.mode]?.text}`} />
                <span className="truncate">{s.name}</span>
                <span className={`ml-auto text-[10px] uppercase ${MODES[s.mode]?.text}`}>{MODES[s.mode]?.label}</span>
              </button>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
  if (slim) {
    const canTalk = voiceEngine === "native" || voiceEngine === "browser" || (CAN_RECORD && !!settings?.voice.server_stt);
    const mic = canTalk && (rec.state !== "idle" || (!text.trim() && !images.length && !imageMode));
    // With words already in the box the round button sends, and the microphone (to go on by voice) stands beside it.
    const micToo = canTalk && !mic && !imageMode;
    return (
      <>
      <NavGrip />
      <div className="lm-cp" data-testid="composer-slim">
        {fileChip}
        {pending}
        {imageMode && canGenerate && <div className="px-3 pt-2 flex items-center gap-2 text-[13px]" style={{ color: "var(--lm-ter)" }}><ImagePlus className="w-4 h-4" /> Gerar imagem <button onClick={() => setImageMode(false)} className="w-9 h-9 grid place-items-center" aria-label="Sair de gerar imagem"><X className="w-4 h-4" /></button></div>}
        {pickers}
        <div className="row">
          <button className="k" aria-label="Adicionar" aria-haspopup="dialog" onClick={() => setAdding(true)} data-testid="composer-plus-btn"><Ic n="plus" /></button>
          <div className="in">
            <ComposerInput inputRef={input} value={text} onChange={setText} onSubmit={submit} onPaste={onPaste} placeholder={imageMode && canGenerate ? "Descreva a imagem…" : pen?.armed ? "O que eu construo?" : activeProject ? "Fale do projeto…" : "Mensagem pra Emma…"} />
          </div>
          {pen && !imageMode && (
            <button className={`k ${pen.armed ? "on" : ""}`} onClick={pen.onToggle} aria-pressed={pen.armed} data-testid="composer-pen-btn"
              aria-label={pen.armed ? "Caneta armada: a próxima mensagem constrói" : "Construir com a próxima mensagem"}><PenLine /></button>
          )}
          {micToo && <button className="k" onClick={toggleMic} data-testid="composer-mic-btn" data-state={rec.state} aria-label="Falar"><Mic /></button>}
          {mic && rec.state === "idle" && activeProject && onVoice && !busy && <button className="k" onClick={onVoice} data-testid="voice-mode-btn" aria-label="Conversar por voz"><Ic n="voz" /></button>}
          {mic ? (
            <button className={`k s ${rec.state === "recording" ? "rec" : ""}`} onClick={toggleMic} disabled={rec.state === "transcribing"} data-testid="composer-mic-btn" data-state={rec.state} aria-label={rec.state === "recording" ? "Parar gravação" : "Falar"}>
              {rec.state === "transcribing" ? <Loader2 className="animate-spin" /> : rec.state === "recording" ? <Square className="fill-current !w-4 !h-4" /> : <Mic />}
            </button>
          ) : <button className="k s disabled:opacity-60" onClick={submit} disabled={!canSend} data-testid="chat-send-btn" aria-label="Enviar"><Ic n="up" /></button>}
        </div>
        {skillSheets}
      </div>
      <AddSheet open={adding} onClose={() => setAdding(false)} inProject={!!activeProject} onCamera={TOUCH ? () => camera.current?.click() : undefined}
        onPhotos={() => photos.current?.click()} onFiles={() => picker.current?.click()} onAudio={pickAudio} onSkills={() => setSheet(true)}
        onImage={canGenerate ? () => setImageMode(true) : undefined} rag={activeProject ? { on: useRag, set: setUseRag } : undefined}
        onOrder={(t) => { setText((prev) => (prev.trim() ? `${t.trimEnd()} ${prev.trim()}` : t)); setTimeout(() => input.current?.focus(), 350); }} />
      </>
    );
  }

  return (
    <div className="p-3 pt-2">
      <div className="rounded-lg border bg-surface-sunken/80 transition-colors" style={{ borderColor: `${m.hex}66`, boxShadow: `0 0 0 1px ${m.hex}14, 0 8px 30px -12px ${m.hex}30` }}>
        {fileChip}
        {pending}
        <ComposerInput
          inputRef={input}
          value={text}
          onChange={setText}
          onSubmit={submit}
          onPaste={onPaste}
          placeholder={imageMode && canGenerate ? "Descreva a imagem que você quer gerar…" : pen?.armed ? "O que eu construo?" : file && (mode === "build" || mode === "workspace") ? "muda isso pra mim…"
            : !["chat", "plan", "build", "workspace"].includes(m.key) ? `Escreva para a Emma: ${m.name}…`
            : projectMode && !projectMode.builtin ? `Escreva para a Emma no modo ${projectMode.name}…`
            : mode === "build" || mode === "workspace" ? "Peça uma mudança — ela segue o plano aprovado…" : mode === "plan" ? "Descreva o que quer planejar…" : "Converse livremente…"}
        />
        <div className="flex items-center gap-1 px-2 pb-2">
          {pickers}
          {isMobile || compact ? (
            // Small screens and the Workspace's narrow chat: one + menu for camera, attachments and skills
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button data-testid="composer-plus-btn" aria-label="Adicionar" title="Câmera, anexos e skills" className={`${icon} text-fg-soft hover:text-fg-strong hover:bg-surface-raised data-[state=open]:bg-surface-raised`}>
                  <Plus className="w-5 h-5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-52 bg-tone-panel border-line" data-testid="composer-plus-menu">
                {TOUCH && (
                  <DropdownMenuItem data-testid="composer-menu-camera" onSelect={() => camera.current?.click()} className="gap-3 py-2.5">
                    <Camera className="w-4 h-4 text-fg-muted" /> Câmera
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem data-testid="composer-menu-attach" onSelect={() => picker.current?.click()} className="gap-3 py-2.5">
                  <Paperclip className="w-4 h-4 text-fg-muted" /> Anexo
                </DropdownMenuItem>
                <DropdownMenuItem data-testid="composer-menu-skills" onSelect={() => setSheet(true)} className="gap-3 py-2.5">
                  <Sparkles className="w-4 h-4 text-brand3-300" /> Skills
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            // Desktop: attachments and skills stay one click away
            <>
              <button data-testid="composer-attach-btn" onClick={() => picker.current?.click()} aria-label="Anexar arquivo" title="Anexar imagem ou arquivo"
                className={`${icon} text-fg-muted hover:text-fg-strong hover:bg-surface-raised`}>
                <Paperclip className="w-[18px] h-[18px]" />
              </button>
              <Popover>
                <PopoverTrigger asChild>
                  <button data-testid="composer-skills-btn" aria-label="Skills" className="h-9 inline-flex items-center gap-1.5 px-2.5 rounded-lg text-[12px] border border-line-strong text-fg-muted hover:text-brand3-300 hover:border-brand3-500/40 transition-colors">
                    <Sparkles className="w-3.5 h-3.5" /> {!compact && "Skills"}
                  </button>
                </PopoverTrigger>
                <PopoverContent side="top" align="start" className="w-72 p-1 bg-tone-panel border-line" data-testid="composer-skills-popover">
                  {skills.map((s) => (
                    <button key={s.id} data-testid={`composer-skill-${s.id}`} onClick={() => setSkill(s)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-left text-xs text-fg-soft hover:bg-surface-raised">
                      <SkillIcon name={s.icon} className={`w-3.5 h-3.5 ${MODES[s.mode]?.text}`} />
                      <span className="truncate">{s.name}</span>
                      <span className={`ml-auto text-[9.5px] uppercase ${MODES[s.mode]?.text}`}>{MODES[s.mode]?.label}</span>
                    </button>
                  ))}
                </PopoverContent>
              </Popover>
            </>
          )}
          {canGenerate && (
            <button data-testid="composer-image-mode-btn" onClick={() => setImageMode(!imageMode)} aria-pressed={imageMode} aria-label="Gerar imagem" title="Gerar imagem (ou comece com /imagem)"
              className={`${icon} transition-colors ${imageMode ? "bg-brand3-500/20 text-brand3-300" : "text-fg-muted hover:text-fg-strong hover:bg-surface-raised"}`}>
              <ImagePlus className="w-[18px] h-[18px]" />
            </button>
          )}
          {activeProject && (
            <button data-testid="composer-rag-toggle" onClick={() => setUseRag(!useRag)} aria-pressed={useRag} title={useRag ? "RAG ligado: usa o índice do projeto" : "RAG desligado"}
              className={`h-9 inline-flex items-center gap-1 px-2 rounded-lg text-[11px] border transition-colors ${useRag ? "border-brand2-500/40 text-brand2-300 bg-brand2-500/10" : "border-line-strong text-fg-subtle"}`}>
              <Database className="w-3.5 h-3.5" /> {!compact && "RAG"}
            </button>
          )}
          <span className="flex-1" />
          {pen && (
            <button data-testid="composer-pen-btn" onClick={pen.onToggle} aria-pressed={pen.armed}
              aria-label={pen.armed ? "Caneta armada: a próxima mensagem constrói" : "Construir com a próxima mensagem"} title={pen.armed ? "A próxima mensagem constrói (toque para desarmar)" : "Construir com a próxima mensagem"}
              className={`${icon} transition-colors ${pen.armed ? "bg-brand2-500/20 text-brand2-300 ring-1 ring-inset ring-brand2-500/50" : "text-fg-muted hover:text-fg-strong hover:bg-surface-raised"}`}>
              <PenLine className="w-[18px] h-[18px]" />
            </button>
          )}
          {(voiceEngine === "native" || voiceEngine === "browser" || (CAN_RECORD && settings?.voice.server_stt)) && (
            <button data-testid="composer-mic-btn" data-state={rec.state} onClick={toggleMic} disabled={rec.state === "transcribing"}
              aria-label={rec.state === "recording" ? "Parar gravação" : "Falar"} title={rec.state === "recording" ? "Parar e transcrever" : "Falar (voz → texto)"}
              className={`${icon} transition-colors ${rec.state === "recording" ? "bg-danger-500/20 text-danger-300 animate-pulse" : "text-fg-muted hover:text-fg-strong hover:bg-surface-raised"}`}>
              {rec.state === "transcribing" ? <Loader2 className="w-4 h-4 animate-spin" /> : rec.state === "recording" ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-[18px] h-[18px]" />}
            </button>
          )}
          {busy && onStop && !(free && canSend) ? (
            <button data-testid="chat-stop-btn" onClick={onStop} aria-label="Parar resposta" title="Parar resposta"
              className={`${icon} border-2 transition-transform active:scale-95`} style={{ borderColor: m.hex, color: m.hex }}>
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          ) : onVoice && !text.trim() && !images.length && !imageMode ? (
            // Empty box: the send button becomes "talk by voice".
            <button data-testid="voice-mode-btn" onClick={onVoice} aria-label="Conversar por voz" title="Conversar por voz"
              className={`${icon} text-white transition-transform active:scale-95`} style={{ background: m.hex }}>
              <AudioLines className="w-[18px] h-[18px] text-fg-inverse" />
            </button>
          ) : (
            <button data-testid="chat-send-btn" onClick={submit} disabled={!canSend} aria-label="Enviar" className={`${icon} text-white disabled:opacity-40 transition-transform active:scale-95`} style={{ background: m.hex }}>
              {busy && !free ? <Loader2 className="w-4 h-4 animate-spin text-fg-inverse" /> : <ArrowUp className="w-[18px] h-[18px] text-fg-inverse" />}
            </button>
          )}
        </div>
      </div>
      {skillSheets}
    </div>
  );
};
