import { useState } from "react";
import { ArrowRight, Brain, Copy, GitCommitHorizontal, Github, Hammer, KeyRound, UploadCloud, DownloadCloud, AlarmClock, AlertTriangle, AppWindow, Ban, FilePen, FileText, FolderPlus, FolderTree, Trash2, Bell, BellOff, BellRing, CalendarClock, CalendarX, Lightbulb, ListChecks, Palette, SquareTerminal, Lock, MonitorUp, Power, Volume1, CalendarPlus, ChevronRight, FileDiff, Flashlight, GitBranch, Play, Square, SearchCode, Globe, Link2, Loader2, Search, Settings, ShieldQuestion, Sun, Timer, Volume2, Wrench } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { toast } from "@/components/ui/sonner";
import type { ToolUse } from "@/lib/types";

export const TOOL_ICONS: Record<string, typeof Search> = {
  web_search: Search, web_fetch: Globe, open_app: AppWindow, open_link: Link2, set_alarm: AlarmClock, set_timer: Timer,
  add_calendar_event: CalendarPlus, flashlight: Flashlight, set_brightness: Sun, set_volume: Volume2, open_settings: Settings,
  create_reminder: Bell, list_reminders: ListChecks, cancel_reminder: BellOff,
  pc_power: Power, pc_lock: Lock, pc_volume: Volume1, pc_open: MonitorUp, pc_notify: BellRing,
  light_list: Lightbulb, light_power: Lightbulb, light_set: Palette, light_schedule: CalendarClock, light_cancel: CalendarX,
  read_terminal: SquareTerminal, run_command: SquareTerminal, run_app: Play, app_health: MonitorUp, app_logs: SquareTerminal, stop_app: Square,
  list_files: FolderTree, read_file: FileText, write_file: FilePen, edit_file: FilePen, delete_file: Trash2,
  list_projects: FolderTree, create_project: FolderPlus,
  git_clone: DownloadCloud, search_code: SearchCode, git_status: GitBranch, git_diff: FileDiff,
  copy_file: Copy, move_file: ArrowRight, git_commit: GitCommitHorizontal, git_branch: GitBranch, git_pull: DownloadCloud, git_push: UploadCloud,
  remember: Brain, forget_memory: Brain, github_repo: Github, github_secret: KeyRound, github_build: Hammer,
};
const pathOf = (t: ToolUse) => String(t.args.caminho ?? t.args.path ?? "");
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};
const DOING: Record<string, string> = {
  remember: "Guardando na memória…", forget_memory: "Procurando na memória…", git_clone: "Clonando o repositório…", git_commit: "Fazendo o commit…", git_branch: "Trocando de ramo…", git_pull: "Trazendo do GitHub…", git_push: "Enviando ao GitHub…",
  github_repo: "Criando o repositório…", github_secret: "Criando o segredo…", github_build: "Acompanhando o build no GitHub…",
};
// What she asks for before doing, with the exact thing shown below it.
const ASKS: Record<string, string> = {
  run_command: "A Emma quer rodar:", run_app: "A Emma quer abrir o app:", git_commit: "A Emma quer fazer um commit:", git_branch: "A Emma quer trocar de ramo:",
  remember: "A Emma quer guardar na memória:", forget_memory: "A Emma quer apagar da memória:",
  git_clone: "A Emma quer clonar:", git_pull: "A Emma quer trazer do GitHub:", git_push: "A Emma quer enviar ao GitHub:", github_repo: "A Emma quer um repositório no GitHub:",
  delete_file: "A Emma quer apagar um arquivo:", create_project: "A Emma quer criar um projeto:", open_app: "A Emma quer abrir um aplicativo:", open_link: "A Emma quer abrir um link:",
  github_secret: "A Emma quer criar um segredo no GitHub:", github_build: "A Emma quer iniciar um build no GitHub:",
};
// While a tool runs: what it is doing right now.
export const running = (t: ToolUse) => {
  if (t.name === "web_search") return `Pesquisando "${t.args.query ?? ""}"…`;
  if (t.name === "web_fetch") return `Lendo ${host(String(t.args.url ?? ""))}…`;
  if (t.name === "open_app") return `Abrindo ${t.args.name ?? "app"}…`;
  if (t.name.startsWith("pc_")) return "No computador…";
  if (t.name.startsWith("light_")) return "Falando com a lâmpada…";
  if (t.name === "run_command") return `Rodando ${t.args.comando ?? "o comando"}…`;
  if (t.name === "run_app") return "Abrindo o app…";
  if (t.name === "app_health") return "Conferindo o app…";
  if (t.name === "app_logs") return "Lendo os registros do app…";
  if (t.name === "stop_app") return "Parando o app…";
  if (t.name === "read_terminal") return "Lendo o terminal…";
  if (t.name === "list_projects") return "Olhando os projetos…";
  if (t.name === "create_project") return `Criando o projeto ${t.args.nome ?? ""}…`;
  if (t.name === "list_files") return "Olhando os arquivos…";
  if (t.name === "read_file") return `Lendo ${pathOf(t)}…`;
  if (t.name === "edit_file") return `Editando ${pathOf(t)}…`;
  if (t.name === "write_file") return `Escrevendo ${pathOf(t)}…`;
  if (t.name === "delete_file") return `Apagando ${pathOf(t)}…`;
  if (t.name === "search_code") return `Procurando "${t.args.texto ?? ""}"…`;
  if (t.name === "copy_file") return `Copiando ${t.args.de ?? "arquivos"}…`;
  if (t.name === "move_file") return `Movendo ${t.args.de ?? "arquivos"}…`;
  if (DOING[t.name]) return DOING[t.name];
  if (t.name.startsWith("git_")) return "Olhando o Git…";
  return "No celular…";
};
const minutes = (m: unknown) => (Number(m) > 0 ? `em ${Number(m) >= 60 && Number(m) % 60 === 0 ? `${Number(m) / 60} h` : `${m} min`}` : "agora");
const argsPreview = (t: ToolUse) => {
  const a = t.args;
  if (ASKS[t.name] && t.name !== "delete_file") return t.confirm?.shown || String(a.comando ?? a.nome ?? a.name ?? a.url ?? "");
  if (t.name === "delete_file") return `${pathOf(t)}${a.projeto ? ` (projeto ${a.projeto})` : ""}`;
  switch (t.name) {
    case "web_search": return `"${a.query ?? ""}"`;
    case "web_fetch": case "open_link": return String(a.url ?? "");
    case "open_app": return String(a.name ?? "");
    case "pc_power": return a.action === "cancel" ? "cancelar o desligamento agendado" : `${a.action === "restart" ? "reiniciar" : "desligar"} o computador ${minutes(a.minutes)}`;
    case "copy_file": case "move_file": return `${a.de ?? ""} → ${a.para ?? ""}`;
    case "pc_lock": return "bloquear a tela do computador";
    case "read_file": case "write_file": case "edit_file": return pathOf(t);
    case "create_project": return `criar o projeto ${a.nome ?? ""}`;
    case "list_projects": return "os projetos";
    case "list_files": return String(a.pasta || "o projeto");
    case "pc_volume": return [a.percent != null ? `volume em ${a.percent}%` : "", a.mute === true ? "mudo" : a.mute === false ? "tirar do mudo" : ""].filter(Boolean).join(", ");
    case "pc_open": return a.url ? String(a.url) : `abrir ${a.name ?? "programa"} no computador`;
    case "pc_notify": return `"${a.text ?? ""}"`;
    case "light_power": return `${a.on ? "acender" : "apagar"} ${a.device || "a luz"}`;
    case "light_set": return `${a.device || "a luz"}: ${[a.color, a.brightness != null ? `${a.brightness}%` : ""].filter(Boolean).join(", ")}`;
    case "light_schedule": return `${a.on ? "acender" : "apagar"} ${a.device || "a luz"} ${a.minutes ? `em ${a.minutes} min` : a.when ? `às ${String(a.when).slice(11, 16)}` : ""}`;
    default: return JSON.stringify(a);
  }
};

