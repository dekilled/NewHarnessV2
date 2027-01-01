// Projetos: only projects, each with its last conversation. A tap opens it where he left off.
import { ReactNode, useState } from "react";
import { useApp } from "@/context/AppContext";
import { NewProjectDialog } from "@/components/sidebar/NewProjectDialog";
import { projectColor } from "@/components/sidebar/ProjectsTab";
import { ago, type Home } from "@/lib/panel";
import { Ic } from "./Ic";

export const Tile = ({ p }: { p: { id: string; name: string } }) => <span className="lm-tl" style={{ "--pc": projectColor(p.id) } as React.CSSProperties}>{p.name.charAt(0).toUpperCase()}</span>;

export const ProjectsHome = ({ home, waiting, onOpen }: { home: Home | null; waiting: Set<string>; onOpen: (pid: string, sid: string | null) => void }) => {
  const { projects } = useApp();
  const [creating, setCreating] = useState(false);
  const of = (id: string) => home?.projects[id];
  const list = [...projects].sort((a, b) => (of(b.id)?.last.updated_at ?? "").localeCompare(of(a.id)?.last.updated_at ?? ""));
  return (
    <section className="lm-body" data-testid="projects-home">
      {list.map((p) => {
        const t = of(p.id);
        return (
          <button key={p.id} className="lm-cd" data-testid={`project-card-${p.folder}`} onClick={() => onOpen(p.id, t?.last.id ?? null)}>
            <Tile p={p} />
            <span>
              <b>{p.name}</b>
              <i>{t?.last.title ?? (home ? "Nenhuma conversa ainda" : " ")}</i>
              {waiting.has(p.id) ? <small className="w">esperando você</small> : t && <small>{ago(t.last.updated_at)} · {t.count} {t.count === 1 ? "conversa" : "conversas"}</small>}
            </span>
            <Ic n="vai" />
          </button>
        );
      })}
      <button className="lm-new" onClick={() => setCreating(true)} data-testid="new-project-btn">Novo projeto</button>
      <p className="lm-hint">Ou peça no Chat. Quando a Emma cria o projeto, a conversa vem pra cá junto.</p>
      <NewProjectDialog open={creating} onOpenChange={setCreating} />
    </section>
  );
};

/** Terminal, editor and memory belong to a project: which one. */
export const PickProject = ({ onPick, children }: { onPick: (pid: string) => void; children?: ReactNode }) => {
  const { projects } = useApp();
  return (
    <section className="lm-body">
      {children}
      <p className="lm-hint mb-3">{projects.length ? "De qual projeto?" : "Isso funciona dentro de um projeto, e ainda não existe nenhum."}</p>
      {projects.map((p) => <button key={p.id} className="lm-cd" onClick={() => onPick(p.id)} data-testid={`pick-${p.folder}`}><Tile p={p} /><span><b>{p.name}</b></span><Ic n="vai" /></button>)}
    </section>
  );
};
