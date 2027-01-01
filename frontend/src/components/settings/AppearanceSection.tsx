import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ImageUp, Plus, RotateCcw, Save, Trash2, X } from "lucide-react";
import { askFirst } from "@/components/common/AskFirst";
import { toast } from "@/components/ui/sonner";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Bar } from "@/components/common/Bar";
import { useTheme } from "@/context/ThemeContext";
import { Switch } from "@/components/ui/switch";
import { setNavWay, setStartHidden, useNavWay, useStartHidden, type NavWay } from "@/lib/navBar";
import { setFluid, setPen, useFluid, usePen } from "@/lib/fluid";
import { compressImage, FONTS, rgbHex, Surface, Theme, toneOf, tonePalette, TONES, DEFAULT_THEME, edited, factoryOf } from "@/lib/theme";

const clone = (t: Theme): Theme => structuredClone(t);

const NAV_WAYS: { key: NavWay; label: string; hint: string }[] = [
  { key: "grip", label: "No puxador", hint: "Um puxador em cima da caixa de mensagem: arraste para baixo para esconder e para cima para mostrar." },
  { key: "keyboard", label: "Com o teclado", hint: "Ela some quando o teclado abre e volta quando ele fecha." },
];
/** Phone: how the bottom bar leaves a conversation (lib/navBar). One or the other. */
const NavBarWay = () => {
  const way = useNavWay();
  const start = useStartHidden();
  return (
    <div className="rounded-xl border border-line bg-tone-panel/70 p-4" data-testid="nav-way">
      <div className="text-sm text-fg-strong">Esconder a barra de baixo</div>
      <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Esconder a barra de baixo">
        {NAV_WAYS.map((w) => (
          <button key={w.key} type="button" role="radio" aria-checked={way === w.key} onClick={() => setNavWay(w.key)} data-testid={`nav-way-${w.key}`}
            className={`min-h-[44px] rounded-lg border text-sm ${way === w.key ? "border-brand-500 bg-brand-500/15 text-fg-strong" : "border-line text-fg-muted"}`}>{w.label}</button>
        ))}
      </div>
      <p className="text-xs text-fg-muted mt-2.5">No celular, dentro de uma conversa. {NAV_WAYS.find((w) => w.key === way)!.hint}</p>
      {way === "grip" && (
        <label className="mt-3 pt-3 border-t border-line flex items-center gap-3 cursor-pointer">
          <span className="flex-1 min-w-0">
            <span className="block text-sm text-fg-strong">Barra oculta sempre em um novo chat</span>
            <span className="block text-xs text-fg-muted mt-0.5">Cada conversa já abre com a barra escondida. Puxe para cima para mostrar.</span>
          </span>
          <Switch checked={start} onCheckedChange={setStartHidden} data-testid="nav-start-hidden" />
        </label>
      )}
    </div>
  );
};

/** Fluid conversation (lib/fluid): one chat, the action picked from what the user writes. */
const FluidToggle = () => {
  const on = useFluid();
  return (
    <label className="flex items-center gap-3 rounded-xl border border-line bg-tone-panel/70 p-4 cursor-pointer" data-testid="fluid-toggle">
      <span className="flex-1 min-w-0">
        <span className="block text-sm text-fg-strong">Conversa fluida <span className="ml-1 text-[10px] uppercase tracking-wider text-brand-300">beta</span></span>
        <span className="block text-xs text-fg-muted mt-0.5">Nos projetos, sem abas Chat / Plan / Build: vocês conversam e planejam juntos, e ela só mexe nos arquivos quando você pede (“constrói”, “escreve o capítulo 1”, “desfaz isso”).</span>
      </span>
      <Switch checked={on} onCheckedChange={(v: boolean) => setFluid(v)} data-testid="fluid-switch" />
    </label>
  );
};

