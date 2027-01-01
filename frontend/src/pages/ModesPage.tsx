import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, ArrowDown, ArrowUp, Check, ChevronRight, Code2, Copy, FolderInput, Loader2, MoreVertical, Pencil, Plus, RotateCcw, Sparkles, Trash2, Wand2 } from "lucide-react";
import { askFirst } from "@/components/common/AskFirst";
import { PhonePage } from "@/components/common/PhonePage";
import { toast } from "@/components/ui/sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useApp } from "@/context/AppContext";
import { useIsMobile } from "@/hooks/useIsMobile";
import { api, errMsg } from "@/lib/api";
import { MODE_ICONS, modeIcon } from "@/lib/modeIcons";
import type { ActionDef, ActionTemplate, ModeSet, ModeSetTemplate } from "@/lib/types";

// Modos e ações (backend modes.py). An ACTION is one thing the Emma does: Chat, Planner and Build are the
// base ones, others derive from them. A MODE is a set of actions with a focus (valid for all of them),
// the tools it may use and its look; each project uses one mode.

type Engine = ActionDef["engine"];
type ModesListing = { modes: ModeSet[]; templates: ModeSetTemplate[] };
type ActionsListing = { actions: ActionDef[]; templates: ActionTemplate[] };
const BASE: Record<Engine, { label: string; hint: string }> = {
  chat: { label: "Chat", hint: "conversa e perguntas" },
  plan: { label: "Planner", hint: "plano com aprovação única" },
  build: { label: "Build", hint: "constrói o plano aprovado" },
};
const TOOLS: Record<string, string> = { android: "Android", pc: "PC", web: "Web", lights: "Lâmpadas", reminders: "Lembretes", terminal: "Terminal" };
const COLORS = ["#818cf8", "#34d399", "#22d3ee", "#fbbf24", "#f472b6", "#a78bfa", "#fb7185", "#facc15", "#94a3b8"];

const MODE_FIELDS = ["name", "tagline", "icon", "color", "focus", "actions", "tools", "auto_switch", "template"] as const;
type ModeDraft = Pick<ModeSet, (typeof MODE_FIELDS)[number]>;
const pickMode = (m: Partial<ModeSet>): ModeDraft => Object.fromEntries(MODE_FIELDS.map((f) => [f, (m as any)[f]])) as ModeDraft;
const BLANK_MODE: ModeDraft = { name: "", tagline: "", icon: "Sparkles", color: "#f472b6", focus: "", actions: ["chat"], tools: [], auto_switch: true, template: "" };

const ACTION_FIELDS = ["name", "tagline", "icon", "color", "engine", "instructions", "files", "terminal", "context", "ask", "approval", "template"] as const;
type ActionDraft = Pick<ActionDef, (typeof ACTION_FIELDS)[number]>;
const pickAction = (a: Partial<ActionDef>): ActionDraft => Object.fromEntries(ACTION_FIELDS.map((f) => [f, (a as any)[f]])) as ActionDraft;
const BLANK_ACTION: ActionDraft = { name: "", tagline: "", icon: "Sparkles", color: "#facc15", engine: "chat", instructions: "", files: false, terminal: false, context: true, ask: false, approval: "plan", template: "" };

const Chip = ({ children, tone = "slate" }: { children: React.ReactNode; tone?: "slate" | "amber" }) => (
  <span className={`inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] border ${tone === "amber" ? "border-warn-500/30 bg-warn-500/10 text-warn-200" : "border-line bg-surface/70 text-fg-muted"}`}>{children}</span>
);

const BigIcon = ({ icon, color }: { icon: string; color: string }) => {
  const Icon = modeIcon(icon);
  return (
    <span className="w-11 h-11 shrink-0 grid place-items-center rounded-xl" style={{ background: `${color}1f`, boxShadow: `inset 0 0 0 1px ${color}55` }}>
      <Icon className="w-5 h-5" style={{ color }} />
    </span>
  );
};

/** An action as a small colored pill (in a mode's flow). */
const ActionPill = ({ a }: { a?: ActionDef }) => {
  if (!a) return null;
  const I = modeIcon(a.icon);
  return (
    <span className="inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] border" style={{ color: a.color, borderColor: `${a.color}55`, background: `${a.color}12` }}>
      <I className="w-3 h-3" /> {a.name}
    </span>
  );
};

