// Behind her photo: what she did and its receipt, what waits for him, the files, what she made, and how she is.
// In a project, that project's; in the Chat, everything. Read from the app's records (backend panel.py).
import { ChangeEvent, useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui/sonner";
import { useApp } from "@/context/AppContext";
import { ArtifactTile, ArtifactViewer, keyOf } from "@/components/common/ArtifactCard";
import { BUSY, EMMA_LABEL, EmmaAvatar, type EmmaState } from "@/components/common/EmmaAvatar";
import { Folha } from "@/components/common/Folha";
import { Reading, isProse } from "@/components/common/Reading";
import { PrivateSwitch } from "@/components/shell/ProfileButton";
import { VoiceSection } from "@/components/settings/VoiceSection";
import "@/components/settings/phone.css";
import { AskAction, AskTool, SeeChange } from "@/components/chat/AskCard";
import { askedFor } from "@/components/chat/ToolTrail";
import { api, errMsg, startDownload } from "@/lib/api";
import { useBackCloses } from "@/lib/backCloses";
import { squarePhoto } from "@/lib/emmaPhoto";
import { ago, usePanel, type Act, type Asked, type Kept, type Place } from "@/lib/panel";
import { useNsfw } from "@/lib/profile";
import type { Project } from "@/lib/types";
import { Ic, type IcName } from "./Ic";
import { Tile } from "./ProjectsHome";

const TABS = [["activity", "Atividade e provas", "ativ"], ["approvals", "Aprovações", "mao"], ["files", "Arquivos", "arq"], ["artifacts", "Artefatos", "art"], ["self", "Personalidade", "eu"]] as const;
export type PanelTab = (typeof TABS)[number][0];
type Node = { name: string; path: string; type: "dir" | "file"; children?: Node[]; ignored?: boolean; size?: number };
type Ctx = { project: Project | null; again: unknown; filter: string; where: (x: Place) => string; goTo: (p: Place, message?: string) => void };
const FACE: Record<Act["state"], [string, IcName]> = { ok: ["", "ok"], bad: ["b", "x"], no: ["n", "x"], held: ["w", "alerta"] };
const Hint = ({ children }: { children: React.ReactNode }) => <p className="lm-hint" style={{ marginTop: 12 }}>{children}</p>;
const size = (n = 0) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1).replace(".", ",")} MB`);

const Activity = ({ project, again, filter, goTo }: Ctx) => {
  const [list] = usePanel<Act[]>("activity", { project_id: project?.id, session_id: filter || undefined }, again);
  const [open, setOpen] = useState<Act | null>(null);
  if (!list) return null;
  if (!list.length) return <Hint>Nada por aqui ainda. O que ela fizer aparece com a prova junto.</Hint>;
  return (
    <>
      {list.map((a) => (
        <button key={a.id} className="lm-rw" onClick={() => setOpen(a)} data-testid={`activity-${a.state}`}>
          <span className={`lm-ic ${FACE[a.state][0]}`}><Ic n={FACE[a.state][1]} /></span>
          <span className="m"><b className="line-clamp-2">{a.title}</b><small>{!project && `${a.project || "Chat"} · `}{ago(a.at)}</small></span>
          <Ic n="vai" className="e" />
        </button>
      ))}
      <Folha open={!!open} onClose={() => setOpen(null)} title={open?.title ?? ""} hint={open ? `${ago(open.at)}, na conversa ${open.session}` : ""} testId="activity-sheet">
        {open && (
          <>
            <div className={`lm-rc ${open.state === "held" ? "w" : ""}`}><b>Registro</b><code>{open.detail || (open.state === "bad" ? "Não deu certo, e nada mudou." : "Feito, sem mais detalhes.")}</code></div>
            <button className="lm-bt g w-full mt-3.5" onClick={() => goTo(open, open.message_id)} data-testid="activity-go">Ver na conversa</button>
          </>
        )}
      </Folha>
    </>
  );
};

const nameOf = (x: Asked) => {
  if (x.kind === "action") return { title: { edit: "Gravar", delete: "Apagar", move: "Mover", command: "Rodar", run: "Abrir o app", git_push: "Enviar ao GitHub" }[x.action.type] + " " + (x.action.path || x.action.command), by: "" };
  const t = x.tool;
  const [what, by] = askedFor(t);
  return { title: `${what.charAt(0).toUpperCase()}${what.slice(1)}`, by };
};
const Approvals = ({ project, again, filter, where }: Ctx) => {
  const [data, load] = usePanel<{ waiting: Asked[]; done: Asked[] }>("approvals", { project_id: project?.id, session_id: filter || undefined }, again);
  const { bumpActions } = useApp();
  if (!data) return null;
  const settled = () => { load(); setTimeout(load, 900); bumpActions(); };
  return (
    <>
      {data.waiting.length ? <p className="lm-sec">Esperando você</p> : <p className="lm-hint" style={{ margin: "12px 0 4px" }}>Nada esperando. Ela pede antes de apagar, enviar ou sair do projeto.</p>}
      {data.waiting.map((x) => (x.kind === "tool" ? <AskTool key={x.tool.id} t={x.tool} sessionId={x.session_id} onDone={settled} /> : <AskAction key={x.action.id} a={x.action} project={x.project} onDone={settled} />))}
      {!!data.done.length && <p className="lm-sec">Já respondidos</p>}
      {data.done.map((x, i) => {
        const { title, by } = nameOf(x);
        return (
          <div key={i} className="lm-rw" data-testid="approval-done">
            <span className={`lm-ic ${x.allowed ? "" : "n"}`}><Ic n={x.allowed ? "ok" : "x"} /></span>
            <span className="m"><b>{title}</b>{by && <small className="font-mono truncate">{by}</small>}<small>{x.allowed ? "Permitido" : "Negado"}{x.at && ` · ${ago(x.at)}`}{where(x)}</small>{x.kind === "action" && x.action.type === "edit" && <SeeChange a={x.action} />}</span>
          </div>
        );
      })}
    </>
  );
};

const FileSheet = ({ pid, node, onClose, onEdit }: { pid: string; node: Node | null; onClose: () => void; onEdit: (path: string) => void }) => {
  const [text, setText] = useState<string | null>(null);
  const [note, setNote] = useState("");  // why there is no text to show
  const path = node?.path;
  useEffect(() => {
    setText(null);
    setNote("");
    if (path) api.get(`/projects/${pid}/file`, { params: { path } }).then(({ data }) => (data.content && !data.binary && !data.too_large ? setText(data.content) : setNote(data.binary ? "Arquivo que não é texto." : data.too_large ? "Grande demais para mostrar aqui. Dá para baixar." : "Este arquivo ainda está vazio.")), (e) => setNote(errMsg(e)));
  }, [pid, path]);
  const save = async () => {
    try {
      const { data } = await api.get(`/projects/${pid}/download-token`, { params: { path } });
      startDownload(data.url, node!.name);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  return (
    <Folha open={!!node} onClose={onClose} title={node?.name ?? ""} testId="file-sheet">
      {note || text === null ? <p className="lm-hint">{note || "Abrindo…"}</p> : path && isProse(path) ? <div className="max-h-[56dvh] overflow-y-auto -mx-2"><Reading content={text} path={path} /></div> : <pre className="lm-pre max-h-[56dvh] overflow-y-auto">{text.slice(0, 60000)}</pre>}
      <div className="lm-two mt-3.5">
        <button className="lm-bt p" onClick={() => onEdit(path!)} data-testid="file-edit"><Ic n="lapis" />Editar</button>
        <button className="lm-bt g" onClick={save}><Ic n="baixa" />Baixar</button>
      </div>
    </Folha>
  );
};
const Files = ({ project, again, onEdit }: Ctx & { onEdit: (pid: string, path: string) => void }) => {
  const { projects } = useApp();
  const [pid, setPid] = useState<string | null>(project?.id ?? null);
  const [dir, setDir] = useState("");
  const [tree, setTree] = useState<Node[] | null>(null);
  const [file, setFile] = useState<Node | null>(null);
  useEffect(() => { setPid(project?.id ?? null); setDir(""); }, [project?.id]);
  useEffect(() => { setTree(null); }, [pid]);
  useEffect(() => { if (pid) api.get<Node[]>(`/projects/${pid}/tree`).then(({ data }) => setTree(data), () => setTree([])); }, [pid, again]);
  if (!pid) {
    return projects.length ? <div className="mt-3">{projects.map((p) => <button key={p.id} className="lm-rw" onClick={() => setPid(p.id)}><Tile p={p} /><span className="m"><b>{p.name}</b></span><Ic n="vai" className="e" /></button>)}</div>
      : <Hint>Os arquivos ficam nos projetos, e ainda não existe nenhum.</Hint>;
  }
  const at = dir ? dir.split("/").reduce<Node[]>((l, n) => l.find((x) => x.type === "dir" && x.name === n)?.children ?? [], tree ?? []) : tree;
  const shown = (at ?? []).filter((n) => !n.ignored);
  const up = dir ? () => setDir(dir.split("/").slice(0, -1).join("/")) : project ? undefined : () => setPid(null);
  return (
    <div data-testid="panel-files">
      {up && <button className="lm-rw" onClick={up} data-testid="files-up"><Ic n="volta" /><span className="m"><b>{dir || projects.find((p) => p.id === pid)?.name}</b></span></button>}
      {shown.map((n) => (
        <button key={n.path} className="lm-rw" onClick={() => (n.type === "dir" ? setDir(n.path) : setFile(n))} data-testid={`panel-file-${n.path}`}>
          <Ic n={n.type === "dir" ? "pasta" : "arq"} />
          <span className="m"><b>{n.name}</b><small>{n.type === "dir" ? `${n.children?.length ?? 0} ${n.children?.length === 1 ? "item" : "itens"}` : size(n.size)}</small></span>
          <Ic n="vai" className="e" />
        </button>
      ))}
      {tree && !shown.length && <Hint>{dir ? "Esta pasta está vazia." : "Este projeto ainda não tem arquivos."}</Hint>}
      <FileSheet pid={pid} node={file} onClose={() => setFile(null)} onEdit={(path) => onEdit(pid, path)} />
    </div>
  );
};

const Artifacts = ({ project, again, filter }: Ctx) => {
  const [list] = usePanel<Kept[]>("artifacts", { project_id: project?.id, session_id: filter || undefined }, again);
  const [open, setOpen] = useState<Kept | null>(null);
  if (!list) return null;
  if (!list.length) return <Hint>Telas, apps e documentos que ela mandar na conversa ficam guardados aqui, para abrir ou baixar.</Hint>;
  return (
    <div className="lm-grid" data-testid="panel-artifacts">
      {list.map((a) => <ArtifactTile key={keyOf(a)} a={a} onOpen={() => setOpen(a)} />)}
      {open && <ArtifactViewer a={open} onClose={() => setOpen(null)} />}
    </div>
  );
};

const ROOM: Record<string, [string, string]> = {
  safe: ["Observar", "Ela lê e sugere. Não muda nada."],
  build: ["Dupla", "Ela escreve e testa no projeto. Apagar, enviar e sair do projeto pedem o seu sim."],
  full: ["Full", "Ela toca o projeto inteiro. Apagar e enviar continuam pedindo."],
};
const Self = ({ onPhoto, onVoice }: { onPhoto: () => void; onVoice: () => void }) => {
  const { settings, refreshConfig } = useApp();
  const nsfw = useNsfw();
  const ready = !!settings && settings.profile_nsfw === nsfw;  // (the other profile's text never shows here)
  const mine = ready ? (nsfw ? settings.personality : settings.personality_sfw) : "";
  const rules = ready ? (nsfw ? settings.system_prompt : settings.system_prompt_sfw) : "";
  const [sheet, setSheet] = useState<"" | "way" | "mem">("");
  const [text, setText] = useState("");
  const [law, setLaw] = useState("");
  const [mem] = usePanel<{ id: string; content: string; project: string }[]>("memories", {}, nsfw);
  const put = async (body: object) => {
    try {
      await api.put("/settings", body);
      await refreshConfig();
      return true;
    } catch (e) {
      toast.error(errMsg(e));
      return false;
    }
  };
  const now = settings?.sandbox_profile ?? "";
  return (
    <>
      <p style={{ marginTop: 8, color: "var(--lm-soft)" }} className="line-clamp-6 whitespace-pre-line">{mine.trim() || "Carinhosa e bem-humorada, do jeito original. Toque em “Jeito dela” para mudar."}</p>
      <div className="lm-big">
        <button style={{ background: "var(--lm-big)" }} disabled={!ready} onClick={() => { setText(mine); setLaw(rules); setSheet("way"); }} data-testid="self-way"><b>Jeito dela</b><span>Como ela fala com você</span><small>Toque para editar</small></button>
        <button style={{ background: "var(--lm-big2)" }} onClick={() => setSheet("mem")} data-testid="self-mem"><b>O que ela lembra</b><span>Coisas suas que ela guardou</span><small>{mem ? `${mem.length} ${mem.length === 1 ? "memória" : "memórias"}` : " "}</small></button>
      </div>
      <button className="lm-rw" onClick={onVoice} data-testid="self-voice"><Ic n="voz" /><span className="m"><b>Voz dela</b><small>Como ela soa, microfone e Oi Emma</small></span><Ic n="vai" className="e" /></button>
      <button className="lm-rw" onClick={onPhoto} data-testid="self-photo"><Ic n="eu" /><span className="m"><b>Foto dela</b><small>{settings?.emma_photo ? "Trocar ou voltar à original" : "Trocar por uma sua"}</small></span><Ic n="vai" className="e" /></button>
      <PrivateSwitch phone />
      <p className="lm-sec">O que ela faz sozinha</p>
      <div className="lm-trio" role="radiogroup">
        {Object.entries(ROOM).map(([k, [name]]) => <button key={k} role="radio" aria-checked={now === k} className={now === k ? "on" : ""} onClick={() => now !== k && put({ sandbox_profile: k })} data-testid={`room-${k}`}>{name}</button>)}
      </div>
      <p className="lm-hint">{ROOM[now]?.[1]}</p>
      <Folha open={sheet === "way"} onClose={() => setSheet("")} title="Jeito dela" testId="way-sheet">
        <p className="lm-sec">Personalidade</p>
        <textarea className="lm-ta" value={text} onChange={(e) => setText(e.target.value)} aria-label="Jeito dela" placeholder="Carinhosa e bem-humorada, do jeito original." />
        <p className="lm-sec">Diretrizes</p>
        <textarea className="lm-ta" value={law} onChange={(e) => setLaw(e.target.value)} aria-label="Diretrizes" placeholder="O que ela sempre segue, em qualquer conversa." data-testid="way-rules" />
        <button className="lm-bt p w-full" data-testid="way-save" onClick={async () => { if (await put(nsfw ? { personality: text, system_prompt: law } : { personality_sfw: text, system_prompt_sfw: law })) { toast.success("Salvo"); setSheet(""); } }}>Salvar</button>
      </Folha>
      <Folha open={sheet === "mem"} onClose={() => setSheet("")} title="O que ela lembra" testId="mem-sheet">
        {mem?.map((m) => <div key={m.id} className="lm-rw"><span className="m"><b>{m.content}</b><small>{m.project}</small></span></div>)}
        {mem && !mem.length && <p className="lm-hint">Nada guardado ainda. Ela guarda sozinha o que vale para depois, e avisa na conversa.</p>}
      </Folha>
    </>
  );
};

/** Her voice, over the panel: the same section the computer shows, in the chat's drawing. */
const HerVoice = ({ onClose }: { onClose: () => void }) => {
  useBackCloses(true, onClose);
  return (
    <div className="lm-ov" role="dialog" aria-label="Voz dela" data-testid="emma-voice">
      <header className="lm-head !items-center !justify-start !gap-3">
        <button className="lm-ib" onClick={onClose} aria-label="Voltar" data-testid="emma-voice-back"><Ic n="volta" /></button>
        <h1 className="lm-tt">Voz dela</h1>
      </header>
      <main className="lm-body lm-cfg"><VoiceSection /></main>
    </div>
  );
};

type Props = {
  project: Project | null; state: EmmaState; tab: PanelTab; setTab: (t: PanelTab) => void; voice: boolean; setVoice: (v: boolean) => void; waiting: number; again: unknown;
  onClose: () => void; goTo: Ctx["goTo"]; onEdit: (pid: string, path: string) => void;
};
export const EmmaPanel = ({ project, state, tab, setTab, voice, setVoice, waiting, again, onClose, goTo, onEdit }: Props) => {
  const { sessions, settings, refreshConfig } = useApp();
  const [filter, setFilter] = useState("");
  const [photo, setPhoto] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  useBackCloses(true, onClose);
  useEffect(() => setFilter(""), [project?.id]);
  const savePhoto = async (emma_photo: string) => {
    try {
      await api.put("/settings", { emma_photo });
      await refreshConfig();
      toast.success(emma_photo ? "Foto trocada" : "Foto original de volta");
    } catch (e) {
      toast.error(errMsg(e));
    }
    setPhoto(false);
  };
  const picked = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const data = await squarePhoto(file).catch(() => "");
    data ? savePhoto(data) : toast.error("Não consegui abrir essa imagem");
  };
  const changePhoto = () => (settings?.emma_photo ? setPhoto(true) : pick.current?.click());
  const ctx: Ctx = { project, again, filter, goTo, where: (x) => (project || !x.project ? "" : ` · ${x.project}`) };
  return (
    <div className="lm-ov" role="dialog" aria-label="Painel da Emma" data-testid="emma-panel">
      <header className="lm-head">
        <button className="lm-ib" onClick={onClose} aria-label="Fechar" data-testid="panel-close"><Ic n="x" /></button>
        <div className="lm-who"><EmmaAvatar size={112} state={state} /><b style={{ fontSize: 20, marginTop: 5 }}>Emma</b><span className="lm-st" data-busy={BUSY.has(state)}>{EMMA_LABEL[state]}</span></div>
        <button className="lm-ib" onClick={changePhoto} aria-label="Trocar foto" data-testid="panel-photo"><Ic n="lapis" /></button>
        <input ref={pick} type="file" accept="image/*" onChange={picked} className="hidden" />
      </header>
      <div className="lm-seg" role="tablist">
        {TABS.map(([k, name, icon]) => (
          <button key={k} role="tab" aria-selected={tab === k} aria-label={name} className={tab === k ? "on" : ""} onClick={() => setTab(k)} data-testid={`panel-${k}`}>
            <Ic n={icon} />{k === "approvals" && waiting > 0 && <span className="lm-badge">{waiting}</span>}
          </button>
        ))}
      </div>
      <section className="lm-body" data-testid={`panel-body-${tab}`}>
        <h2 className="lm-ptt">{TABS.find((t) => t[0] === tab)![1]}</h2>
        <p className="lm-hint">{tab === "self" ? "Vale em todas as conversas" : project ? `Projeto ${project.name}` : "Tudo, de todos os projetos"}</p>
        {project && sessions.length > 1 && (tab === "activity" || tab === "approvals" || tab === "artifacts") && (
          <div className="lm-fl">
            <button className={filter ? "" : "on"} onClick={() => setFilter("")}>Todas as conversas</button>
            {sessions.map((s) => <button key={s.id} className={filter === s.id ? "on" : ""} onClick={() => setFilter(s.id)}>{s.title}</button>)}
          </div>
        )}
        {tab === "activity" && <Activity {...ctx} />}
        {tab === "approvals" && <Approvals {...ctx} />}
        {tab === "files" && <Files {...ctx} onEdit={onEdit} />}
        {tab === "artifacts" && <Artifacts {...ctx} />}
        {tab === "self" && <Self onPhoto={changePhoto} onVoice={() => setVoice(true)} />}
      </section>
      {voice && <HerVoice onClose={() => setVoice(false)} />}
      <Folha open={photo} onClose={() => setPhoto(false)} title="Foto da Emma">
        <div className="lm-two mt-3"><button className="lm-bt p" onClick={() => pick.current?.click()}>Trocar foto</button><button className="lm-bt g" onClick={() => savePhoto("")}>Voltar à original</button></div>
      </Folha>
    </div>
  );
};
