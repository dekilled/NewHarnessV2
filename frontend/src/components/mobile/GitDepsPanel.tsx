import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronDown, Download, GitBranch, GitPullRequestArrow, Loader2, Lock, Package, UploadCloud } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { askFirst } from "@/components/common/AskFirst";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { api, errMsg } from "@/lib/api";

type Repo = { full_name: string; private: boolean; description: string; default_branch?: string };
type Branches = { branches: string[]; default: string; current?: string; here?: string[]; offline?: string };
type GitStatus = { is_repo: boolean; repo?: string; branch?: string; changes?: string[]; unsent?: boolean };
type Dep = { label: string; command: string };
type Line = { n: number; line: string; error: boolean; t: string };

const Card = ({ title, icon: Icon, children, testId }: { title: string; icon: any; children: React.ReactNode; testId: string }) => (
  <section className="rounded-xl border border-line bg-surface/50 p-4" data-testid={testId}>
    <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-fg-muted mb-3"><Icon className="w-3.5 h-3.5" /> {title}</div>
    {children}
  </section>
);
const btn = "inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3 py-2 rounded-lg text-sm transition-colors active:scale-[0.98] disabled:opacity-40";

/** The branches of a repository, with a search when they are many. */
const BranchList = ({ url, chosen, busy, onPick }: { url: string; chosen?: string; busy?: string; onPick: (name: string, b: Branches) => void }) => {
  const [data, setData] = useState<Branches | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    let on = true;
    setData(null);
    api.get<Branches>(url).then((r) => on && setData(r.data)).catch((e) => { if (on) { toast.error(errMsg(e)); setData({ branches: [], default: "" }); } });
    return () => { on = false; };
  }, [url]);
  if (!data) return <Loader2 className="w-5 h-5 animate-spin text-fg-subtle my-3" />;
  const now = chosen ?? data.current ?? "";
  const shown = data.branches.filter((b) => b.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="space-y-2" data-testid="branch-list">
      {data.offline && <p className="text-xs text-warn-300">Só os ramos que este aparelho conhece. {data.offline}</p>}
      {data.branches.length > 6 && (
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar ramo…" data-testid="branch-search"
          className="w-full min-h-[44px] bg-surface-sunken border border-line rounded-lg px-3 text-sm focus:outline-none focus:border-brand-500" />
      )}
      <div className="max-h-[44dvh] overflow-y-auto rounded-lg border border-line divide-y divide-line">
        {shown.map((b) => (
          <button key={b} disabled={!!busy} onClick={() => onPick(b, data)} aria-current={b === now} data-testid={`branch-${b}`}
            className={`w-full min-h-[46px] flex items-center gap-2 px-3 py-2 text-left text-sm disabled:opacity-50 ${b === now ? "text-brand2-300" : "text-fg"}`}>
            <span className="flex-1 min-w-0 break-all">{b}</span>
            {b === data.default && <span className="text-xs text-fg-subtle shrink-0">principal</span>}
            {data.here && !data.here.includes(b) && <span className="text-xs text-fg-subtle shrink-0">no GitHub</span>}
            {busy === b ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : b === now && <Check className="w-4 h-4 shrink-0" />}
          </button>
        ))}
        {!shown.length && <p className="p-3 text-sm text-fg-subtle">{q ? "Nenhum ramo com esse nome." : "Nenhum ramo encontrado."}</p>}
      </div>
    </div>
  );
};