const Menu = ({ testid, children }: { testid: string; children: React.ReactNode }) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button aria-label="Mais" data-testid={testid} className="w-8 h-8 -mr-2 -mt-1 grid place-items-center rounded-md text-fg-subtle hover:text-fg"><MoreVertical className="w-4 h-4" /></button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="pg-menu bg-surface-sunken border-line text-fg">{children}</DropdownMenuContent>
  </DropdownMenu>
);

const TABS = [["modes", "Modos"], ["actions", "Ações"]] as const;

export default function ModesPage() {
  const phone = useIsMobile();
  const { activeProject, refreshRecipes, refreshProjects } = useApp();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "acoes" ? "actions" : "modes";
  const [modes, setModes] = useState<ModesListing | null>(null);
  const [actions, setActions] = useState<ActionsListing | null>(null);
  const [editMode, setEditMode] = useState<{ key: string | null; draft: ModeDraft; builtin: boolean } | null>(null);
  const [editAction, setEditAction] = useState<{ key: string | null; draft: ActionDraft; builtin: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const [m, a] = await Promise.all([api.get<ModesListing>("/modes"), api.get<ActionsListing>("/action-defs")]);
      setModes(m.data);
      setActions(a.data);
    } catch (e) {
      toast.error(errMsg(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  // What changes here also changes the chat (its actions, colors, focus).
  const changed = async () => {
    await load();
    refreshRecipes();
  };
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      await changed();
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const byKey = Object.fromEntries((actions?.actions ?? []).map((a) => [a.key, a]));
  const builds = (m: { actions: string[] }) => m.actions.some((k) => byKey[k]?.files || byKey[k]?.terminal);
  const currentMode = activeProject ? activeProject.mode || "padrao" : null;

  const moveProjectTo = (m: ModeSet) => run(async () => {
    await api.patch(`/projects/${activeProject!.id}`, { mode: m.key });
    await refreshProjects();
  }, `${activeProject!.name} agora usa o modo ${m.name}`);

  const create = () => (tab === "actions" ? setEditAction({ key: null, draft: BLANK_ACTION, builtin: false }) : setEditMode({ key: null, draft: BLANK_MODE, builtin: false }));
  const pick = (k: string) => setParams(k === "actions" ? { tab: "acoes" } : {}, { replace: true });
  const body = (
    <>
      <p className="text-sm text-fg-muted mt-3 max-w-xl">
        {tab === "actions"
          ? "As ações são o que a Emma sabe fazer. Chat, Planner e Build são as de base; você cria outras a partir delas e coloca nos modos."
          : <>Um modo é um conjunto de ações com um foco. Cada projeto usa um modo{activeProject && <> — o <span className="text-fg">{activeProject.name}</span> está no modo <span className="text-fg">{modes?.modes.find((m) => m.key === currentMode)?.name ?? "…"}</span></>}.</>}
      </p>

      {!modes || !actions ? (
        <Loader2 className="mt-6 w-5 h-5 animate-spin text-fg-subtle" />
      ) : tab === "modes" ? (
        <>
          <section className="mt-6 grid gap-3 sm:grid-cols-2">
            {modes.modes.map((m) => (
              <article key={m.key} data-testid={`mode-card-${m.key}`} data-current={m.key === currentMode}
                className="rounded-2xl border border-line-strong/80 bg-surface-sunken/60 p-4" style={{ boxShadow: `inset 3px 0 0 ${m.color}`, ...(m.key === currentMode ? { borderColor: `${m.color}88` } : {}) }}>
                <div className="flex items-start gap-3">
                  <BigIcon icon={m.icon} color={m.color} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[15px] font-semibold text-fg-strong truncate">{m.name}</h2>
                      {m.builtin && <span className="text-[10px] uppercase tracking-wider text-fg-subtle">de fábrica</span>}
                    </div>
                    <p className="text-xs text-fg-muted mt-0.5 leading-snug line-clamp-2">{m.focus || m.tagline}</p>
                  </div>
                  <Menu testid={`mode-menu-${m.key}`}>
                    <DropdownMenuItem onSelect={() => setEditMode({ key: m.key, draft: pickMode(m), builtin: m.builtin })} data-testid={`mode-edit-${m.key}`}><Pencil className="w-3.5 h-3.5 mr-2" /> Editar</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setEditMode({ key: null, draft: { ...pickMode(m), name: `${m.name} (cópia)`.slice(0, 40), template: "" }, builtin: false })}><Copy className="w-3.5 h-3.5 mr-2" /> Duplicar</DropdownMenuItem>
                    {activeProject && m.key !== currentMode && (
                      <DropdownMenuItem onSelect={() => moveProjectTo(m)} data-testid={`mode-use-${m.key}`}><FolderInput className="w-3.5 h-3.5 mr-2" /> Usar em {activeProject.name}</DropdownMenuItem>
                    )}
                    {m.builtin ? (
                      <DropdownMenuItem onSelect={() => run(() => api.post(`/modes/${m.key}/reset`), `${m.name} voltou ao original`)}><RotateCcw className="w-3.5 h-3.5 mr-2" /> Voltar ao original</DropdownMenuItem>
                    ) : (
                      <>
                        <DropdownMenuSeparator className="bg-surface-raised" />
                        <DropdownMenuItem className="text-danger-300" data-testid={`mode-delete-${m.key}`}
                          onSelect={async () => (await askFirst({ title: `Apagar o modo "${m.name}"?`, text: "Os projetos dele passam para o modo Projeto; as conversas continuam." })) && run(async () => { await api.delete(`/modes/${m.key}`); await refreshProjects(); })}>
                          <Trash2 className="w-3.5 h-3.5 mr-2" /> Apagar
                        </DropdownMenuItem>
                      </>
                    )}
                  </Menu>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {m.actions.map((k, i) => (
                    <span key={k} className="inline-flex items-center gap-1">
                      {i > 0 && <ChevronRight className="w-3 h-3 text-fg-faint" />}
                      <ActionPill a={byKey[k]} />
                    </span>
                  ))}
                  {builds(m) && <Chip><Code2 className="w-3 h-3" /> Workspace</Chip>}
                  {m.tools.filter((t) => TOOLS[t]).map((t) => <Chip key={t}>{TOOLS[t]}</Chip>)}
                  {!m.auto_switch && <Chip tone="amber">troca de ação só manual</Chip>}
                </div>
                {!!m.projects?.length && <p className="mt-2 text-[11px] text-fg-subtle truncate">Usado em: <span className="text-fg-soft">{m.projects.join(", ")}</span></p>}
              </article>
            ))}
          </section>
          <Templates items={modes.templates.filter((t) => !t.added)} sub={(t) => t.actions.map((k) => byKey[k]?.name ?? k).join(" · ")}
            onAdd={(t) => run(() => api.post(`/modes/templates/${t.key}`), `${t.name} adicionado. Use num projeto pelo menu do cartão.`)} kind="mode" />
        </>
      ) : (
        <>
          <section className="mt-6 grid gap-3 sm:grid-cols-2">
            {actions.actions.map((a) => (
              <article key={a.key} data-testid={`action-card-def-${a.key}`} className="rounded-2xl border border-line-strong/80 bg-surface-sunken/60 p-4" style={{ boxShadow: `inset 3px 0 0 ${a.color}` }}>
                <div className="flex items-start gap-3">
                  <BigIcon icon={a.icon} color={a.color} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[15px] font-semibold text-fg-strong truncate">{a.name}</h2>
                      <span className="text-[10px] uppercase tracking-wider text-fg-subtle shrink-0">{a.builtin ? "base" : `derivada do ${BASE[a.engine].label}`}</span>
                    </div>
                    <p className="text-xs text-fg-muted mt-0.5 truncate">{a.tagline}</p>
                  </div>
                  <Menu testid={`action-menu-${a.key}`}>
                    <DropdownMenuItem onSelect={() => setEditAction({ key: a.key, draft: pickAction(a), builtin: a.builtin })} data-testid={`action-edit-${a.key}`}><Pencil className="w-3.5 h-3.5 mr-2" /> Editar</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setEditAction({ key: null, draft: { ...pickAction(a), name: `${a.name} (cópia)`.slice(0, 40), template: "" }, builtin: false })}><Copy className="w-3.5 h-3.5 mr-2" /> Derivar</DropdownMenuItem>
                    {a.builtin ? (
                      <DropdownMenuItem onSelect={() => run(() => api.post(`/action-defs/${a.key}/reset`), `${a.name} voltou ao original`)}><RotateCcw className="w-3.5 h-3.5 mr-2" /> Voltar ao original</DropdownMenuItem>
                    ) : (
                      <>
                        <DropdownMenuSeparator className="bg-surface-raised" />
                        <DropdownMenuItem className="text-danger-300" data-testid={`action-delete-${a.key}`}
                          onSelect={async () => (await askFirst({ title: `Apagar a ação "${a.name}"?`, text: "Ela sai dos modos que a usam." })) && run(() => api.delete(`/action-defs/${a.key}`))}>
                          <Trash2 className="w-3.5 h-3.5 mr-2" /> Apagar
                        </DropdownMenuItem>
                      </>
                    )}
                  </Menu>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {a.files && <Chip>Arquivos · {a.approval === "plan" ? "pelo plano" : "por arquivo"}</Chip>}
                  {a.terminal && <Chip>Terminal</Chip>}
                  {a.context && <Chip>Contexto</Chip>}
                  {a.ask && <Chip>Perguntas</Chip>}
                </div>
                {!!a.modes?.length && <p className="mt-2 text-[11px] text-fg-subtle truncate">Nos modos: <span className="text-fg-soft">{a.modes.join(", ")}</span></p>}
              </article>
            ))}
          </section>
          <Templates items={actions.templates.filter((t) => !t.added)} sub={(t) => `derivada do ${BASE[t.engine].label}`}
            onAdd={(t) => run(() => api.post(`/action-defs/templates/${t.key}`), `${t.name} adicionada. Coloque num modo para usar.`)} kind="action" />
        </>
      )}
    </>
  );
  const editors = (
    <>
      {editMode && actions && (
        <ModeEditor key={editMode.key ?? "new"} start={editMode} actions={actions.actions} onClose={() => setEditMode(null)}
          onSave={async (d) => {
            const { data } = editMode.key ? await api.patch<ModeSet>(`/modes/${editMode.key}`, d) : await api.post<ModeSet>("/modes", d);
            await changed();
            toast.success(editMode.key ? "Modo salvo" : `${data.name} criado. Use num projeto pelo menu do cartão.`);
            setEditMode(null);
          }} />
      )}
      {editAction && (
        <ActionEditor key={editAction.key ?? "new"} start={editAction} onClose={() => setEditAction(null)}
          onSave={async (d) => {
            const { data } = editAction.key ? await api.patch<ActionDef>(`/action-defs/${editAction.key}`, d) : await api.post<ActionDef>("/action-defs", d);
            await changed();
            toast.success(editAction.key ? "Ação salva" : `${data.name} criada. Coloque num modo para usar.`);
            setEditAction(null);
          }} />
      )}
    </>
  );
  if (phone) return (
    <PhonePage title={tab === "actions" ? "Ações" : "Modos"} testid="modes-page" backId="modes-back-link"
      action={<button className="lm-ib" onClick={create} data-testid="modes-create" aria-label={tab === "actions" ? "Criar ação" : "Criar modo"}><Plus /></button>}
      below={(
        <div className="lm-trio pg-tabs" role="tablist">
          {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => pick(k)} data-testid={`modes-tab-${k}`}>{l}</button>)}
        </div>
      )}>
      {body}{editors}
    </PhonePage>
  );
  return (
    <div className="grain min-h-screen bg-tone-app text-fg" data-testid="modes-page">
      <div className="relative z-10 max-w-4xl mx-auto px-4 md:px-8 py-6 md:py-10">
        <Link to="/" data-testid="modes-back-link" className="inline-flex items-center gap-1.5 text-xs text-fg-muted hover:text-fg-strong">
          <ArrowLeft className="w-3.5 h-3.5" /> voltar ao cockpit
        </Link>
        <div className="mt-6 flex items-end gap-3">
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight">{tab === "actions" ? "Ações" : "Modos"}<span className="text-brand-400">.</span></h1>
          <button onClick={create}
            data-testid="modes-create" className="ml-auto inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-brand-500 text-white text-sm font-medium hover:bg-brand-400">
            <Plus className="w-4 h-4" /> {tab === "actions" ? "Criar ação" : "Criar modo"}
          </button>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-1 p-1 rounded-lg border border-line bg-surface-sunken/60 max-w-sm" role="tablist">
          {TABS.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} data-testid={`modes-tab-${k}`} onClick={() => pick(k)}
              className={`h-9 rounded-md text-sm transition-colors ${tab === k ? "bg-brand-500/20 text-brand-100 border border-brand-500/40" : "text-fg-muted hover:text-fg border border-transparent"}`}>
              {l}
            </button>
          ))}
        </div>
        {body}
      </div>
      {editors}
    </div>
  );
}