/** The pen by the mic (lib/fluid): armed, the next message builds. Off once the words are enough. */
const PenToggle = () => {
  const on = usePen();
  const fluid = useFluid();
  return (
    <label className={`flex items-center gap-3 rounded-xl border border-line bg-tone-panel/70 p-4 cursor-pointer ${fluid ? "" : "opacity-50"}`} data-testid="pen-toggle">
      <span className="flex-1 min-w-0">
        <span className="block text-sm text-fg-strong">Caneta de construção</span>
        <span className="block text-xs text-fg-muted mt-0.5">Na conversa fluida, um botão de caneta ao lado do microfone: tocou, a próxima mensagem constrói, sem depender das palavras. Desligue quando ela já entender só pelo que você escreve.</span>
      </span>
      <Switch checked={on} disabled={!fluid} onCheckedChange={(v: boolean) => setPen(v)} data-testid="pen-switch" />
    </label>
  );
};

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="border border-line rounded-xl bg-tone-panel/70 p-4 md:p-5 space-y-4">
    <h3 className="font-display text-base font-semibold text-fg-strong">{title}</h3>
    {children}
  </section>
);

const Range = ({ label, value, min, max, step, unit, onChange, testid }: { label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void; testid: string }) => (
  <label className="block">
    <div className="flex items-center justify-between text-xs text-fg-soft mb-1.5">
      <span>{label}</span>
      <span className="font-mono text-fg-muted">{unit === "%" ? Math.round(value * (max <= 1 ? 100 : 1)) : value}{unit}</span>
    </div>
    <Bar testId={testid} min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
  </label>
);

const SurfaceRow = ({ name, label, s, onChange, header }: { name: string; label: string; s: Surface & { noBlur?: boolean }; onChange: (patch: Partial<Surface & { noBlur: boolean }>) => void; header?: boolean }) => (
  <div className="space-y-3 border-t border-line/70 pt-3 first:border-0 first:pt-0">
    <div className="text-[13px] font-medium text-fg">{label}</div>
    <Range testid={`surface-${name}-opacity`} label="Opacidade" value={s.opacity} min={0.1} max={1} step={0.01} unit="%" onChange={(v) => onChange({ opacity: v })} />
    <Range testid={`surface-${name}-blur`} label="Desfoque (blur)" value={s.blur} min={0} max={24} step={1} unit="px" onChange={(v) => onChange({ blur: v })} />
    {header && (
      <label className="flex items-center gap-2 text-xs text-fg-soft cursor-pointer">
        <input data-testid="surface-header-noblur" type="checkbox" checked={!!s.noBlur} onChange={(e) => onChange({ noBlur: e.target.checked })} className="accent-brand-500 w-4 h-4" />
        Transparência sem blur (header translúcido, desfoque desligado)
      </label>
    )}
  </div>
);

const COLOR_ROLES: { key: keyof Theme["colors"]; label: string; hint: string }[] = [
  { key: "primary", label: "Primária", hint: "ação/acento (botões, foco)" },
  { key: "secondary", label: "Secundária", hint: "acento de apoio" },
  { key: "tertiary", label: "Terciária", hint: "acento de apoio" },
  { key: "highlight", label: "Highlight", hint: "realce/seleção" },
  { key: "title", label: "Título", hint: "cor dos cabeçalhos" },
  { key: "subtitle", label: "Subtítulo", hint: "texto secundário" },
];