const CloneSheet = ({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) => {
  const { refreshProjects, setActiveProjectId } = useApp();
  const [repos, setRepos] = useState<Repo[] | null>(null);
  const [busy, setBusy] = useState("");
  const [at, setAt] = useState(""); // whose branches are open
  const [branch, setBranch] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setAt("");
    setBranch({});
    setRepos(null);
    api.get("/github/repos").then(({ data }) => setRepos(data)).catch((e) => { toast.error(errMsg(e)); setRepos([]); });
  }, [open]);
  const clone = async (r: Repo) => {
    setBusy(r.full_name);
    try {
      const { data } = await api.post("/github/clone", { full_name: r.full_name, branch: branch[r.full_name] || "" });
      toast.success(`Clonado como projeto "${data.name}". Indexando…`);
      await refreshProjects();
      setActiveProjectId(data.id);
      onOpenChange(false);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="bg-tone-panel border-line max-h-[80dvh] overflow-y-auto rounded-t-2xl" data-testid="clone-sheet">
        <SheetHeader><SheetTitle className="font-display text-left">Clonar repositório</SheetTitle></SheetHeader>
        {!repos && <Loader2 className="w-5 h-5 animate-spin text-fg-subtle my-6" />}
        <div className="mt-3 divide-y divide-line">
          {repos?.map((r) => (
            <div key={r.full_name} className="py-2.5">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm text-fg-strong font-mono truncate flex items-center gap-1.5">{r.private && <Lock className="w-3 h-3 text-fg-subtle" />}{r.full_name}</div>
                {r.description && <div className="text-xs text-fg-subtle truncate">{r.description}</div>}
                <button onClick={() => setAt(at === r.full_name ? "" : r.full_name)} aria-expanded={at === r.full_name} disabled={!!busy} data-testid={`clone-branch-btn-${r.full_name}`}
                  className="mt-0.5 min-h-[40px] max-w-full inline-flex items-center gap-1.5 text-xs text-fg-muted hover:text-fg">
                  <GitBranch className="w-3.5 h-3.5 shrink-0" /><span className="truncate">ramo: <span className="text-brand2-300">{branch[r.full_name] || r.default_branch || "principal"}</span></span><ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${at === r.full_name ? "rotate-180" : ""}`} />
                </button>
              </div>
              <button data-testid={`clone-repo-btn-${r.full_name}`} disabled={!!busy} onClick={() => clone(r)} className={`${btn} bg-brand-500 hover:bg-brand-400 text-white`}>
                {busy === r.full_name ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Clonar
              </button>
            </div>
            {at === r.full_name && (
              <div className="mt-1"><BranchList url={`/github/branches?repo=${encodeURIComponent(r.full_name)}`} chosen={branch[r.full_name] || r.default_branch || ""}
                onPick={(b) => { setBranch((x) => ({ ...x, [r.full_name]: b })); setAt(""); }} /></div>
            )}
            </div>
          ))}
          {repos && !repos.length && <div className="text-sm text-fg-subtle py-4">Nenhum repositório acessível com este token.</div>}
        </div>
      </SheetContent>
    </Sheet>
  );
};

const BranchSheet = ({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; onDone: () => void }) => {
  const { activeProject } = useApp();
  const [busy, setBusy] = useState("");
  const go = async (name: string, b: Branches) => {
    if (!activeProject) return;
    if (name === b.current) return onOpenChange(false);
    setBusy(name);
    try {
      const { data: gs } = await api.get<GitStatus>(`/projects/${activeProject.id}/git/status`);
      const n = gs.changes?.length || 0;
      if (n && !(await askFirst({ title: n === 1 ? "Guardar a mudança antes?" : `Guardar as ${n} mudanças antes?`, text: `${n === 1 ? "Ela vira" : "Elas viram"} um commit no ramo ${b.current}, só neste aparelho, à sua espera quando você voltar para ele.`, action: "Guardar e trocar", safe: true }))) return;
      const { data } = await api.post(`/projects/${activeProject.id}/git/branch`, { name, keep: !!n });
      toast.success(data.brought ? `Trouxe o ramo ${name} do GitHub` : `Agora no ramo ${name}. Para o mais novo do GitHub, toque em Pull.`);
      onDone();
      onOpenChange(false);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="bg-tone-panel border-line max-h-[80dvh] overflow-y-auto rounded-t-2xl" data-testid="branch-sheet"
        onInteractOutside={(e) => { if ((e.detail.originalEvent.target as Element | null)?.closest?.(".ask, .ask-bg")) e.preventDefault(); }}>
        <SheetHeader><SheetTitle className="font-display text-left">Trocar de ramo</SheetTitle></SheetHeader>
        <div className="mt-3">{activeProject && <BranchList url={`/projects/${activeProject.id}/git/branches`} busy={busy} onPick={go} />}</div>
      </SheetContent>
    </Sheet>
  );
};

const GitCard = () => {
  const { activeProject, bumpActions, setBottomTab } = useApp();
  const [connected, setConnected] = useState<{ connected: boolean; login: string } | null>(null);
  const [gs, setGs] = useState<GitStatus | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [cloning, setCloning] = useState(false);
  const [branching, setBranching] = useState(false);

  const load = useCallback(async () => {
    const { data } = await api.get("/github/status");
    setConnected(data);
    if (activeProject) setGs((await api.get(`/projects/${activeProject.id}/git/status`)).data);
  }, [activeProject]);
  useEffect(() => {
    load();
  }, [load]);

  const run = async (kind: "pull" | "push") => {
    if (!activeProject) return;
    setBusy(kind);
    try {
      if (kind === "pull") {
        await api.post(`/projects/${activeProject.id}/git/pull`);
        toast.success("Pull concluído");
      } else {
        await api.post(`/projects/${activeProject.id}/git/commit-push`, { message: msg.trim() || "Enviar o que já está salvo" });
        toast.success("Commit & push enviado para a fila de aprovação");
        setMsg("");
        bumpActions();
        setBottomTab("approvals");
      }
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  };

  if (connected && !connected.connected) {
    return (
      <Card title="GitHub" icon={GitBranch} testId="git-card">
        <p className="text-sm text-fg-muted mb-3">Conecte sua conta com um token para clonar, fazer pull e push.</p>
        <Link to="/config?tab=github" data-testid="git-connect-link" className={`${btn} bg-brand-500 hover:bg-brand-400 text-white w-full md:w-auto`}>Conectar GitHub</Link>
      </Card>
    );
  }
  return (
    <Card title={`GitHub${connected ? ` · ${connected.login}` : ""}`} icon={GitBranch} testId="git-card">
      <button data-testid="git-clone-open-btn" onClick={() => setCloning(true)} className={`${btn} w-full border border-line-strong text-fg hover:bg-surface-raised`}>
        <Download className="w-4 h-4" /> Clonar repositório como projeto
      </button>
      {activeProject && gs?.is_repo && (
        <div className="mt-4 space-y-3" data-testid="git-repo-controls">
          <div className="text-xs font-mono text-fg-muted">
            {gs.repo || activeProject.folder} · <span className="text-brand2-300">{gs.branch}</span> · <span data-testid="git-changes-count">{gs.changes?.length || 0} alterações</span>
          </div>
          {!!gs.changes?.length && <pre className="text-[11px] font-mono text-fg-muted bg-surface-sunken rounded-lg p-2 max-h-28 overflow-y-auto">{gs.changes.join("\n")}</pre>}
          <button data-testid="git-branch-btn" disabled={!!busy} onClick={() => setBranching(true)} className={`${btn} w-full border border-line-strong text-fg hover:bg-surface-raised`}>
            <GitBranch className="w-4 h-4" /> Trocar de ramo
          </button>
          <button data-testid="git-pull-btn" disabled={!!busy} onClick={() => run("pull")} className={`${btn} w-full border border-line-strong text-fg hover:bg-surface-raised`}>
            {busy === "pull" ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitPullRequestArrow className="w-4 h-4" />} Pull
          </button>
          <input data-testid="git-commit-message-input" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="mensagem do commit" className="w-full min-h-[44px] md:min-h-0 bg-surface-sunken border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-brand-500" />
          <button data-testid="git-push-btn" disabled={!!busy || (gs.changes?.length ? !msg.trim() : !gs.unsent)} onClick={() => run("push")} className={`${btn} w-full bg-ok-600 hover:bg-ok-500 text-white font-medium`}>
            {busy === "push" ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />} {gs.changes?.length || !gs.unsent ? "Commit & push" : "Enviar o commit que faltou"} (requer aprovação)
          </button>
        </div>
      )}
      {activeProject && gs && !gs.is_repo && <p className="mt-3 text-xs text-fg-subtle">O projeto atual não é um repositório git.</p>}
      <CloneSheet open={cloning} onOpenChange={setCloning} />
      <BranchSheet open={branching} onOpenChange={setBranching} onDone={load} />
    </Card>
  );
};

const DepsCard = () => {
  const { activeProject, settings, refreshProcesses } = useApp();
  const [deps, setDeps] = useState<Dep[]>([]);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const last = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeProject) api.get(`/projects/${activeProject.id}/deps-suggestions`).then(({ data }) => setDeps(data));
  }, [activeProject, status]);

  useEffect(() => {
    if (!taskId) return;
    let alive = true;
    const tick = async () => {
      const { data } = await api.get(`/processes/${taskId}/logs`, { params: { since: last.current } });
      if (!alive) return;
      if (data.lines.length) {
        last.current = data.lines[data.lines.length - 1].n;
        setLines((l) => [...l, ...data.lines].slice(-800));
      }
      setStatus(data.process.status);
      if (data.process.status !== "running") {
        clearInterval(t);
        refreshProcesses();
      }
    };
    const t = setInterval(tick, 1500);
    tick();
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [taskId, refreshProcesses]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [lines]);

  const run = async (d: Dep) => {
    if (!activeProject) return;
    try {
      setLines([]);
      last.current = 0;
      const { data } = await api.post(`/projects/${activeProject.id}/tasks`, { command: d.command });
      setStatus("running");
      setTaskId(data.id);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  if (!activeProject) return null;
  const safe = settings?.sandbox_profile === "safe";  // Dupla (build) and Full install; Observar is read-only
  return (
    <Card title="Dependências" icon={Package} testId="deps-card">
      {safe && <p className="text-xs text-warn-300 mb-2">Instalar dependências exige o perfil Dupla (Config → Sandbox).</p>}
      {!deps.length && <p className="text-sm text-fg-subtle">Nenhum package.json ou requirements.txt encontrado.</p>}
      <div className="grid gap-2">
        {deps.map((d) => (
          <button key={d.command} data-testid={`deps-btn-${d.label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`} disabled={safe || status === "running"} onClick={() => run(d)} className={`${btn} border border-line-strong text-fg hover:bg-surface-raised justify-start font-mono`}>
            <Package className="w-4 h-4 text-brand2-400" /> {d.label}
          </button>
        ))}
      </div>
      {taskId && (
        <div className="mt-3" data-testid="deps-log">
          <div className="text-[11px] mb-1 text-fg-muted">status: <span className={status === "running" ? "text-warn-300" : status === "exited" ? "text-ok-300" : "text-danger-300"} data-testid="deps-status">{status}</span></div>
          <div className="bg-surface-sunken rounded-lg p-2 h-48 overflow-y-auto font-mono text-[11px] thin-scroll">
            {lines.map((l) => <div key={l.n} className={l.error ? "text-danger-300" : l.t === "sys" ? "text-brand-300" : "text-fg-muted"}>{l.line}</div>)}
            <div ref={endRef} />
          </div>
        </div>
      )}
    </Card>
  );
};

export const GitDepsPanel = () => (
  <div className="grid gap-3 md:grid-cols-2" data-testid="git-deps-panel">
    <GitCard />
    <DepsCard />
  </div>
);