/** What she asks for, in his words, and the exact thing. */
export const asksFor = (t: ToolUse) => ({ title: ASKS[t.name]?.replace(/:$/, "") ?? `A Emma quer usar: ${t.confirm?.label ?? t.name}`, code: argsPreview(t) });

/** The same, after he answered: "apagar um arquivo: receitas.json". */
export const askedFor = (t: ToolUse) => {
  const { title, code } = asksFor({ ...t, confirm: t.confirm ?? { label: t.asked?.label ?? t.name, reason: "", shown: t.asked?.shown } });
  return [title.replace(/^A Emma quer (usar: )?/, ""), code];
};

/** A call waiting for the user's OK: the answer is paused until Permitir/Negar. */
export const ConfirmCard = ({ t, sessionId }: { t: ToolUse; sessionId: string | null }) => {
  const [busy, setBusy] = useState(false);
  const command = ASKS[t.name];
  const danger = !!t.confirm?.danger;
  const decide = async (allow: boolean, always = false) => {
    if (!sessionId) return;
    setBusy(true);
    try {
      await api.post(`/sessions/${sessionId}/tool-decision`, { call_id: t.id, allow, always });
    } catch (e) {
      toast.error(errMsg(e));
      setBusy(false);
    }
  };
  return (
    <div className="rounded-lg border border-warn-500/40 bg-warn-500/5 px-3 py-2.5 text-xs" data-testid={`tool-confirm-${t.id}`}>
      <div className="flex items-start gap-2 text-warn-200">
        <ShieldQuestion className="w-4 h-4 shrink-0 mt-0.5" />
        <div className="min-w-0">
          {command ? (
            <>
              <div>{command}</div>
              <code className="mt-1 block rounded-md bg-surface-sunken/70 px-2 py-1.5 font-mono text-[12px] text-fg break-all whitespace-pre-wrap" data-testid="confirm-command">{argsPreview(t)}</code>
              {t.confirm?.reason && <div className={`mt-1 ${danger ? "text-danger-300" : "text-warn-300/70"}`}>{danger ? `Cuidado: ${t.confirm.reason}.` : `${t.confirm.reason.charAt(0).toUpperCase()}${t.confirm.reason.slice(1)}.`}</div>}
            </>
          ) : (
            <>
              <div>
                A Lumna quer usar <b>{t.confirm?.label ?? t.name}</b>: <span className="font-mono break-all text-warn-100/90">{argsPreview(t)}</span>
              </div>
              {t.confirm?.reason && <div className="text-warn-300/70 mt-0.5">Pedindo sua confirmação porque {t.confirm.reason}.</div>}
            </>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2 mt-2 justify-end">
        <button data-testid="tool-deny-btn" disabled={busy} onClick={() => decide(false)} className="px-3 h-8 rounded-md text-fg-soft hover:bg-surface-raised disabled:opacity-50">Negar</button>
        {t.confirm?.always && <button data-testid="tool-always-btn" disabled={busy} onClick={() => decide(true, true)} className="px-3 h-8 rounded-md border border-warn-500/40 text-warn-200 hover:bg-warn-500/10 disabled:opacity-50">Permitir sempre</button>}
        <button data-testid="tool-allow-btn" disabled={busy} onClick={() => decide(true)} className="px-3 h-8 rounded-md bg-warn-500/90 hover:bg-warn-400 text-fg-inverse font-medium disabled:opacity-50 inline-flex items-center gap-1.5">
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Permitir
        </button>
      </div>
    </div>
  );
};

export const ToolRow = ({ t }: { t: ToolUse }) => {
  const [open, setOpen] = useState(false);
  const Icon = t.status === "denied" ? Ban : t.status === "error" ? AlertTriangle : TOOL_ICONS[t.name] ?? Wrench;
  const color = t.status === "error" ? "text-danger-300" : t.status === "denied" ? "text-warn-300" : "text-fg-muted";
  const sources = t.sources ?? [];
  const more = sources.length > 0 || !!t.run?.output;
  return (
    <div data-testid={`tool-row-${t.name}`}>
      <button type="button" onClick={() => more && setOpen(!open)} className={`group/tool flex items-center gap-1.5 max-w-full text-left text-xs ${color} ${more ? "hover:text-fg" : "cursor-default"}`}>
        {t.status === "running" ? <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" /> : <Icon className="w-3.5 h-3.5 shrink-0" />}
        <span className="truncate">{t.status === "running" ? running(t) : t.summary}</span>
        {more && <ChevronRight className={`w-3 h-3 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />}
      </button>
      {open && t.run && (
        <pre className="mt-1 mb-1.5 ml-5 max-h-72 overflow-auto rounded-md bg-surface-sunken/70 px-2.5 py-2 font-mono text-[11.5px] leading-5 text-fg-soft whitespace-pre-wrap break-words" data-testid="run-output">{t.run.output}</pre>
      )}
      {open && sources.length > 0 && (
        <ol className="mt-1 mb-1.5 ml-5 space-y-1" data-testid="tool-sources">
          {sources.map((s, i) => (
            <li key={i} className="text-xs leading-snug">
              <a href={s.url} target="_blank" rel="noreferrer" className="text-fg-soft hover:text-brand-200 hover:underline break-words">{s.title}</a>
              <span className="text-fg-subtle"> · {host(s.url)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};

/** What the Lumna did with her tools while answering (Modo Full). */
export const ToolTrail = ({ tools, sessionId }: { tools?: ToolUse[]; sessionId: string | null }) => {
  if (!tools?.length) return null;
  return (
    <div className="mb-2 space-y-1" data-testid="tool-trail">
      {tools.map((t) => (t.status === "confirm" ? <ConfirmCard key={t.id} t={t} sessionId={sessionId} /> : <ToolRow key={t.id} t={t} />))}
    </div>
  );
};
