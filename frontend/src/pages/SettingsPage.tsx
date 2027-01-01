import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, AudioLines, Bell, CloudDownload, FlaskConical, Github, ImagePlus, KeyRound, type LucideIcon, Palette, Route, ScanSearch, ShieldCheck, Smile, SlidersHorizontal, TabletSmartphone, UserRound } from "lucide-react";
import { Ic } from "@/components/mobile/Ic";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useBackCloses } from "@/lib/backCloses";
import "@/components/mobile/lm.css";
import "@/components/settings/phone.css";
import { ProvidersSection } from "@/components/settings/ProvidersSection";
import { RoutingSection } from "@/components/settings/RoutingSection";
import { EmbeddingSection } from "@/components/settings/EmbeddingSection";
import { ImageGenSection } from "@/components/settings/ImageGenSection";
import { VoiceSection } from "@/components/settings/VoiceSection";
import { AccountSection } from "@/components/settings/AccountSection";
import { BackupSection } from "@/components/settings/BackupSection";
import { PersonaSection } from "@/components/settings/PersonaSection";
import { SandboxSection } from "@/components/settings/SandboxSection";
import { GitHubSection } from "@/components/settings/GitHubSection";
import { AppearanceSection } from "@/components/settings/AppearanceSection";
import { RemindersSection } from "@/components/settings/RemindersSection";
import { DevicesSection } from "@/components/settings/DevicesSection";
import { DeveloperSection } from "@/components/settings/DeveloperSection";
import { AdvancedSection } from "@/components/settings/AdvancedSection";

const TABS = [
  { key: "appearance", label: "Aparência", el: <AppearanceSection /> },
  { key: "providers", label: "Providers", el: <ProvidersSection /> },
  { key: "routing", label: "Roteamento", el: <RoutingSection /> },
  { key: "embeddings", label: "Embeddings", el: <EmbeddingSection /> },
  { key: "images", label: "Imagens", el: <ImageGenSection /> },
  { key: "voice", label: "Voz", el: <VoiceSection /> },
  { key: "persona", label: "Personalidade", el: <PersonaSection /> },
  { key: "sandbox", label: "Sandbox", el: <SandboxSection /> },
  { key: "reminders", label: "Lembretes", el: <RemindersSection /> },
  { key: "devices", label: "Dispositivos", el: <DevicesSection /> },
  { key: "github", label: "GitHub", el: <GitHubSection /> },
  { key: "account", label: "Conta", el: <AccountSection /> },
  { key: "backup", label: "Backup", el: <BackupSection /> },
  { key: "advanced", label: "Avançado", el: <AdvancedSection /> },
  { key: "developer", label: "Developer", el: <DeveloperSection /> },
];

// The phone's first screen: the same areas, in groups, with a line saying what is inside.
const GROUPS: { title: string; items: [key: string, icon: LucideIcon, about: string][] }[] = [
  { title: "Seu jeito", items: [
    ["appearance", Palette, "Cores, papel de parede, fonte e barras"],
    ["persona", Smile, "Quem a Emma é e a foto dela"],
    ["voice", AudioLines, "Voz dela, microfone e Oi Emma"],
    ["reminders", Bell, "O que está marcado"],
  ] },
  { title: "Cérebro", items: [
    ["providers", KeyRound, "Contas e chaves dos modelos"],
    ["routing", Route, "Qual modelo faz o quê"],
    ["images", ImagePlus, "Quem desenha quando você pede"],
    ["embeddings", ScanSearch, "A busca dentro dos projetos"],
  ] },
  { title: "Permissões e aparelhos", items: [
    ["sandbox", ShieldCheck, "O que ela faz sozinha e o que pergunta"],
    ["devices", TabletSmartphone, "As lâmpadas da casa"],
    ["github", Github, "Conexão para enviar e gerar apps"],
  ] },
  { title: "O aplicativo", items: [
    ["account", UserRound, "Senha, privacidade e atualização"],
    ["backup", CloudDownload, "Guardar e trazer tudo de volta"],
    ["advanced", SlidersHorizontal, "Modos e ações por baixo da conversa"],
    ["developer", FlaskConical, "Funções em teste, para ligar e desligar"],
  ] },
];

