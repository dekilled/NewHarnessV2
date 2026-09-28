import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { ProvidersSection } from "@/components/settings/ProvidersSection";
import { RoutingSection } from "@/components/settings/RoutingSection";
import { EmbeddingSection } from "@/components/settings/EmbeddingSection";
import { PersonaSection } from "@/components/settings/PersonaSection";
import { SandboxSection } from "@/components/settings/SandboxSection";

const TABS = [
  { key: "providers", label: "Providers", el: <ProvidersSection /> },
  { key: "routing", label: "Roteamento", el: <RoutingSection /> },
  { key: "embeddings", label: "Embeddings", el: <EmbeddingSection /> },
  { key: "persona", label: "Personalidade", el: <PersonaSection /> },
  { key: "sandbox", label: "Sandbox", el: <SandboxSection /> },
];

export default function SettingsPage() {
  const [tab, setTab] = useState("providers");
  return (
    <div className="grain min-h-screen bg-[#0b0f19] text-slate-200" data-testid="settings-page">
      <div className="relative z-10 max-w-5xl mx-auto px-8 py-10">
        <Link to="/" data-testid="settings-back-link" className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-100">
          <ArrowLeft className="w-3.5 h-3.5" /> voltar ao cockpit
        </Link>
        <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight mt-6">Configuração<span className="text-indigo-400">.</span></h1>
        <p className="text-sm text-slate-400 mt-2 max-w-xl">Providers compatíveis com OpenAI, roteamento por tipo de trabalho, embeddings e políticas de sandbox.</p>
        <div className="flex gap-10 mt-10">
          <nav className="w-40 shrink-0 space-y-0.5">
            {TABS.map((t) => (
              <button key={t.key} data-testid={`settings-tab-${t.key}`} onClick={() => setTab(t.key)} className={`block w-full text-left px-3 py-1.5 rounded text-sm transition-colors ${tab === t.key ? "bg-slate-800 text-slate-100" : "text-slate-400 hover:text-slate-200"}`}>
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
