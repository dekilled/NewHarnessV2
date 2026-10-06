import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Check, Copy, Loader2, Lock, MoreVertical, Pencil, Plus, RotateCcw, Sparkles, Trash2, Wand2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { MODE_ICONS, modeIcon } from "@/lib/modeIcons";
import type { ModeRecipe, ModeTemplate } from "@/lib/types";

// The modes panel (backend modes.py): every mode is a recipe — a base engine, instructions, what it
// may touch (files, terminal, the project's context), the tools it may use, how file changes are
// approved and what it depends on — switched on or off per project. Chat, Plan and Build are the
// factory ones.

type Engine = ModeRecipe["engine"];
type Listing = { modes: ModeRecipe[]; templates: ModeTemplate[]; chosen: string[] };
const ENGINES: Record<Engine, { label: string; hint: string }> = {
  chat: { label: "Conversa", hint: "conversa livre" },
  plan: { label: "Plano", hint: "planos e specs" },
  build: { label: "Execução", hint: "propõe e executa o plano" },
};
const TOOLS: Record<string, string> = { android: "Android", pc: "PC", web: "Web", lights: "Lâmpadas", reminders: "Lembretes" };
const COLORS = ["#818cf8", "#34d399", "#fbbf24", "#f472b6", "#22d3ee", "#a78bfa", "#fb7185", "#facc15", "#94a3b8"];
const FIELDS = ["name", "tagline", "icon", "color", "engine", "instructions", "files", "terminal", "context", "ask", "tools", "approval", "requires", "template"] as const;
type Draft = Pick<ModeRecipe, (typeof FIELDS)[number]>;
const pick = (r: Partial<ModeRecipe>): Draft => Object.fromEntries(FIELDS.map((f) => [f, (r as any)[f]])) as Draft;
const BLANK: Draft = { name: "", tagline: "", icon: "Sparkles", color: "#f472b6", engine: "chat", instructions: "", files: false, terminal: false, context: true, ask: false, tools: [], approval: "plan", requires: [], template: "" };

const Chip = ({ children, tone = "slate" }: { children: React.ReactNode; tone?: "slate" | "amber" }) => (
  <span className={`inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] border ${tone === "amber" ? "border-amber-500/30 bg-amber-500/10 text-amber-200" : "border-slate-800 bg-slate-900/70 text-slate-400"}`}>{children}</span>
);

const ModeIcon = ({ icon, color, dim }: { icon: string; color: string; dim?: boolean }) => {
  const Icon = modeIcon(icon);
  return (
    <span className={`w-11 h-11 shrink-0 grid place-items-center rounded-xl ${dim ? "opacity-50" : ""}`} style={{ background: `${color}1f`, boxShadow: `inset 0 0 0 1px ${color}55` }}>
      <Icon className="w-5 h-5" style={{ color }} />
    </span>
  );
};

