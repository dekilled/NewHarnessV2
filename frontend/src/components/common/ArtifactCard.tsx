// What she made, in the conversation: a live miniature, Abrir (the whole screen, to be used) and Baixar.
// It runs in an isolated frame: no access to the LUMNA, and the miniature takes no touch.
import { ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Smartphone } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { AppScreen } from "@/components/app/AppScreen";
import { AuthImage } from "@/components/common/AuthImage";
import { Ic } from "@/components/mobile/Ic";
import { Reading } from "@/components/common/Reading";
import { API, api, downloadAttachment, errMsg, startDownload } from "@/lib/api";
import { appFrame } from "@/lib/appView";
import { useBackCloses } from "@/lib/backCloses";
import type { AppProcess, Artifact, Message } from "@/lib/types";

type App = NonNullable<Message["app"]>;
const STATIC = "python3 -m http.server";  // how the app serves plain pages (backend app_tools.py)
const KINDS = { page: "HTML", doc: "Documento", image: "Imagem" };
export const keyOf = (a: Artifact) => a.attachment_id ?? `${a.project_id}/${a.path}`;

// One key per project or attachment, shared by the cards on screen (it lives for hours on the server).
const keys = new Map<string, { at: number; token: Promise<string> }>();
const tokenFor = (url: string) => {
  const old = keys.get(url);
  if (old && Date.now() - old.at < 20 * 60000) return old.token;
  const token = api.get(url).then(({ data }) => data.token as string);
  token.catch(() => keys.delete(url));
  keys.set(url, { at: Date.now(), token });
  return token;
};
const addressOf = async (a: Artifact) =>
  a.attachment_id ? `${API}/pv/${await tokenFor(`/attachments/${a.attachment_id}/preview-token`)}/`
    : `${API}/pv/${await tokenFor(`/projects/${a.project_id}/preview-token`)}/${(a.path ?? "").split("/").map(encodeURIComponent).join("/")}`;

const useAddress = (a: Artifact | undefined, on: boolean) => {
  const [src, setSrc] = useState("");
  const key = a && keyOf(a);
  useEffect(() => {
    if (!on || !a || (a.kind === "image" && a.attachment_id)) return;
    let here = true;
    addressOf(a).then((u) => here && setSrc(u), () => {});
    return () => { here = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, on]);
  return src;
};

/** Close to the screen: far from it the frame goes away (each one is a page running). */
const useNear = () => {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const o = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "700px 0px" });
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, near] as const;
};

