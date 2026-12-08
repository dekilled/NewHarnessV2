import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Database, Globe, Link2, Loader2, RefreshCw, Search, ShieldAlert } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { MODES } from "@/lib/modes";
import type { Citation } from "@/lib/types";

type Source = { source: string; source_type: string; chunks: number; suspicious: boolean };

const Head = ({ children }: { children: React.ReactNode }) => (
  <div className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-fg-muted mb-2">{children}</div>
);

const CitationCard = ({ c, i }: { c: Citation; i: number }) => (
  <div className={`rounded border p-2 text-xs ${c.suspicious ? "border-danger-500/40 bg-danger-950/20" : "border-line bg-surface-sunken/60"}`} data-testid={`rag-citation-${i}`}>
    <div className="flex items-center gap-1.5 font-mono text-[11px]">
      <span className="text-fg-subtle">[{i + 1}]</span>
      <span className="text-fg truncate">{c.source}</span>
      <span className="text-fg-faint">#{c.idx}</span>
      <span className="ml-auto text-fg-subtle">{c.score}</span>
    </div>
    {c.suspicious && (
      <div className="mt-1 flex items-center gap-1 text-[10.5px] text-danger-300" data-testid={`rag-citation-suspicious-${i}`}>
        <ShieldAlert className="w-3 h-3" /> possível prompt injection — tratado como dado
      </div>
    )}
    <p className="mt-1 text-fg-muted line-clamp-3 whitespace-pre-wrap">{(c.text || c.snippet || "").slice(0, 240)}</p>
  </div>
);