function Templates<T extends { key: string; name: string; tagline: string; icon: string; color: string; needs?: string }>({ items, sub, onAdd, kind }: {
  items: T[]; sub: (t: T) => string; onAdd: (t: T) => void; kind: "mode" | "action";
}) {
  if (!items.length) return null;
  return (
    <>
      <h3 className="mt-10 text-xs uppercase tracking-wider text-fg-subtle">Modelos prontos</h3>
      <section className="mt-3 grid gap-3 sm:grid-cols-3">
        {items.map((t) => (
          <article key={t.key} className="rounded-2xl border border-dashed border-line bg-surface-sunken/20 p-4 flex flex-col gap-3" data-testid={`${kind}-template-${t.key}`}>
            <div className="flex items-center gap-3">
              <BigIcon icon={t.icon} color={t.color} />
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-fg">{t.name}</h4>
                <p className="text-[11px] text-fg-subtle truncate">{sub(t)}</p>
              </div>
            </div>
            <p className="text-xs text-fg-muted leading-relaxed flex-1">{t.tagline}</p>
            {t.needs && <Chip tone="amber"><AlertTriangle className="w-3 h-3" /> {t.needs}</Chip>}
            <button onClick={() => onAdd(t)} data-testid={`${kind}-template-add-${t.key}`}
              className="h-9 rounded-lg border border-line-strong text-xs text-fg hover:bg-surface-raised/60 inline-flex items-center justify-center gap-1.5">
              <Plus className="w-3.5 h-3.5" /> Adicionar
            </button>
          </article>
        ))}
      </section>
    </>
  );
}

