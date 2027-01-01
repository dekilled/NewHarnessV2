// "Instalar o APK": the app a GitHub build of hers made (backend git_tools.py), brought to the phone and handed to
// Android, which asks him before installing. Outside the Android app, the page of the build on GitHub.
import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Loader2 } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { IN_ANDROID_APP, onNativeMessage, runNativeAction } from "@/lib/nativeApp";
import type { Message } from "@/lib/types";

type Job = { state: "idle" | "downloading" | "extracting" | "ready" | "error"; progress: number; error: string; file: string | null };
const LOOK = "mt-3 inline-flex items-center gap-2 min-h-11 max-w-full px-5 rounded-full bg-brand2-600 hover:bg-brand2-500 text-white text-[13.5px] font-medium transition-colors disabled:opacity-70";

export const ApkButton = ({ apk }: { apk: NonNullable<Message["apk"]> }) => {
  const [job, setJob] = useState<Job | null>(null);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const mine = useRef(false); // the installer's answers are for everyone: only the button he pressed shows them
  useEffect(() => onNativeMessage((m) => {
    if (m.type !== "update" || !mine.current) return;
    setNote({ text: m.message || (m.state === "installing" ? "Preparando a instalação…" : ""), bad: m.state === "error" });
  }), []);

  const busy = job?.state === "downloading" || job?.state === "extracting";
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => api.get<Job>("/github/apk").then(({ data }) => {
      setJob(data);
      if (data.state === "ready" && data.file) install(data.file);
      if (data.state === "error") setNote({ text: data.error, bad: true });
    }).catch(() => {}), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const install = (file: string) => runNativeAction(`update-install:${JSON.stringify({ file })}`);
  const press = async () => {
    mine.current = true;
    setNote(null);
    if (job?.state === "ready" && job.file) return install(job.file);
    try {
      const { data } = await api.post<Job>("/github/apk", apk);
      setJob(data);
    } catch (e) {
      setNote({ text: errMsg(e), bad: true });
    }
  };

  if (!IN_ANDROID_APP) {
    return <div><a href={apk.url} target="_blank" rel="noreferrer" className={LOOK} data-testid="apk-link"><ExternalLink className="w-4 h-4 shrink-0" /> <span className="truncate">Abrir o APK no GitHub</span></a></div>;
  }
  return (
    <div>
      <button type="button" onClick={press} disabled={busy} className={LOOK} data-testid="apk-install">
        {busy ? <Loader2 className="w-4 h-4 shrink-0 animate-spin" /> : <Download className="w-4 h-4 shrink-0" />}
        <span className="truncate">{busy ? (job?.state === "extracting" ? "Abrindo o pacote…" : `Baixando ${job?.progress ?? 0}%`) : `Instalar o APK${apk.size_mb ? ` · ${apk.size_mb} MB` : ""}`}</span>
      </button>
      {note?.text && <p className={`mt-1.5 text-[12.5px] ${note.bad ? "text-danger-300" : "text-fg-muted"}`} data-testid="apk-note">{note.text}</p>}
    </div>
  );
};