export default function ModesPage() {
  const { projects, refreshRecipes, refreshProjects } = useApp();
  // null: the library (the app's modes, on or off in the whole app). A scope ("free" = chat livre, or a
  // project): picking which of them that project uses, saved with "Salvar".
  const [scope, setScope] = useState<string | null>(null);
  const [modes, setModes] = useState<ModeRecipe[] | null>(null);
  const [templates, setTemplates] = useState<ModeTemplate[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);  // the scope's modes being edited
  const [saved, setSaved] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<{ key: string | null; draft: Draft; builtin: boolean } | null>(null);
  const pid = scope && scope !== "free" ? scope : null;
  const scopeName = scope === "free" ? "Chat livre" : projects.find((p) => p.id === scope)?.name ?? "";

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<Listing>("/modes", { params: pid ? { project_id: pid } : {} });
      setModes(data.modes);
      setTemplates(data.templates);
      setChosen(data.chosen);
      setSaved(data.chosen);
    } catch (e) {
      toast.error(errMsg(e));
    }
  }, [pid]);
  useEffect(() => {
    load();
  }, [load]);
  // What changed here also changes the switcher of the chat.
  const changed = async () => {
    await load();
    refreshRecipes();
  };

  const setActive = async (m: ModeRecipe, active: boolean) => {
    try {
      await api.put(`/modes/${m.key}/active`, { active });
      await changed();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const pickScope = (id: string) => setScope((s) => (s === id ? null : id));
  const flip = (key: string) => setChosen((c) => (c.includes(key) ? c.filter((k) => k !== key) : [...c, key]));
  const dirty = chosen.length !== saved.length || chosen.some((k) => !saved.includes(k));
  const saveScope = async () => {
    setSaving(true);
    try {
      await api.put("/modes/scope", { project_id: pid, enabled: chosen });
      toast.success(`Modos de ${scopeName} salvos`);
      setScope(null);  // back to the library
      refreshRecipes();
      if (pid) refreshProjects();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };
  const addTemplate = async (t: ModeTemplate) => {
    try {
      const { data } = await api.post<ModeRecipe>(`/modes/templates/${t.key}`);
      await changed();
      toast.success(`${data.name} adicionado. Escolha em quais projetos usar.`);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const remove = async (m: ModeRecipe) => {
    if (!window.confirm(`Apagar o modo "${m.name}"? As conversas feitas com ele continuam.`)) return;
    try {
      await api.delete(`/modes/${m.key}`);
      await changed();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const reset = async (m: ModeRecipe) => {
    try {
      await api.post(`/modes/${m.key}/reset`);
      await changed();
      toast.success(`${m.name} voltou ao original`);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const save = async (key: string | null, draft: Draft) => {
    const { data } = key ? await api.patch<ModeRecipe>(`/modes/${key}`, draft) : await api.post<ModeRecipe>("/modes", draft);
    await changed();
    toast.success(key ? "Modo salvo" : `${data.name} criado. Escolha em quais projetos usar.`);
  };

  const list = modes ?? [];
  const names = Object.fromEntries(list.map((m) => [m.key, m.name]));
  const shown = scope ? list.filter((m) => m.active) : list;  // a project picks among the modes on in the app
  const missing = (m: ModeRecipe) => m.requires.filter((r) => !chosen.includes(r)).map((r) => names[r] ?? r);
  const activeCount = list.filter((m) => m.active).length;

  return (
    <div className="grain min-h-screen bg-tone-app text-slate-200" data-testid="modes-page">
      <div className={`relative z-10 max-w-4xl mx-auto px-4 md:px-8 py-6 md:py-10 ${scope ? "pb-28" : ""}`}>
        <Link to="/" data-testid="modes-back-link" className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-100">
          <ArrowLeft className="w-3.5 h-3.5" /> voltar ao cockpit
        </Link>
        <div className="mt-6 flex items-end gap-3">
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight">Modos<span className="text-indigo-400">.</span></h1>
          {!scope && (
            <button onClick={() => setEditing({ key: null, draft: BLANK, builtin: false })} data-testid="modes-create"
              className="ml-auto inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-indigo-500 text-white text-sm font-medium hover:bg-indigo-400">
              <Plus className="w-4 h-4" /> Criar modo
            </button>
          )}
        </div>
        <p className="text-sm text-slate-400 mt-2 max-w-xl">
          {scope
            ? <>Escolha os modos que o <span className="text-slate-200">{scopeName}</span> usa. Nada muda até você salvar.</>
            : "Cada modo é um jeito de trabalhar com a Emma. Aqui você liga e desliga os modos do app; para escolher os modos de um projeto, toque nele abaixo."}
        </p>

        <div className={`mt-6 flex flex-wrap items-center gap-2 rounded-xl border p-2 pl-3 transition-colors ${scope ? "border-indigo-500/40 bg-indigo-500/5" : "border-slate-800 bg-slate-950/50"}`} data-testid="modes-project">
          <span className="text-xs text-slate-500">Modos do projeto</span>
          <div className="flex gap-1 overflow-x-auto">
            {[{ id: "free", name: "Chat livre" }, ...projects.map((p) => ({ id: p.id, name: p.name }))].map((p) => (
              <button key={p.id} onClick={() => pickScope(p.id)} data-testid={`modes-scope-${p.id}`} data-selected={scope === p.id}
                className={`shrink-0 px-3 h-8 rounded-lg text-xs transition-colors ${scope === p.id ? "bg-indigo-500/20 text-indigo-200 border border-indigo-500/40" : "text-slate-400 border border-transparent hover:text-slate-200"}`}>
                {p.name}
              </button>
            ))}
          </div>
          <span className="ml-auto text-xs text-slate-500 pr-1" data-testid="modes-count">
            {scope ? `${chosen.filter((k) => shown.some((m) => m.key === k)).length} escolhidos` : `${activeCount} de ${list.length} ativos no app`}
          </span>
        </div>

        {!modes ? (
          <Loader2 className="mt-6 w-5 h-5 animate-spin text-slate-500" />
        ) : (
          <section className="mt-6 grid gap-3 sm:grid-cols-2">
            {shown.map((m) => {
              const picked = chosen.includes(m.key);
              const lacks = scope && picked ? missing(m) : [];
              const lit = scope ? picked : m.active;
              return (
                <article key={m.key} data-testid={`mode-card-${m.key}`} data-on={lit}
                  onClick={scope ? () => flip(m.key) : undefined}
                  className={`rounded-2xl border p-4 transition-colors ${scope ? "cursor-pointer select-none" : ""} ${lit ? "border-slate-700/80 bg-slate-950/60" : "border-slate-800/70 bg-slate-950/30"}`}
                  style={lit ? { boxShadow: `inset 3px 0 0 ${m.color}`, ...(scope ? { borderColor: `${m.color}88` } : {}) } : undefined}>
                  <div className="flex items-start gap-3">
                    <ModeIcon icon={m.icon} color={m.color} dim={!lit} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className={`text-[15px] font-semibold truncate ${lit ? "text-slate-100" : "text-slate-400"}`}>{m.name}</h2>
                        {m.builtin && <span className="text-[10px] uppercase tracking-wider text-slate-500">de fábrica</span>}
                      </div>
                      <p className="text-xs text-slate-500 truncate">{m.tagline}</p>
                    </div>
                    {scope ? (
                      <span className={`w-6 h-6 rounded-md grid place-items-center border ${picked ? "" : "border-slate-600"}`} data-testid={`mode-pick-${m.key}`}
                        style={picked ? { background: m.color, borderColor: m.color, color: "#0b0a14" } : undefined}>
                        {picked && <Check className="w-4 h-4" />}
                      </span>
                    ) : (
                      <>
                        <Switch checked={m.active} onCheckedChange={(v: boolean) => setActive(m, v)} data-testid={`mode-switch-${m.key}`} />
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button aria-label="Mais" data-testid={`mode-menu-${m.key}`} className="w-8 h-8 -mr-2 grid place-items-center rounded-md text-slate-500 hover:text-slate-200"><MoreVertical className="w-4 h-4" /></button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="bg-slate-950 border-slate-800 text-slate-200">
                            <DropdownMenuItem onSelect={() => setEditing({ key: m.key, draft: pick(m), builtin: m.builtin })} data-testid={`mode-edit-${m.key}`}><Pencil className="w-3.5 h-3.5 mr-2" /> Editar</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setEditing({ key: null, draft: { ...pick(m), name: `${m.name} (cópia)`.slice(0, 40), template: "" }, builtin: false })}><Copy className="w-3.5 h-3.5 mr-2" /> Duplicar</DropdownMenuItem>
                            {m.builtin ? (
                              <DropdownMenuItem onSelect={() => reset(m)}><RotateCcw className="w-3.5 h-3.5 mr-2" /> Voltar ao original</DropdownMenuItem>
                            ) : (
                              <>
                                <DropdownMenuSeparator className="bg-slate-800" />
                                <DropdownMenuItem className="text-rose-300" onSelect={() => remove(m)} data-testid={`mode-delete-${m.key}`}><Trash2 className="w-3.5 h-3.5 mr-2" /> Apagar</DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </>
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <Chip><span className="w-1.5 h-1.5 rounded-full" style={{ background: m.color }} /> {ENGINES[m.engine].label}</Chip>
                    {m.files && <Chip>Arquivos · {m.approval === "plan" ? "pelo plano" : "por arquivo"}</Chip>}
                    {m.terminal && <Chip>Terminal</Chip>}
                    {m.context && <Chip>Contexto</Chip>}
                    {m.ask && <Chip>Perguntas</Chip>}
                    {m.tools.filter((t) => TOOLS[t]).map((t) => <Chip key={t}>{TOOLS[t]}</Chip>)}
                    {m.requires.map((r) => <Chip key={r}><Lock className="w-3 h-3" /> depende de {names[r] ?? r}</Chip>)}
                  </div>
                  {!!lacks.length && (
                    <p className="mt-3 flex items-center gap-1.5 text-[11px] text-amber-300/90" data-testid={`mode-blocked-${m.key}`}>
                      <Lock className="w-3 h-3" /> Escolha também o {lacks.join(", ")} para este funcionar
                    </p>
                  )}
                </article>
              );
            })}
          </section>
        )}

        {!scope && !!templates.filter((t) => !t.added).length && (
          <>
            <h3 className="mt-10 text-xs uppercase tracking-wider text-slate-500">Modelos prontos</h3>
            <section className="mt-3 grid gap-3 sm:grid-cols-3">
              {templates.filter((t) => !t.added).map((t) => (
                <article key={t.key} className="rounded-2xl border border-dashed border-slate-800 bg-slate-950/20 p-4 flex flex-col gap-3" data-testid={`mode-template-${t.key}`}>
                  <div className="flex items-center gap-3">
                    <ModeIcon icon={t.icon} color={t.color} />
                    <div className="min-w-0">
                      <h4 className="text-sm font-semibold text-slate-200">{t.name}</h4>
                      <p className="text-[11px] text-slate-500">{ENGINES[t.engine].label}</p>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed flex-1">{t.tagline}</p>
                  {t.needs && <Chip tone="amber"><AlertTriangle className="w-3 h-3" /> {t.needs}</Chip>}
                  <button onClick={() => addTemplate(t)} data-testid={`mode-template-add-${t.key}`}
                    className="h-9 rounded-lg border border-slate-700 text-xs text-slate-200 hover:bg-slate-800/60 inline-flex items-center justify-center gap-1.5">
                    <Plus className="w-3.5 h-3.5" /> Adicionar
                  </button>
                </article>
              ))}
            </section>
          </>
        )}
      </div>

      {scope && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-800 bg-slate-950/95 backdrop-blur safe-bottom" data-testid="modes-save-bar">
          <div className="max-w-4xl mx-auto px-4 md:px-8 py-3 flex items-center gap-2">
            <span className="text-xs text-slate-400 truncate">Editando <span className="text-slate-100">{scopeName}</span>{dirty ? " · alterações não salvas" : ""}</span>
            <button onClick={() => setScope(null)} className="ml-auto h-9 px-4 rounded-lg text-sm text-slate-400 hover:text-slate-200" data-testid="modes-cancel">Cancelar</button>
            <button onClick={saveScope} disabled={saving || !dirty} data-testid="modes-save"
              className="h-9 px-4 rounded-lg bg-indigo-500 text-white text-sm font-medium disabled:opacity-40 inline-flex items-center gap-1.5">
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Salvar
            </button>
          </div>
        </div>
      )}

      {editing && (
        <ModeEditor key={editing.key ?? "new"} start={editing} modes={modes ?? []} onClose={() => setEditing(null)}
          onSave={async (d) => {
            await save(editing.key, d);
            setEditing(null);
          }} />
      )}
    </div>
  );
}

function ModeEditor({ start, modes, onClose, onSave }: {
  start: { key: string | null; draft: Draft; builtin: boolean }; modes: ModeRecipe[]; onClose: () => void; onSave: (d: Draft) => Promise<void>;
}) {
  const [d, setD] = useState<Draft>(start.draft);
  const [describe, setDescribe] = useState("");
  const [busy, setBusy] = useState<"" | "draft" | "save">("");
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const draftWithEmma = async () => {
    setBusy("draft");
    try {
      const { data } = await api.post<Draft>("/modes/draft", { description: describe });
      setD({ ...BLANK, ...data, requires: d.requires });
      toast.success("A Emma montou o modo: revise e salve");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  };
  const submit = async () => {
    setBusy("save");
    try {
      // Reading the terminal goes with the terminal; the factory modes keep what they had.
      const term = d.terminal || (start.builtin && start.draft.tools.includes("terminal"));
      await onSave({ ...d, tools: term ? Array.from(new Set([...d.tools, "terminal"])) : d.tools.filter((t) => t !== "terminal") });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  };
  const Toggle = ({ on, label, hint, onClick, testid }: { on: boolean; label: string; hint: string; onClick: () => void; testid: string }) => (
    <button onClick={onClick} data-testid={testid} data-on={on}
      className={`rounded-lg border px-3 py-2 text-left transition-colors ${on ? "border-indigo-500/60 bg-indigo-500/10" : "border-slate-800 hover:border-slate-700"}`}>
      <div className={`text-sm ${on ? "text-indigo-100" : "text-slate-300"}`}>{label}</div>
      <div className="text-[11px] text-slate-500 leading-tight">{hint}</div>
    </button>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto bg-slate-950 border-slate-800" data-testid="mode-editor">
        <DialogHeader>
          <DialogTitle className="text-slate-100">{start.key ? `Editar ${start.draft.name}` : "Criar modo"}</DialogTitle>
          <DialogDescription className="text-slate-500">{start.key ? "As mudanças valem para as próximas mensagens." : "Descreva para a Emma montar, ou preencha você mesmo."}</DialogDescription>
        </DialogHeader>

        {!start.key && (
          <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3 space-y-2">
            <label className="flex items-center gap-1.5 text-xs text-indigo-200"><Wand2 className="w-3.5 h-3.5" /> Descreva o modo</label>
            <textarea rows={2} value={describe} onChange={(e) => setDescribe(e.target.value)} data-testid="mode-describe"
              placeholder="Ex.: um modo que me ensina inglês com quiz e revisa o que eu errei"
              className="w-full resize-none bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none" />
            <button onClick={draftWithEmma} disabled={describe.trim().length < 3 || !!busy} data-testid="mode-draft"
              className="h-8 px-3 rounded-lg bg-indigo-500 text-white text-xs inline-flex items-center gap-1.5 disabled:opacity-50">
              {busy === "draft" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Montar com a Emma
            </button>
          </div>
        )}

        <div className="space-y-4">
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Nome</label>
              <input value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={40} data-testid="mode-name"
                className="w-full h-10 rounded-lg bg-slate-900 border border-slate-800 px-3 text-sm text-slate-100 focus:outline-none focus:border-indigo-500" />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Ícone</label>
              <ModeIcon icon={d.icon} color={d.color} />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-400">Categoria <span className="text-slate-600">(aparece acima do nome, ex.: "Escrita criativa")</span></label>
            <input value={d.tagline} onChange={(e) => set({ tagline: e.target.value })} maxLength={90}
              className="w-full h-10 rounded-lg bg-slate-900 border border-slate-800 px-3 text-sm text-slate-100 focus:outline-none focus:border-indigo-500" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.keys(MODE_ICONS).map((n) => {
              const I = MODE_ICONS[n];
              return (
                <button key={n} onClick={() => set({ icon: n })} aria-label={n}
                  className={`w-8 h-8 grid place-items-center rounded-lg border ${d.icon === n ? "border-indigo-500/60 bg-indigo-500/10 text-indigo-100" : "border-slate-800 text-slate-400 hover:text-slate-200"}`}>
                  <I className="w-4 h-4" />
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-1.5 items-center">
            {COLORS.map((c) => (
              <button key={c} onClick={() => set({ color: c })} aria-label={c}
                className={`w-6 h-6 rounded-full ${d.color === c ? "ring-2 ring-offset-2 ring-offset-slate-950" : ""}`} style={{ background: c, ["--tw-ring-color" as any]: c }} />
            ))}
          </div>

          <div className="space-y-1">
            <label className="text-xs text-slate-400">Motor{start.builtin && " (fixo nos modos de fábrica)"}</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(Object.keys(ENGINES) as Engine[]).map((e) => (
                <button key={e} onClick={() => !start.builtin && set({ engine: e, ...(e === "build" ? { files: true } : {}) })} disabled={start.builtin && e !== d.engine} data-testid={`mode-engine-${e}`}
                  className={`rounded-lg border px-2 py-2 text-left transition-colors disabled:opacity-40 ${d.engine === e ? "border-indigo-500/60 bg-indigo-500/10" : "border-slate-800 hover:border-slate-700"}`}>
                  <div className={`text-sm ${d.engine === e ? "text-indigo-100" : "text-slate-300"}`}>{ENGINES[e].label}</div>
                  <div className="text-[11px] text-slate-500 leading-tight">{ENGINES[e].hint}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-slate-400">Instruções</label>
            <textarea rows={5} value={d.instructions} onChange={(e) => set({ instructions: e.target.value })} maxLength={6000} data-testid="mode-instructions"
              placeholder="Como a Emma deve agir neste modo"
              className="w-full rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-indigo-500" />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-slate-400">O que ela pode fazer</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              <Toggle on={d.files} label="Arquivos" hint="criar e editar no projeto" onClick={() => set({ files: !d.files })} testid="mode-cap-files" />
              <Toggle on={d.terminal} label="Terminal" hint="comandos e apps (sandbox)" onClick={() => set({ terminal: !d.terminal })} testid="mode-cap-terminal" />
              <Toggle on={d.context} label="Contexto" hint="RAG e memórias do projeto" onClick={() => set({ context: !d.context })} testid="mode-cap-context" />
              <Toggle on={d.ask} label="Perguntas" hint="termina com um cartão de escolhas" onClick={() => set({ ask: !d.ask })} testid="mode-cap-ask" />
            </div>
          </div>

          {d.files && (
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Aprovação das mudanças de arquivo</label>
              <div className="grid grid-cols-2 gap-1.5">
                <Toggle on={d.approval === "plan"} label="Pelo plano" hint="aprova uma vez, ela grava tudo em sequência" onClick={() => set({ approval: "plan" })} testid="mode-approval-plan" />
                <Toggle on={d.approval === "file"} label="Por arquivo" hint="cada arquivo com o seu Aprovar" onClick={() => set({ approval: "file" })} testid="mode-approval-file" />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs text-slate-400">Ferramentas que ela pode usar (Modo Full)</label>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(TOOLS).map(([t, label]) => {
                const sel = d.tools.includes(t);
                return (
                  <button key={t} onClick={() => set({ tools: flip(d.tools, t) })} data-testid={`mode-tool-${t}`}
                    className={`h-8 px-3 rounded-lg text-xs border transition-colors ${sel ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-100" : "border-slate-800 text-slate-400 hover:text-slate-200"}`}>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-slate-400">Depende de</label>
            <div className="flex flex-wrap gap-1.5">
              {modes.filter((m) => m.key !== start.key).map((m) => {
                const sel = d.requires.includes(m.key);
                return (
                  <button key={m.key} onClick={() => set({ requires: flip(d.requires, m.key) })}
                    className={`h-8 px-3 rounded-lg text-xs border transition-colors ${sel ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-100" : "border-slate-800 text-slate-400 hover:text-slate-200"}`}>
                    {m.name}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-500">Se um deles estiver desligado no projeto, este modo fica travado.</p>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button onClick={onClose} className="h-9 px-4 rounded-lg text-sm text-slate-400 hover:text-slate-200">Cancelar</button>
          <button onClick={submit} disabled={!d.name.trim() || !!busy} data-testid="mode-save"
            className="h-9 px-4 rounded-lg bg-indigo-500 text-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5">
            {busy === "save" && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Salvar modo
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