// ---------- shared editor pieces ----------
const Field = ({ label, children }: { label: React.ReactNode; children: React.ReactNode }) => (
  <div className="space-y-1"><label className="text-xs text-fg-muted">{label}</label>{children}</div>
);
const inputCls = "w-full h-10 rounded-lg bg-surface border border-line px-3 text-sm text-fg-strong focus:outline-none focus:border-brand-500";

const Look = ({ icon, color, onIcon, onColor }: { icon: string; color: string; onIcon: (i: string) => void; onColor: (c: string) => void }) => (
  <>
    <div className="flex flex-wrap gap-1.5">
      {Object.keys(MODE_ICONS).map((n) => {
        const I = MODE_ICONS[n];
        return (
          <button key={n} onClick={() => onIcon(n)} aria-label={n}
            className={`w-8 h-8 grid place-items-center rounded-lg border ${icon === n ? "border-brand-500/60 bg-brand-500/10 text-brand-100" : "border-line text-fg-muted hover:text-fg"}`}>
            <I className="w-4 h-4" />
          </button>
        );
      })}
    </div>
    <div className="flex flex-wrap gap-1.5 items-center">
      {COLORS.map((c) => (
        <button key={c} onClick={() => onColor(c)} aria-label={c}
          className={`w-6 h-6 rounded-full ${color === c ? "ring-2 ring-offset-2 ring-offset-slate-950" : ""}`} style={{ background: c, ["--tw-ring-color" as any]: c }} />
      ))}
    </div>
  </>
);