const PreviewMock = ({ t }: { t: Theme }) => {
  const surf = (s: Surface & { noBlur?: boolean }, base: string, allowNo?: boolean) => ({
    backgroundColor: `rgba(${base},${s.opacity})`,
    backdropFilter: allowNo && s.noBlur ? "none" : s.blur ? `blur(${s.blur}px)` : "none",
  });
  const img = t.bg.desktop || t.bg.mobile;
  const pb = tonePalette(toneOf(t.tone)).bg;
  return (
    <div data-testid="appearance-preview" className="relative rounded-xl overflow-hidden border border-line h-56 select-none" style={{ fontFamily: FONTS.find((f) => f.key === t.font.family)?.stack }}>
      <div className="absolute inset-0" style={{ background: img ? `center/cover url("${img}")` : rgbHex(tonePalette(toneOf(t.tone)).bg.app) }} />
      {img && <div className="absolute inset-0" style={{ background: `rgba(0,0,0,${t.bg.overlay / 100})` }} />}
      <div className="relative h-full flex flex-col">
        <div className="h-8 flex items-center gap-2 px-3 border-b border-white/5" style={surf(t.surfaces.header, pb.app.join(","), true)}>
          <span className="w-2 h-2 rotate-45" style={{ background: t.colors.primary }} />
          <span className="text-[10px] font-light tracking-[0.3em]" style={{ color: t.colors.title }}>LUMNA</span>
          <span className="ml-auto text-[9px]" style={{ color: t.colors.subtitle }}>prévia</span>
        </div>
        <div className="flex-1 flex min-h-0">
          <div className="w-16 border-r border-white/5 p-2 space-y-1" style={surf(t.surfaces.left, pb.side.join(","))}>
            <div className="h-1.5 rounded" style={{ background: t.colors.secondary, opacity: 0.8 }} />
            <div className="h-1.5 w-3/4 rounded bg-white/10" />
            <div className="h-1.5 w-1/2 rounded bg-white/10" />
          </div>
          <div className="flex-1 p-3">
            <div className="text-[13px] font-semibold" style={{ color: t.colors.title }}>Título de exemplo</div>
            <div className="text-[10px] mt-0.5" style={{ color: t.colors.subtitle }}>subtítulo e texto de apoio</div>
            <div className="mt-2 flex gap-1.5">
              <span className="text-[9px] px-1.5 py-0.5 rounded text-white" style={{ background: t.colors.primary }}>Ação</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded" style={{ background: `${t.colors.highlight}30`, color: t.colors.highlight }}>highlight</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded" style={{ color: t.colors.tertiary, border: `1px solid ${t.colors.tertiary}55` }}>terc</span>
            </div>
          </div>
          <div className="w-14 border-l border-white/5 p-2" style={surf(t.surfaces.right, pb.side.join(","))}>
            <div className="h-1.5 rounded bg-white/10 mb-1" />
            <div className="h-1.5 w-2/3 rounded bg-white/10" />
          </div>
        </div>
        <div className="h-9 border-t border-white/5 px-3 py-1.5" style={surf(t.surfaces.bottom, pb.bottom.join(","))}>
          <div className="text-[9px] font-mono" style={{ color: t.colors.subtitle }}>$ terminal</div>
        </div>
      </div>
    </div>
  );
};

const BgUpload = ({ label, value, testid, onSet, onClear }: { label: string; value: string | null; testid: string; onSet: (data: string) => void; onClear: () => void }) => {
  const ref = useRef<HTMLInputElement>(null);
  const pick = async (f?: File) => {
    if (!f) return;
    try {
      onSet(await compressImage(f, testid.includes("mobile") ? 900 : 1920));
    } catch {
      toast.error("Não foi possível processar a imagem");
    }
  };
  return (
    <div className="flex-1">
      <div className="text-xs text-fg-soft mb-1.5">{label}</div>
      <div className="relative rounded-lg border border-line bg-surface-sunken/60 h-28 overflow-hidden grid place-items-center">
        {value ? <img src={value} alt={label} className="absolute inset-0 w-full h-full object-cover" /> : <span className="text-[11px] text-fg-subtle">sem imagem</span>}
        <div className="absolute bottom-1.5 right-1.5 flex gap-1.5">
          <button data-testid={`${testid}-pick`} onClick={() => ref.current?.click()} className="px-2 py-1 rounded bg-surface/90 border border-line-strong text-[11px] text-fg inline-flex items-center gap-1"><ImageUp className="w-3 h-3" /> Enviar</button>
          {value && <button data-testid={`${testid}-clear`} onClick={onClear} className="px-1.5 py-1 rounded bg-surface/90 border border-line-strong text-[11px] text-danger-300"><X className="w-3 h-3" /></button>}
        </div>
        <input ref={ref} data-testid={testid} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </div>
    </div>
  );
};

