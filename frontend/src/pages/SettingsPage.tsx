import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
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
];

export default function SettingsPage() {
  const [tab, setTab] = useState(() => new URLSearchParams(window.location.search).get("tab") || "appearance");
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
              <button key={t.key} data-testid={`settings-tab-${t.key}`} onClick={() => setTab(t.key)} className={`shrink-0 md:block md:w-full text-left px-3 py-2 md:py-1.5 rounded text-sm transition-colors ${tab === t.key ? "bg-surface-raised text-fg-strong" : "text-fg-muted hover:text-fg"}`}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="flex-1 min-w-0">{TABS.find((t) => t.key === tab)?.el}</div>
        </div>
      </div>
    </div>
  );
}
