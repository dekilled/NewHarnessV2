import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2, MessageSquare, Search, Trash2 } from "lucide-react";
import { askFirst } from "@/components/common/AskFirst";
import { PhonePage } from "@/components/common/PhonePage";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";
import { Markdown } from "@/components/chat/Markdown";
import { ToolTrail } from "@/components/chat/ToolTrail";
import { useIsMobile } from "@/hooks/useIsMobile";
import type { ToolUse } from "@/lib/types";

// The command log: what was asked in the assistant panel (AIO) in a single exchange (see backend
// commands.py). Conversations that went on in the panel are in the sidebar instead.
type Entry = { session_id: string; at: string; user: string; answer: string; tools: ToolUse[]; interrupted: boolean };
type Filter = "all" | "actions" | "failed" | "questions";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "Todos" },
  { key: "actions", label: "Com ação" },
  { key: "failed", label: "Falharam" },
  { key: "questions", label: "Perguntas" },
];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return "Hoje";
  if (d.toDateString() === yesterday.toDateString()) return "Ontem";
  return d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
};
const time = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

export default function CommandsPage() {
  const navigate = useNavigate();
  const phone = useIsMobile();
  const { setActiveProjectId, setActiveSessionId, refreshSessions } = useApp();
  const [items, setItems] = useState<Entry[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async (before?: string | null) => {
    setLoading(true);
    try {
      const { data } = await api.get<{ items: Entry[]; more: boolean; next: string | null }>("/commands", { params: before ? { before } : {} });
      setItems((prev) => (before && prev ? [...prev, ...data.items] : data.items));
      setNext(data.next);
      setMore(data.more);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const q = fold(query.trim());
    return (items ?? []).filter((e) => {
      if (filter === "actions" && !e.tools.length) return false;
      if (filter === "failed" && !e.tools.some((t) => t.status === "error" || t.status === "denied")) return false;
      if (filter === "questions" && e.tools.length) return false;
      if (!q) return true;
      return fold(`${e.user} ${e.answer} ${e.tools.map((t) => t.summary).join(" ")}`).includes(q);
    });
  }, [items, query, filter]);

  const groups = useMemo(() => {
    const out: { day: string; entries: Entry[] }[] = [];
    for (const e of shown) {
      const day = dayLabel(e.at);
      if (out[out.length - 1]?.day !== day) out.push({ day, entries: [] });
      out[out.length - 1].entries.push(e);
    }
    return out;
  }, [shown]);

  const promote = async (e: Entry) => {
    try {
      await api.post(`/commands/${e.session_id}/promote`);
      setActiveProjectId(null); // panel conversations are in "chat livre"
      setActiveSessionId(e.session_id);
      refreshSessions();
      navigate("/");
    } catch (err) {
      toast.error(errMsg(err));
    }
  };
  const remove = async (e: Entry) => {
    const what = e.user.length > 90 ? `${e.user.slice(0, 90)}…` : e.user;
    if (!(await askFirst({ title: "Apagar este comando?", text: `“${what}” sai do registro com a resposta. O que ela executou não é desfeito.` }))) return;
    try {
      await api.delete(`/sessions/${e.session_id}`);
      setItems((prev) => prev?.filter((x) => x.session_id !== e.session_id) ?? null);
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  const body = (
    <>
      <p className="text-sm text-fg-muted mt-2 max-w-xl">
        O que você pediu à Lumna pelo assistente: o pedido, a resposta e o que ela executou. Quando você continua conversando no assistente, a conversa vai para a barra lateral.
      </p>

      <div className="mt-6 flex flex-col sm:flex-row gap-2 sm:items-center">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-fg-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar nos comandos…" data-testid="commands-search"
            className="w-full h-10 rounded-lg bg-surface-sunken/70 border border-line pl-9 pr-3 text-sm text-fg placeholder:text-fg-faint focus:outline-none focus:border-brand-500" />
        </div>
        <div className="flex gap-1 overflow-x-auto pg-chips">
          {FILTERS.map((f) => (
            <button key={f.key} onClick={() => setFilter(f.key)} aria-pressed={filter === f.key} data-testid={`commands-filter-${f.key}`}
              className={`shrink-0 px-3 h-9 rounded-lg text-xs transition-colors ${filter === f.key ? "bg-brand-500/20 text-brand-200 border border-brand-500/40" : "text-fg-muted border border-line hover:text-fg"}`}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-6 space-y-6">
        {items === null ? (
          <Loader2 className="w-5 h-5 animate-spin text-fg-subtle" />
        ) : !shown.length ? (
          <p className="text-sm text-fg-subtle" data-testid="commands-empty">{items.length ? "Nada com esse filtro." : "Nenhum comando ainda. Abra o assistente (gesto da borda) e peça algo."}</p>
        ) : (
          groups.map((g) => (
            <section key={g.day} className="space-y-2">
              <h2 className="text-xs uppercase tracking-wider text-fg-subtle capitalize">{g.day}</h2>
              {g.entries.map((e) => {
                const expanded = open === e.session_id;
                return (
                  <article key={e.session_id} className="rounded-xl border border-line bg-surface-sunken/40 p-3 space-y-2" data-testid="command-entry">
                    <div className="flex items-start gap-3">
                      <span className="text-[11px] text-fg-subtle font-mono pt-0.5 shrink-0">{time(e.at)}</span>
                      <p className="flex-1 text-sm text-fg-strong font-medium" data-testid="command-user">{e.user}</p>
                    </div>
                    {!!e.tools.length && <div className="pl-12"><ToolTrail tools={e.tools} sessionId={e.session_id} /></div>}
                    {e.answer && (
                      <button onClick={() => setOpen(expanded ? null : e.session_id)} className="block w-full text-left pl-12" aria-expanded={expanded}>
                        <div className={`text-sm text-fg-muted leading-relaxed ${expanded ? "" : "line-clamp-2"}`} data-testid="command-answer">
                          <Markdown>{e.answer}</Markdown>
                        </div>
                      </button>
                    )}
                    <div className="pl-12 flex items-center gap-1">
                      <button onClick={() => promote(e)} data-testid="command-promote" className="inline-flex items-center gap-1.5 text-xs text-brand-300 hover:text-brand-200 px-2 py-1 rounded hover:bg-brand-400/10">
                        <MessageSquare className="w-3.5 h-3.5" /> Abrir como conversa
                      </button>
                      <button onClick={() => remove(e)} data-testid="command-delete" aria-label="Apagar" title="Apagar" className="ml-auto w-8 h-8 grid place-items-center rounded text-fg-faint hover:text-danger-300">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </section>
          ))
        )}
        {more && (
          <button onClick={() => load(next)} disabled={loading} className="w-full h-10 rounded-lg border border-line text-sm text-fg-muted hover:text-fg" data-testid="commands-more">
            {loading ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : "Carregar mais"}
          </button>
        )}
      </div>
    </>
  );
  if (phone) return <PhonePage title="Comandos" testid="commands-page" backId="commands-back-link">{body}</PhonePage>;
  return (
    <div className="grain min-h-screen bg-tone-app text-fg" data-testid="commands-page">
      <div className="relative z-10 max-w-3xl mx-auto px-4 md:px-8 py-6 md:py-10">
        <Link to="/" data-testid="commands-back-link" className="inline-flex items-center gap-1.5 text-xs text-fg-muted hover:text-fg-strong">
          <ArrowLeft className="w-3.5 h-3.5" /> voltar ao cockpit
        </Link>
        <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight mt-6">Comandos<span className="text-brand-400">.</span></h1>
        {body}
      </div>
    </div>
  );
}