const Describe = ({ kind, onDraft }: { kind: "mode" | "action"; onDraft: (d: any) => void }) => {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const { data } = await api.post("/modes/draft", { description: text, kind });
      onDraft(data);
      toast.success(`A Emma montou ${kind === "mode" ? "o modo" : "a ação"}: revise e salve`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-xl border border-brand-500/30 bg-brand-500/5 p-3 space-y-2">
      <label className="flex items-center gap-1.5 text-xs text-brand-200"><Wand2 className="w-3.5 h-3.5" /> Descreva {kind === "mode" ? "o modo" : "a ação"}</label>
      <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} data-testid={`${kind}-describe`}
        placeholder={kind === "mode" ? "Ex.: um modo que me ensina inglês com quiz e revisa o que eu errei" : "Ex.: uma ação que revisa o capítulo e aponta furos na história"}
        className="w-full resize-none bg-transparent text-sm text-fg-strong placeholder:text-fg-subtle focus:outline-none" />
      <button onClick={go} disabled={text.trim().length < 3 || busy} data-testid={`${kind}-draft`}
        className="h-8 px-3 rounded-lg bg-brand-500 text-white text-xs inline-flex items-center gap-1.5 disabled:opacity-50">
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Montar com a Emma
      </button>
    </div>
  );
};

