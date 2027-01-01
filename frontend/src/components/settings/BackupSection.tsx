import { useRef, useState } from "react";
import { DatabaseBackup, Download, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { api, errMsg, startDownload } from "@/lib/api";

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="border border-line rounded-xl bg-tone-panel/70 p-4 md:p-5 space-y-3">
    <h3 className="font-display text-base font-semibold text-fg-strong">{title}</h3>
    {children}
  </section>
);

export const BackupSection = () => {
  const [files, setFiles] = useState(true);
  const [lock, setLock] = useState("");    // locks the keys in the file
  const [unlock, setUnlock] = useState(""); // opens them on the way back
  const [exporting, setExporting] = useState(false);
  const [pending, setPending] = useState<File | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [progress, setProgress] = useState(0);
  const picker = useRef<HTMLInputElement>(null);

  const doExport = async () => {
    setExporting(true);
    try {
      const { data } = await api.post("/backup/download-token", { files, password: lock });
      const d = new Date(), two = (n: number) => String(n).padStart(2, "0");
      startDownload(data.url, `lumna-backup-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.zip`);
      toast.success("Gerando o backup… o download começa em instantes");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setTimeout(() => setExporting(false), 1500);
    }
  };

  const doRestore = async () => {
    if (!pending) return;
    setRestoring(true);
    setProgress(0);
    try {
      const form = new FormData();
      form.append("file", pending);
      form.append("password", unlock);
      const { data } = await api.post("/backup/restore", form, {
        timeout: 0,
        onUploadProgress: (e) => e.total && setProgress(Math.round((e.loaded / e.total) * 100)),
      });
      const n = data.collections?.messages ?? 0;
      toast.success(`Backup restaurado: ${n} mensagens${data.files ? `, ${data.files} arquivos de projeto` : ""}.`);
      if (data.keys_lost) toast.warning(`${data.keys_lost} chave(s) vieram de outra instalação e não abriram. Restaure de novo com a senha das chaves, se o backup tiver uma, ou digite-as de novo.`, { duration: 10000 });
      setTimeout(() => window.location.assign("/"), 1800);
    } catch (e) {
      toast.error(errMsg(e));
      setRestoring(false);
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="space-y-5 max-w-xl" data-testid="backup-section">
      <p className="text-sm text-fg-muted leading-relaxed">
        Tudo do LUMNA fica neste aparelho. Guarde um backup de vez em quando (no Google Drive, por exemplo) para não perder nada se o app
        for desinstalado ou o celular tiver problema.
      </p>

      <Group title="Exportar">
        <ul className="text-xs text-fg-muted list-disc pl-5 space-y-0.5">
          <li>Conversas, anexos, projetos, memórias, skills, providers e configurações</li>
          <li>Com uma senha sua, as chaves voltam em qualquer aparelho: as de API, a do GitHub e a que assina os apps da Emma</li>
          <li>Sem senha, elas só abrem nesta instalação e se perdem se o LUMNA for desinstalado</li>
          <li>Não inclui o login (sua senha continua a do aparelho onde restaurar)</li>
        </ul>
        <label className="flex items-center gap-3 text-sm text-fg">
          <Switch data-testid="backup-files-switch" checked={files} onCheckedChange={(v: boolean) => setFiles(v)} />
          Incluir os arquivos dos projetos <span className="text-xs text-fg-subtle">(sem node_modules, .git, build…)</span>
        </label>
        <label className="block space-y-1.5 text-sm text-fg">
          <span>Senha para as chaves <span className="text-xs text-fg-subtle">(8 letras ou mais; guarde bem, não dá para recuperar)</span></span>
          <Input data-testid="backup-lock" type="password" autoComplete="new-password" value={lock} onChange={(e) => setLock(e.target.value)} />
        </label>
        <Button data-testid="backup-export-btn" onClick={doExport} disabled={exporting || (lock.length > 0 && lock.length < 8)} className="bg-brand-500 hover:bg-brand-400 text-white">
          {exporting ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Download className="w-4 h-4 mr-1.5" />} Baixar backup (.zip)
        </Button>
      </Group>

      <Group title="Restaurar">
        <p className="text-xs text-fg-muted leading-relaxed">
          Substitui as conversas, projetos, memórias, skills e configurações deste aparelho pelas do backup. Antes, uma cópia do estado
          atual é guardada automaticamente.
        </p>
        <label className="block space-y-1.5 text-sm text-fg">
          <span>Senha das chaves <span className="text-xs text-fg-subtle">(se o backup foi feito com uma)</span></span>
          <Input data-testid="backup-unlock" type="password" autoComplete="off" value={unlock} onChange={(e) => setUnlock(e.target.value)} />
        </label>
        <input ref={picker} type="file" accept=".zip,application/zip" className="hidden" data-testid="backup-restore-input"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setPending(f); }} />
        <Button data-testid="backup-restore-btn" variant="outline" onClick={() => picker.current?.click()} disabled={restoring} className="border-line-strong text-fg">
          {restoring ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Upload className="w-4 h-4 mr-1.5" />}
          {restoring ? (progress < 100 ? `Enviando… ${progress}%` : "Restaurando…") : "Escolher backup…"}
        </Button>
      </Group>

      <AlertDialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent className="bg-tone-panel border-line" data-testid="backup-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2"><DatabaseBackup className="w-5 h-5 text-warn-300" /> Restaurar este backup?</AlertDialogTitle>
            <AlertDialogDescription className="text-fg-muted">
              <span className="font-mono text-fg">{pending?.name}</span> vai substituir os dados atuais deste aparelho. Uma cópia do estado
              atual é guardada antes, por segurança.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction data-testid="backup-confirm-btn" onClick={doRestore} className="bg-warn-600 hover:bg-warn-500 text-white">Restaurar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