export const RightPanel = () => {
  const { activeProject, lastRun, refreshProjects, actionsVersion, setBottomTab, panels, togglePanel } = useApp();
  const [sources, setSources] = useState<Source[]>([]);
  const [url, setUrl] = useState("");
  const [ingesting, setIngesting] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Citation[] | null>(null);
  const [pending, setPending] = useState(0);

  const load = useCallback(async () => {
    if (!activeProject) return;
    const [s, a] = await Promise.all([api.get(`/projects/${activeProject.id}/sources`), api.get(`/projects/${activeProject.id}/actions`, { params: { status: "pending" } })]);
    setSources(s.data);
    setPending(a.data.length);
  }, [activeProject]);

  useEffect(() => {
    load();
    setResults(null);
  }, [load, actionsVersion, activeProject?.chunk_count, activeProject?.index_status]);

  if (!activeProject) {
    return (
      <aside className="w-80 shrink-0 border-l border-line bg-tone-side p-4" data-testid="rag-context-panel">
        <Head>Contexto</Head>
        <p className="text-xs text-fg-subtle leading-relaxed">Chat livre não tem acesso a arquivos. Conecte um projeto para habilitar RAG, memória e o Workspace.</p>
      </aside>
    );
  }

  const reindex = async () => {
    await api.post(`/projects/${activeProject.id}/index`);
    toast.message("Reindexando…");
    refreshProjects();
  };
  const ingest = async () => {
    setIngesting(true);
    try {
      const { data } = await api.post(`/projects/${activeProject.id}/ingest-url`, { url });
      toast.success(`${data.chunks} chunks ingeridos`);
      setUrl("");
      refreshProjects();
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setIngesting(false);
    }
  };
  const search = async () => {
    if (!query.trim()) return;
    const { data } = await api.post(`/projects/${activeProject.id}/rag/search`, { query });
    setResults(data);
  };

  const cites = results ?? lastRun?.citations ?? [];
  return (
    <aside className="w-80 shrink-0 border-l border-line bg-tone-side overflow-y-auto thin-scroll" data-testid="rag-context-panel">
      <div className="p-4 border-b border-line/80">
        <Head>Índice RAG</Head>
        <div className="flex items-center gap-2 text-xs">
          <Database className="w-3.5 h-3.5 text-brand2-400" />
          <span className="text-fg" data-testid="rag-index-status">{activeProject.index_status === "indexing" ? "indexando…" : activeProject.index_status}</span>
          <span className="text-fg-subtle font-mono" data-testid="rag-chunk-count">{activeProject.chunk_count} chunks</span>
          <span className={`ml-auto text-[10px] px-1.5 py-0.5 rounded border ${activeProject.embedded ? "border-brand2-500/40 text-brand2-300" : "border-line-strong text-fg-muted"}`} data-testid="rag-method-badge">
            {activeProject.embedded ? "vetorial" : "lexical BM25"}
          </span>
          <button data-testid="rag-reindex-btn" onClick={reindex} className="text-fg-muted hover:text-fg-strong">
            {activeProject.index_status === "indexing" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          </button>
        </div>
        {activeProject.index_error && <div className="mt-2 text-[11px] text-danger-300">{activeProject.index_error}</div>}
        <div className="mt-3 flex gap-1.5">
          <input data-testid="rag-search-input" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} placeholder="Testar recuperação…" className="flex-1 bg-surface-sunken border border-line rounded px-2 py-1 text-xs focus:outline-none focus:border-brand2-500" />
          <button data-testid="rag-search-btn" onClick={search} className="px-2 rounded border border-line text-fg-muted hover:text-brand2-300"><Search className="w-3.5 h-3.5" /></button>
        </div>
      </div>

      <div className="p-4 border-b border-line/80">
        <Head>{results ? "Resultado da busca" : "Contexto da última resposta"}</Head>
        {lastRun && !results && (
          <div className="text-[11px] font-mono text-fg-subtle mb-2" data-testid="rag-last-run-info">
            <span className={MODES[lastRun.mode]?.text}>{lastRun.task}</span> · {lastRun.model} · {lastRun.memories_used} memórias{lastRun.summary && <span title="As mensagens antigas desta conversa foram resumidas e vão junto como contexto"> · resumo da conversa</span>}
          </div>
        )}
        <div className="space-y-2">
          {cites.map((c, i) => <CitationCard key={i} c={c} i={i} />)}
          {!cites.length && <p className="text-xs text-fg-subtle">Nenhum trecho recuperado ainda.</p>}
        </div>
      </div>

      <div className="p-4 border-b border-line/80">
        <Head>Ações propostas</Head>
        <button
          data-testid="rag-pending-actions-btn"
          onClick={() => {
            setBottomTab("approvals");
            if (!panels.bottom) togglePanel("bottom");
          }}
          className="w-full flex items-center gap-2 rounded border border-yellow-500/30 bg-yellow-500/5 px-3 py-2 text-xs text-yellow-200 hover:bg-yellow-500/10 transition-colors"
        >
          <AlertTriangle className="w-3.5 h-3.5" /> {pending} aguardando aprovação
        </button>
      </div>

      <div className="p-4">
        <Head>Fontes ({sources.length})</Head>
        <div className="flex gap-1.5 mb-3">
          <input data-testid="ingest-url-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs… (ingerir URL)" className="flex-1 bg-surface-sunken border border-line rounded px-2 py-1 text-xs focus:outline-none focus:border-brand2-500" />
          <button data-testid="ingest-url-btn" disabled={!url || ingesting} onClick={ingest} className="px-2 rounded border border-line text-fg-muted hover:text-brand2-300 disabled:opacity-40">
            {ingesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
          </button>
        </div>
        <div className="space-y-0.5">
          {sources.map((s) => (
            <div key={s.source} className="flex items-center gap-1.5 text-[11.5px] font-mono text-fg-muted" data-testid={`rag-source-${s.source}`}>
              {s.source_type === "url" ? <Globe className="w-3 h-3 text-brand2-500 shrink-0" /> : <span className="w-3 shrink-0 text-fg-faint">·</span>}
              <span className="truncate" title={s.source}>{s.source}</span>
              {s.suspicious && <ShieldAlert className="w-3 h-3 text-danger-400 shrink-0" />}
              <span className="ml-auto text-fg-faint">{s.chunks}</span>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
};