const Footer = ({ onClose, onSave, disabled, label }: { onClose: () => void; onSave: () => Promise<void>; disabled: boolean; label: string }) => {
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await onSave();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex justify-end gap-2 pt-2 pg-foot">
      <button onClick={onClose} className="h-9 px-4 rounded-lg text-sm text-fg-muted hover:text-fg">Cancelar</button>
      <button onClick={save} disabled={disabled || busy} data-testid="editor-save"
        className="h-9 px-4 rounded-lg bg-brand-500 text-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5">
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {label}
      </button>
    </div>
  );
};

// ---------- the mode editor: focus, actions in the order of the flow, tools ----------
function ModeEditor({ start, actions, onClose, onSave }: {
  start: { key: string | null; draft: ModeDraft; builtin: boolean }; actions: ActionDef[]; onClose: () => void; onSave: (d: ModeDraft) => Promise<void>;
}) {
  const phone = useIsMobile();
  const [d, setD] = useState<ModeDraft>(start.draft);
  const set = (p: Partial<ModeDraft>) => setD((x) => ({ ...x, ...p }));
  const byKey = Object.fromEntries(actions.map((a) => [a.key, a]));
  const chosen = d.actions.filter((k) => byKey[k]);
  const engines = new Set(chosen.map((k) => byKey[k].engine));
  const problem = !chosen.length ? "Escolha pelo menos uma ação" : engines.has("build") && !engines.has("plan") ? "O Build precisa do Planner no mesmo modo" : "";
  const flip = (k: string) => set({ actions: d.actions.includes(k) ? d.actions.filter((x) => x !== k) : [...d.actions, k] });
  const move = (k: string, dir: -1 | 1) => {
    const list = [...chosen];
    const i = list.indexOf(k);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    set({ actions: list });
  };
  // The chosen ones first, in their order; then the rest.
  const ordered = [...chosen.map((k) => byKey[k]), ...actions.filter((a) => !d.actions.includes(a.key))];
  const files = chosen.some((k) => byKey[k].files || byKey[k].terminal);
  const hasPlanner = engines.has("chat") && engines.has("plan");

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={`${phone ? "lm lm-cfg pg-dlg " : ""}max-w-xl max-h-[90vh] overflow-y-auto bg-surface-sunken border-line`} data-testid="mode-editor">
        <DialogHeader>
          <DialogTitle className="text-fg-strong">{start.key ? `Editar ${start.draft.name}` : "Criar modo"}</DialogTitle>
          <DialogDescription className="text-fg-subtle">Um foco e as ações que ele usa. As mudanças valem para as próximas mensagens.</DialogDescription>
        </DialogHeader>
        {!start.key && <Describe kind="mode" onDraft={(x) => setD({ ...BLANK_MODE, ...x })} />}
        <div className="space-y-4">
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <Field label="Nome"><input value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={40} data-testid="mode-name" className={inputCls} /></Field>
            <Field label="Ícone"><BigIcon icon={d.icon} color={d.color} /></Field>
          </div>
          <Field label={<>Categoria <span className="text-fg-faint">(ex.: "Escrita criativa")</span></>}>
            <input value={d.tagline} onChange={(e) => set({ tagline: e.target.value })} maxLength={90} className={inputCls} />
          </Field>
          <Look icon={d.icon} color={d.color} onIcon={(icon) => set({ icon })} onColor={(color) => set({ color })} />
          <Field label={<>Foco do modo <span className="text-fg-faint">(vale para todas as ações; ela recusa o que fugir dele)</span></>}>
            <textarea rows={5} value={d.focus} onChange={(e) => set({ focus: e.target.value })} maxLength={6000} data-testid="mode-focus"
              placeholder="Ex.: Você é minha parceira de escrita nesta história. Guarde personagens, lugares e regras do mundo. Proponha, não decida por mim."
              className="w-full rounded-lg bg-surface border border-line px-3 py-2 text-sm text-fg-strong focus:outline-none focus:border-brand-500" />
          </Field>
          <div className="space-y-1.5">
            <label className="text-xs text-fg-muted">Ações, na ordem do fluxo</label>
            {ordered.map((a) => {
              const on = d.actions.includes(a.key);
              const I = modeIcon(a.icon);
              const i = chosen.indexOf(a.key);
              return (
                <div key={a.key} className="flex items-center gap-2 rounded-lg border pl-3 pr-1.5 min-h-12" data-testid={`mode-action-${a.key}`} data-on={on}
                  style={{ borderColor: on ? `${a.color}66` : "#1e293b", background: on ? `${a.color}0f` : undefined }}>
                  <button onClick={() => flip(a.key)} className="flex-1 min-w-0 flex items-center gap-3 py-2 text-left">
                    <I className="w-4 h-4 shrink-0" style={{ color: a.color }} />
                    <span className="text-sm text-fg-strong shrink-0">{a.name}</span>
                    <span className="text-[11px] text-fg-subtle truncate">{a.builtin ? BASE[a.engine].hint : `derivada do ${BASE[a.engine].label}`}</span>
                  </button>
                  {on && chosen.length > 1 && (
                    <span className="flex">
                      <button onClick={() => move(a.key, -1)} disabled={i === 0} aria-label="Subir" className="w-7 h-7 grid place-items-center text-fg-muted disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button>
                      <button onClick={() => move(a.key, 1)} disabled={i === chosen.length - 1} aria-label="Descer" className="w-7 h-7 grid place-items-center text-fg-muted disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button>
                    </span>
                  )}
                  <button onClick={() => flip(a.key)} aria-label={on ? "Tirar" : "Pôr"} className="w-7 h-7 grid place-items-center">
                    <span className="w-5 h-5 rounded grid place-items-center border" style={on ? { background: a.color, borderColor: a.color, color: "#0b0a14" } : { borderColor: "#475569" }}>
                      {on && <Check className="w-3.5 h-3.5" />}
                    </span>
                  </button>
                </div>
              );
            })}
            <p className={`text-[11px] ${problem ? "text-warn-300" : "text-fg-subtle"}`} data-testid="mode-actions-hint">
              {problem || (files ? "Com o Build, o projeto ganha o Workspace." : "Sem ações que criam arquivos: o projeto não mostra o Workspace.")}
            </p>
          </div>
          {hasPlanner && (
            <button onClick={() => set({ auto_switch: !d.auto_switch })} data-testid="mode-auto-switch" data-on={d.auto_switch} role="switch" aria-checked={d.auto_switch}
              className={`w-full flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${d.auto_switch ? "border-brand-500/60 bg-brand-500/10" : "border-line hover:border-line-strong"}`}>
              <span className="flex-1 min-w-0">
                <span className={`block text-sm ${d.auto_switch ? "text-brand-100" : "text-fg-soft"}`}>Trocar de ação sozinha</span>
                <span className="block text-[11px] text-fg-subtle leading-tight">Do Chat ela passa para o Planner quando você pede o plano. Desligado, só você troca.</span>
              </span>
              <span className={`relative w-9 h-5 rounded-full shrink-0 transition-colors ${d.auto_switch ? "bg-brand-500" : "bg-surface-hover"}`}>
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${d.auto_switch ? "left-[18px]" : "left-0.5"}`} />
              </span>
            </button>
          )}
          <div className="space-y-1.5">
            <label className="text-xs text-fg-muted">Ferramentas</label>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(TOOLS).map(([t, label]) => {
                const sel = d.tools.includes(t);
                return (
                  <button key={t} onClick={() => set({ tools: sel ? d.tools.filter((x) => x !== t) : [...d.tools, t] })} data-testid={`mode-tool-${t}`}
                    className={`h-8 px-3 rounded-lg text-xs border transition-colors ${sel ? "border-brand-500/50 bg-brand-500/15 text-brand-100" : "border-line text-fg-muted hover:text-fg"}`}>
                    {label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-fg-subtle">O Terminal deixa o Build rodar comandos (cada um com Negar / Permitir / Permitir sempre).</p>
          </div>
        </div>
        <Footer onClose={onClose} onSave={() => onSave({ ...d, actions: chosen })} disabled={!d.name.trim() || !!problem} label="Salvar modo" />
      </DialogContent>
    </Dialog>
  );
}

// ---------- the action editor: a base and how it works ----------
function ActionEditor({ start, onClose, onSave }: {
  start: { key: string | null; draft: ActionDraft; builtin: boolean }; onClose: () => void; onSave: (d: ActionDraft) => Promise<void>;
}) {
  const phone = useIsMobile();
  const [d, setD] = useState<ActionDraft>(start.draft);
  const set = (p: Partial<ActionDraft>) => setD((x) => ({ ...x, ...p }));
  const Toggle = ({ on, label, hint, onClick, testid }: { on: boolean; label: string; hint: string; onClick: () => void; testid: string }) => (
    <button onClick={onClick} data-testid={testid} data-on={on}
      className={`rounded-lg border px-3 py-2 text-left transition-colors ${on ? "border-brand-500/60 bg-brand-500/10" : "border-line hover:border-line-strong"}`}>
      <div className={`text-sm ${on ? "text-brand-100" : "text-fg-soft"}`}>{label}</div>
      <div className="text-[11px] text-fg-subtle leading-tight">{hint}</div>
    </button>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={`${phone ? "lm lm-cfg pg-dlg " : ""}max-w-xl max-h-[90vh] overflow-y-auto bg-surface-sunken border-line`} data-testid="action-editor">
        <DialogHeader>
          <DialogTitle className="text-fg-strong">{start.key ? `Editar ${start.draft.name}` : "Criar ação"}</DialogTitle>
          <DialogDescription className="text-fg-subtle">Uma ação parte de uma base (Chat, Planner ou Build) e ganha instruções próprias.</DialogDescription>
        </DialogHeader>
        {!start.key && <Describe kind="action" onDraft={(x) => setD({ ...BLANK_ACTION, ...x })} />}
        <div className="space-y-4">
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <Field label="Nome"><input value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={40} data-testid="action-name" className={inputCls} /></Field>
            <Field label="Ícone"><BigIcon icon={d.icon} color={d.color} /></Field>
          </div>
          <Field label="O que ela faz"><input value={d.tagline} onChange={(e) => set({ tagline: e.target.value })} maxLength={90} className={inputCls} /></Field>
          <Look icon={d.icon} color={d.color} onIcon={(icon) => set({ icon })} onColor={(color) => set({ color })} />
          <Field label={`Base${start.builtin ? " (fixa nas ações de base)" : ""}`}>
            <div className="grid grid-cols-3 gap-1.5">
              {(Object.keys(BASE) as Engine[]).map((e) => (
                <button key={e} onClick={() => !start.builtin && set({ engine: e, ...(e === "build" ? { files: true } : {}) })} disabled={start.builtin && e !== d.engine} data-testid={`action-engine-${e}`}
                  className={`rounded-lg border px-2 py-2 text-left transition-colors disabled:opacity-40 ${d.engine === e ? "border-brand-500/60 bg-brand-500/10" : "border-line hover:border-line-strong"}`}>
                  <div className={`text-sm ${d.engine === e ? "text-brand-100" : "text-fg-soft"}`}>{BASE[e].label}</div>
                  <div className="text-[11px] text-fg-subtle leading-tight">{BASE[e].hint}</div>
                </button>
              ))}
            </div>
          </Field>
          <Field label="Instruções">
            <textarea rows={5} value={d.instructions} onChange={(e) => set({ instructions: e.target.value })} maxLength={6000} data-testid="action-instructions"
              placeholder="Como a Emma age nesta ação (o foco do modo vem junto)"
              className="w-full rounded-lg bg-surface border border-line px-3 py-2 text-sm text-fg-strong focus:outline-none focus:border-brand-500" />
          </Field>
          <div className="space-y-1.5">
            <label className="text-xs text-fg-muted">O que ela pode fazer</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              <Toggle on={d.files} label="Arquivos" hint="criar e editar no projeto" onClick={() => set({ files: !d.files })} testid="action-cap-files" />
              <Toggle on={d.terminal} label="Terminal" hint="comandos, se o modo tiver" onClick={() => set({ terminal: !d.terminal })} testid="action-cap-terminal" />
              <Toggle on={d.context} label="Contexto" hint="RAG e memórias do projeto" onClick={() => set({ context: !d.context })} testid="action-cap-context" />
              <Toggle on={d.ask} label="Perguntas" hint="cartão de escolhas" onClick={() => set({ ask: !d.ask })} testid="action-cap-ask" />
            </div>
          </div>
          {d.files && d.engine !== "build" && (
            <div className="space-y-1.5">
              <label className="text-xs text-fg-muted">Aprovação das mudanças de arquivo</label>
              <div className="grid grid-cols-2 gap-1.5">
                <Toggle on={d.approval === "plan"} label="Juntas" hint="aprova uma vez, ela grava tudo" onClick={() => set({ approval: "plan" })} testid="action-approval-plan" />
                <Toggle on={d.approval === "file"} label="Por arquivo" hint="cada arquivo com o seu Aprovar" onClick={() => set({ approval: "file" })} testid="action-approval-file" />
              </div>
            </div>
          )}
        </div>
        <Footer onClose={onClose} onSave={() => onSave(d)} disabled={!d.name.trim()} label="Salvar ação" />
      </DialogContent>
    </Dialog>
  );
}