export const AppearanceSection = () => {
  const { themes, activeId, active, selectTheme, saveTheme, deleteTheme, resetDefault, preview } = useTheme();
  const [draft, setDraft] = useState<Theme>(() => clone(active));
  const [dlg, setDlg] = useState(false);
  const [newName, setNewName] = useState("");

  // Sincroniza o rascunho quando o tema ativo muda (troca de tema / preset).
  useEffect(() => { setDraft(clone(active)); }, [activeId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Prévia ao vivo: aplica o rascunho na ferramenta inteira.
  useEffect(() => { preview(draft); }, [draft, preview]);

  const patch = (p: Partial<Theme>) => setDraft((d) => ({ ...d, ...p }));
  const patchSurface = (k: keyof Theme["surfaces"], p: any) => setDraft((d) => ({ ...d, surfaces: { ...d.surfaces, [k]: { ...d.surfaces[k], ...p } } }));
  const patchColor = (k: keyof Theme["colors"], v: string) => setDraft((d) => ({ ...d, colors: { ...d.colors, [k]: v } }));

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(active), [draft, active]);

  const saveChanges = () => { saveTheme(draft); toast.success("Tema atualizado"); };
  const saveAsNew = () => {
    const name = newName.trim();
    if (!name) return;
    saveTheme({ ...clone(draft), id: `theme_${Date.now().toString(36)}`, name, builtin: false });
    setDlg(false);
    setNewName("");
    toast.success(`Tema "${name}" salvo`);
  };

  return (
    <div className="space-y-6" data-testid="appearance-section">
      <div>
        <h2 className="font-display text-2xl font-bold text-fg-strong">Aparência</h2>
        <p className="text-sm text-fg-muted mt-1">Personalize background, superfícies, cores e fontes. Tudo salvo só neste navegador — funciona offline.</p>
      </div>

      <FluidToggle />
      <NavBarWay />
      <PenToggle />

      <PreviewMock t={draft} />

      {/* Ações de tema */}
      <div className="flex flex-wrap items-center gap-2">
        <input data-testid="theme-name-input" value={draft.name} onChange={(e) => patch({ name: e.target.value })} disabled={draft.builtin}
          className="flex-1 min-w-[160px] bg-surface-sunken border border-line rounded-md px-3 py-2 text-sm disabled:opacity-60" placeholder="nome do tema" />
        {(!draft.builtin || dirty) && (
          <button data-testid="theme-save-changes-btn" onClick={saveChanges} disabled={!dirty} className="inline-flex items-center gap-1.5 bg-brand-500 hover:bg-brand-400 disabled:opacity-40 text-white text-sm rounded-md px-3 py-2">
            <Save className="w-3.5 h-3.5" /> Salvar alterações
          </button>
        )}
        <button data-testid="theme-save-new-btn" onClick={() => { setNewName(draft.builtin ? "" : `${draft.name} cópia`); setDlg(true); }} className="inline-flex items-center gap-1.5 border border-line-strong hover:border-line-bold text-fg text-sm rounded-md px-3 py-2">
          <Plus className="w-3.5 h-3.5" /> Salvar como novo
        </button>
        {edited(active) && (
          <button data-testid="theme-original-btn" onClick={() => { const f = clone(factoryOf(active.id)!); saveTheme(f); setDraft(f); toast.success("Tema de volta ao original"); }} className="inline-flex items-center gap-1.5 border border-line text-fg-muted hover:text-fg text-sm rounded-md px-3 py-2">
            <RotateCcw className="w-3.5 h-3.5" /> Voltar ao original
          </button>
        )}
        <button data-testid="theme-reset-btn" onClick={() => { resetDefault(); setDraft(clone(DEFAULT_THEME)); }} className="inline-flex items-center gap-1.5 border border-line text-fg-muted hover:text-fg text-sm rounded-md px-3 py-2">
          <RotateCcw className="w-3.5 h-3.5" /> Restaurar padrão
        </button>
      </div>

      {/* Temas & presets */}
      <Group title="Temas">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {themes.map((t) => (
            <div key={t.id} className={`relative rounded-lg border p-2.5 cursor-pointer transition-colors ${t.id === activeId ? "border-brand-500 bg-brand-500/10" : "border-line hover:border-line-bold bg-surface-sunken/50"}`}
              data-testid={`theme-card-${t.id}`} onClick={() => selectTheme(t.id)}>
              <div className="flex items-center gap-1 mb-2">
                {(["primary", "secondary", "tertiary", "highlight"] as const).map((c) => (
                  <span key={c} className="w-4 h-4 rounded-full border border-black/30" style={{ background: t.colors[c] }} />
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                {t.id === activeId && <Check className="w-3.5 h-3.5 text-brand-400 shrink-0" />}
                <span className="text-[13px] text-fg truncate">{t.name}</span>
                {t.builtin && <span className="ml-auto shrink-0 whitespace-nowrap text-[9px] uppercase tracking-wide text-fg-subtle">preset</span>}
              </div>
              {!t.builtin && (
                <button data-testid={`theme-delete-${t.id}`} aria-label={`Apagar o tema ${t.name}`} onClick={async (e) => {
                  e.stopPropagation();
                  if (!(await askFirst({ title: `Apagar o tema "${t.name}"?`, text: t.id === activeId ? "É o que está em uso: o app volta para o tema padrão. Não dá para desfazer." : "Não dá para desfazer." }))) return;
                  deleteTheme(t.id);
                  toast.message("Tema excluído");
                }}
                  className="absolute top-1.5 right-1.5 p-1 rounded text-fg-subtle hover:text-danger-300 hover:bg-surface">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </Group>

      <Group title="Tom da base">
        <p className="text-xs text-fg-muted -mt-2">Tinge fundos, bordas e cinzas da interface inteira. Combina com as cores de acento abaixo.</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5" data-testid="tone-picker">
          {TONES.map((tn) => {
            const pal = tonePalette(tn);
            const on = toneOf(draft.tone).key === tn.key;
            return (
              <button key={tn.key} data-testid={`tone-${tn.key}`} onClick={() => patch({ tone: tn.key })} aria-pressed={on}
                className={`rounded-lg border p-2 text-left transition-colors ${on ? "border-brand-500 bg-brand-500/10" : "border-line hover:border-line-bold"}`}>
                <div className="flex h-8 rounded overflow-hidden border border-black/30 mb-1.5">
                  {[pal.bg.app, pal.bg.panel, pal.slate[800], pal.slate[600], pal.slate[400]].map((c, i) => <span key={i} className="flex-1" style={{ background: rgbHex(c) }} />)}
                </div>
                <span className="flex items-center gap-1 text-[12px] text-fg">{on && <Check className="w-3 h-3 text-brand-400" />}{tn.label}</span>
              </button>
            );
          })}
        </div>
      </Group>

      {/* Background */}
      <Group title="Background">
        <div className="flex flex-col sm:flex-row gap-3">
          <BgUpload label="Imagem desktop" testid="bg-desktop" value={draft.bg.desktop} onSet={(d) => patch({ bg: { ...draft.bg, desktop: d } })} onClear={() => patch({ bg: { ...draft.bg, desktop: null } })} />
          <BgUpload label="Imagem mobile (opcional)" testid="bg-mobile" value={draft.bg.mobile} onSet={(d) => patch({ bg: { ...draft.bg, mobile: d } })} onClear={() => patch({ bg: { ...draft.bg, mobile: null } })} />
        </div>
        <p className="text-[11px] text-fg-subtle">Sem imagem mobile, a de desktop é usada nos dois. Imagens grandes são reduzidas automaticamente para caber no armazenamento local.</p>
        <Range testid="bg-overlay" label="Overlay escuro (legibilidade)" value={draft.bg.overlay} min={0} max={100} step={1} unit="%" onChange={(v) => patch({ bg: { ...draft.bg, overlay: v } })} />
      </Group>

      {/* Superfícies */}
      <Group title="Superfícies translúcidas">
        <p className="text-xs text-fg-muted -mt-2">No celular: o topo, a lista de conversas, o painel da Emma e a barra de baixo com o campo de texto. No topo, só aparece com papel de parede.</p>
        <SurfaceRow name="header" label="Topo" s={draft.surfaces.header} header onChange={(p) => patchSurface("header", p)} />
        <SurfaceRow name="left" label="Barra lateral esquerda · lista de conversas no celular" s={draft.surfaces.left} onChange={(p) => patchSurface("left", p)} />
        <SurfaceRow name="right" label="Painel direito (RAG) · painel da Emma no celular" s={draft.surfaces.right} onChange={(p) => patchSurface("right", p)} />
        <SurfaceRow name="bottom" label="Painel inferior (terminal / aprovações) · barra de baixo no celular" s={draft.surfaces.bottom} onChange={(p) => patchSurface("bottom", p)} />
      </Group>

      {/* Cores */}
      <Group title="Cores">
        <div className="grid sm:grid-cols-2 gap-3">
          {COLOR_ROLES.map((r) => (
            <div key={r.key} className="flex items-center gap-3">
              <input data-testid={`color-${r.key}`} type="color" value={draft.colors[r.key]} onChange={(e) => patchColor(r.key, e.target.value)} className="w-9 h-9 rounded cursor-pointer bg-transparent border border-line-strong shrink-0" />
              <div className="min-w-0">
                <div className="text-[13px] text-fg">{r.label}</div>
                <div className="text-[11px] text-fg-subtle truncate">{r.hint}</div>
              </div>
              <input value={draft.colors[r.key]} onChange={(e) => patchColor(r.key, e.target.value)} data-testid={`color-hex-${r.key}`} className="ml-auto w-24 bg-surface-sunken border border-line rounded px-2 py-1 text-xs font-mono" />
            </div>
          ))}
        </div>
      </Group>

      {/* Fontes */}
      <Group title="Fontes">
        <label className="block">
          <div className="text-xs text-fg-soft mb-1.5">Família (lista curada, offline)</div>
          <select data-testid="font-family" value={draft.font.family} onChange={(e) => patch({ font: { ...draft.font, family: e.target.value } })}
            className="w-full bg-surface-sunken border border-line rounded-md px-3 py-2 text-sm">
            {FONTS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
          <span className="block text-[11px] text-fg-subtle mt-1.5">O celular não traz Georgia, Times, Courier, Arial, Verdana e Trebuchet: lá o app usa fontes livres parecidas, que vêm com ele.</span>
        </label>
        <Range testid="font-chat" label="Tamanho do texto do chat (mensagens e campo de digitação)" value={draft.font.chat ?? 1} min={0.85} max={1.6} step={0.05} unit="x" onChange={(v) => patch({ font: { ...draft.font, chat: v } })} />
        <div className="rounded-md border border-line bg-surface-sunken/50 px-3 py-2 text-fg-soft leading-relaxed" style={{ fontSize: `calc(13.5px * ${draft.font.chat ?? 1})` }} data-testid="font-chat-sample">
          Assim fica o texto das conversas com a Lumna.
        </div>
        <Range testid="font-scale" label="Escala da interface inteira (zoom)" value={draft.font.scale} min={0.85} max={1.3} step={0.05} unit="x" onChange={(v) => patch({ font: { ...draft.font, scale: v } })} />
      </Group>

      {dirty && (
        // What he changes shows at once, but only stays when saved: said while it isn't.
        <div className="sticky bottom-3 z-20 flex items-center gap-2 rounded-xl border border-line-strong bg-tone-panel shadow-xl p-3" data-testid="theme-unsaved">
          <span className="flex-1 min-w-0 text-sm text-fg">Mudanças ainda não salvas</span>
          <button onClick={() => setDraft(clone(active))} className="text-sm text-fg-muted hover:text-fg px-2 min-h-[40px]" data-testid="theme-discard">Descartar</button>
          <button onClick={saveChanges} className="bg-brand-500 hover:bg-brand-400 text-white text-sm rounded-md px-4 min-h-[40px]" data-testid="theme-unsaved-save">Salvar</button>
        </div>
      )}

      <Dialog open={dlg} onOpenChange={setDlg}>
        <DialogContent className="bg-tone-panel border-line" data-testid="theme-save-dialog">
          <DialogHeader><DialogTitle className="font-display">Salvar tema</DialogTitle></DialogHeader>
          <input data-testid="new-theme-name-input" autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && saveAsNew()} placeholder="Ex.: Escuro Roxo, Foco Claro…"
            className="w-full bg-surface-sunken border border-line rounded-md px-3 py-2.5 text-sm" />
          <DialogFooter>
            <button onClick={() => setDlg(false)} className="text-sm text-fg-muted px-3 py-2">Cancelar</button>
            <button data-testid="confirm-save-theme-btn" onClick={saveAsNew} disabled={!newName.trim()} className="bg-brand-500 hover:bg-brand-400 disabled:opacity-40 text-white text-sm rounded-md px-4 py-2">Salvar</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