/** Every area a tap away, in the same pill as the tabs of Emma's panel. */
const AreaTabs = ({ tab, setTab }: { tab: string; setTab: (k: string) => void }) => {
  const on = useRef<HTMLButtonElement>(null);
  useEffect(() => { on.current?.scrollIntoView({ inline: "center", block: "nearest" }); }, [tab]);
  return (
    <nav className="lm-seg slides" aria-label="Áreas dos ajustes" data-testid="settings-tabs">
      {GROUPS.flatMap((g) => g.items).map(([key, I]) => {
        const label = TABS.find((t) => t.key === key)!.label;
        return <button key={key} ref={tab === key ? on : undefined} className={tab === key ? "on" : ""} aria-current={tab === key ? "page" : undefined} aria-label={label} title={label} onClick={() => setTab(key)} data-testid={`settings-tab-${key}`}><I strokeWidth={1.9} /></button>;
      })}
    </nav>
  );
};

const PhoneSettings = ({ tab, setTab }: { tab: string; setTab: (k: string) => void }) => {
  const navigate = useNavigate();
  const [fromList, setFromList] = useState(false);
  const toList = () => { setFromList(false); setTab(""); };
  useBackCloses(fromList, toList);
  const now = TABS.find((t) => t.key === tab);
  // Opened straight in an area (a link elsewhere in the app): back goes to where he was.
  const back = () => (fromList ? toList() : (window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate("/"));
  return (
    <div className="lm lm-page h-[100dvh] flex flex-col overflow-hidden" data-testid="settings-page">
      <header className="lm-head !items-center !justify-start !gap-3">
        <button className="lm-ib" onClick={back} aria-label="Voltar" data-testid="settings-back-link"><Ic n="volta" /></button>
        <h1 className="lm-tt min-w-0 truncate" data-testid="settings-title">{now ? now.label : "Ajustes"}</h1>
      </header>
      {now && <AreaTabs tab={tab} setTab={setTab} />}
      {now ? <main key={now.key} className="lm-body lm-cfg" data-testid="settings-area">{now.el}</main> : (
        <main className="lm-body" data-testid="settings-list">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <p className="lm-sec">{g.title}</p>
              {g.items.map(([key, I, about]) => (
                <button key={key} className="lm-rw" onClick={() => { setFromList(true); setTab(key); }} data-testid={`settings-tab-${key}`}>
                  <I strokeWidth={1.9} /><span className="m"><b>{TABS.find((t) => t.key === key)!.label}</b><small>{about}</small></span><Ic n="vai" className="e" />
                </button>
              ))}
            </section>
          ))}
        </main>
      )}
    </div>
  );
};

export default function SettingsPage() {
  const [tab, setTab] = useState(() => new URLSearchParams(window.location.search).get("tab") || "");
  const phone = useIsMobile();
  if (phone) return <PhoneSettings tab={tab} setTab={setTab} />;
  const shown = tab || "appearance";
  return (
    <div className="grain min-h-screen bg-tone-app text-fg" data-testid="settings-page">
      <div className="relative z-10 max-w-5xl mx-auto px-4 md:px-8 py-6 md:py-10">
        <Link to="/" data-testid="settings-back-link" className="inline-flex items-center gap-1.5 text-xs text-fg-muted hover:text-fg-strong">
          <ArrowLeft className="w-3.5 h-3.5" /> voltar ao cockpit
        </Link>
        <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight mt-6">Configuração<span className="text-brand-400">.</span></h1>
        <p className="text-sm text-fg-muted mt-2 max-w-xl">Providers compatíveis com OpenAI, roteamento por tipo de trabalho, embeddings e políticas de sandbox.</p>
        <div className="flex flex-col md:flex-row gap-6 md:gap-10 mt-8 md:mt-10">
          <nav className="md:w-40 shrink-0 flex md:block gap-1 overflow-x-auto md:space-y-0.5 -mx-1 px-1">
            {TABS.map((t) => (
              <button key={t.key} data-testid={`settings-tab-${t.key}`} onClick={() => setTab(t.key)} className={`shrink-0 md:block md:w-full text-left px-3 py-2 md:py-1.5 rounded text-sm transition-colors ${shown === t.key ? "bg-surface-raised text-fg-strong" : "text-fg-muted hover:text-fg"}`}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="flex-1 min-w-0">{TABS.find((t) => t.key === shown)?.el}</div>
        </div>
      </div>
    </div>
  );
}