const Mini = ({ a, app }: { a?: Artifact; app?: App | null }) => {
  const [ref, near] = useNear();
  const page = useAddress(a, near);
  const [live, setLive] = useState("");
  const appId = app?.id, pid = app?.project_id;
  useEffect(() => {  // an app with no page of its own: its picture only while it is up
    if (!near || a || !pid) return;
    let here = true;
    (async () => {
      const { data } = await api.get<AppProcess[]>(`/projects/${pid}/processes`);
      const up = data.find((p) => p.kind === "app" && p.status === "running");
      if (up && here) setLive(appFrame(up, await tokenFor(`/projects/${pid}/preview-token`)).src);
    })().catch(() => {});
    return () => { here = false; };
  }, [near, a, appId, pid]);
  const src = page || live;
  return (
    <span ref={ref} aria-hidden="true">
      {a?.kind === "doc" ? <span className="lm-paper"><b>{a.title}</b>{(a.text ?? "").replace(/^#\s+.+\n*/, "").replace(/[*_`#>]+/g, "")}</span>
        : a?.kind === "image" ? (a.attachment_id ? near && <AuthImage path={`/attachments/${a.attachment_id}`} className="w-full h-full object-cover" /> : src && <img src={src} alt="" className="w-full h-full object-contain" />)
          : near && src ? <iframe title="" src={src} sandbox="allow-scripts" tabIndex={-1} {...{ inert: true }} />
            : <span className="lm-idle">{a ? <Loader2 className="animate-spin" /> : <Smartphone />}</span>}
    </span>
  );
};

export const saveArtifact = async (a: Artifact) => {
  try {
    if (a.attachment_id) return await downloadAttachment(a.attachment_id, `${a.title}.${a.kind === "image" ? "png" : "html"}`);
    const { data } = await api.get(`/projects/${a.project_id}/artifact-token`, { params: { path: a.path } });
    startDownload(data.url, data.name);
    toast.success(`Baixando ${data.name}`);
  } catch (e) {
    toast.error(errMsg(e));
  }
};
const saveApp = async (app: App) => {
  try {
    const { data } = await api.get(`/projects/${app.project_id}/download-token`, { params: { path: app.folder || "" } });
    startDownload(data.url, "app.zip");
    toast.success("Baixando o app.zip");
  } catch (e) {
    toast.error(errMsg(e));
  }
};

/** Open on the whole screen, to be used. */
export const ArtifactViewer = ({ a, onClose }: { a: Artifact; onClose: () => void }) => {
  useBackCloses(true, onClose);
  const src = useAddress(a, true);
  const [text, setText] = useState<string | null>(null);
  const doc = a.kind === "doc";
  useEffect(() => {
    if (doc) api.get(`/projects/${a.project_id}/file`, { params: { path: a.path } }).then(({ data }) => setText(data.content), (e) => { toast.error(errMsg(e)); setText(a.text ?? ""); });
  }, [a, doc]);
  return createPortal(
    <div className="lm lm-ov top" role="dialog" aria-label={a.title} data-testid="artifact-viewer">
      <div className="lm-bar">
        <button type="button" className="lm-ib" onClick={onClose} aria-label="Fechar" data-testid="artifact-close"><Ic n="x" /></button>
        <b>{a.title}</b>
        <button type="button" className="lm-bt g" onClick={() => saveArtifact(a)} data-testid="artifact-save-open"><Ic n="baixa" />Baixar</button>
      </div>
      <div className="relative flex-1 min-h-0">
        {doc ? text === null ? <Wait /> : <Reading content={text} />
          : a.kind === "image" ? (a.attachment_id ? <AuthImage path={`/attachments/${a.attachment_id}`} className="w-full h-full object-contain" /> : <img src={src} alt={a.title} className="w-full h-full object-contain bg-white" />)
            : src ? <iframe title={a.title} src={src} sandbox="allow-scripts allow-forms allow-popups allow-modals" className="w-full h-full border-0 bg-white" data-testid="artifact-frame" /> : <Wait />}
      </div>
    </div>,
    document.body,
  );
};
const Wait = () => <div className="h-full grid place-items-center"><Loader2 className="animate-spin" /></div>;

const Shell = ({ title, about, mini, onOpen, onSave, testId }: { title: string; about: string; mini: ReactNode; onOpen: () => void; onSave: () => void; testId: string }) => (
  <div className="lm lm-art max-w-[440px]" data-testid={testId}>
    <button type="button" className="lm-shot" onClick={onOpen} aria-label={`Abrir ${title}`}>{mini}</button>
    <div className="lm-artb">
      <h3>{title}</h3>
      <p>{about}</p>
      <div className="lm-two">
        <button type="button" className="lm-bt p" onClick={onOpen} data-testid="artifact-open"><Ic n="abre" />Abrir</button>
        <button type="button" className="lm-bt g" onClick={onSave} data-testid="artifact-save"><Ic n="baixa" />Baixar</button>
      </div>
    </div>
  </div>
);

/** The screens of one answer. The app she opened and its page are the same thing: one card, which opens the app. */
export const ArtifactCards = ({ msg, name }: { msg: Message; name: (pid: string) => string | undefined }) => {
  const [open, setOpen] = useState<Artifact | null>(null);
  const [app, setApp] = useState(false);
  const found = msg.artifacts ?? [];
  // (She opened one page of the project, and not its first: that page's own card already opens it.)
  const ran = msg.app && !(msg.app.command.startsWith(STATIC) && found.some((a) => a.kind === "page") && !found.some((a) => /(^|\/)index\.html$/i.test(a.path ?? ""))) ? msg.app : null;
  const inApp = ran ? found.find((a) => a.kind === "page" && a.project_id === ran.project_id && a.path === [ran.folder, "index.html"].filter(Boolean).join("/")) : undefined;
  if (msg.streaming || (!found.length && !ran)) return null;
  return (
    <>
      {ran && (
        <Shell testId="artifact-app" title={inApp?.title || name(ran.project_id) || "O app"} about={inApp?.about || "App funcionando"} mini={<Mini a={inApp} app={ran} />}
          onOpen={() => setApp(true)} onSave={() => (inApp ? saveArtifact(inApp) : saveApp(ran))} />
      )}
      {found.filter((a) => a !== inApp).map((a) => (
        <Shell key={keyOf(a)} testId={`artifact-${a.path || "screen"}`} title={a.title} about={a.about || (a.kind === "page" ? "Tela pronta para usar" : KINDS[a.kind])} mini={<Mini a={a} />} onOpen={() => setOpen(a)} onSave={() => saveArtifact(a)} />
      ))}
      {open && <ArtifactViewer a={open} onClose={() => setOpen(null)} />}
      {app && ran && <AppScreen app={ran} onClose={() => setApp(false)} />}
    </>
  );
};

/** The small one of the Artefatos grid. */
export const ArtifactTile = ({ a, onOpen }: { a: Artifact; onOpen: () => void }) => (
  <button type="button" className="lm-art" onClick={onOpen} data-testid={`tile-${a.path || a.attachment_id}`}>
    <span className="lm-shot"><Mini a={a} /></span>
    <span className="lm-artb"><h3>{a.title}</h3><p>{a.path && /\.svg$/i.test(a.path) ? "Desenho" : KINDS[a.kind]}</p></span>
  </button>
);
