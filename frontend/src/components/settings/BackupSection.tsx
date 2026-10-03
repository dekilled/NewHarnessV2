import { useRef, useState } from "react";
import { DatabaseBackup, Download, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { api, errMsg, startDownload } from "@/lib/api";

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="border border-slate-800 rounded-xl bg-tone-panel/70 p-4 md:p-5 space-y-3">
    <h3 className="font-display text-base font-semibold text-slate-100">{title}</h3>
    {children}
  </section>
);

export const BackupSection = () => {
  const [files, setFiles] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [pending, setPending] = useState<File | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [progress, setProgress] = useState(0);
  const picker = useRef<HTMLInputElement>(null);

  const doExport = async () => {
    setExporting(true);
    try {
      const { data } = await api.get("/backup/download-token", { params: { files } });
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
      const { data } = await api.post("/backup/restore", form, {
        timeout: 0,
        onUploadProgress: (e) => e.total && setProgress(Math.round((e.loaded / e.total) * 100)),
      });
      const n = data.collections?.messages ?? 0;
      toast.success(`Backup restaurado: ${n} mensagens${data.files ? `, ${data.files} arquivos de projeto` : ""}.`);
      if (data.keys_lost) toast.warning(`${data.keys_lost} chave(s) de API vieram de outro aparelho e precisam ser digitadas de novo (Providers / Imagens / Voz / Embeddings).`, { duration: 10000 });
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
      <p className="text-sm text-slate-400 leading-relaxed">
        Tudo do LUMNA fica neste aparelho. Guarde um backup de vez em quando (no Google Drive, por exemplo) para não perder nada se o app
        for desinstalado ou o celular tiver problema.
      </p>

      <Group title="Exportar">
        <ul className="text-xs text-slate-400 list-disc pl-5 space-y-0.5">
          <li>Conversas, anexos, projetos, memórias, skills, providers e configurações</li>
          <li>Chaves de API vão cifradas: só voltam neste aparelho; em outro, digite-as de novo</li>
          <li>Não inclui o login (sua senha continua a do aparelho onde restaurar)</li>
        </ul>
        <label className="flex items-center gap-3 text-sm text-slate-200">
          <Switch data-testid="backup-files-switch" checked={files} onCheckedChange={(v: boolean) => setFiles(v)} />
          Incluir os arquivos dos projetos <span className="text-xs text-slate-500">(sem node_modules, .git, build…)</span>
        </label>
        <Button data-testid="backup-export-btn" onClick={doExport} disabled={exporting} className="bg-indigo-600 hover:bg-indigo-500 text-white">
          {exporting ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Download className="w-4 h-4 mr-1.5" />} Baixar backup (.zip)
        </Button>
      </Group>

      <Group title="Restaurar">
        <p className="text-xs text-slate-400 leading-relaxed">
          Substitui as conversas, projetos, memórias, skills e configurações deste aparelho pelas do backup. Antes, uma cópia do estado
          atual é guardada automaticamente.
        </p>
        <input ref={picker} type="file" accept=".zip,application/zip" className="hidden" data-testid="backup-restore-input"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setPending(f); }} />
        <Button data-testid="backup-restore-btn" variant="outline" onClick={() => picker.current?.click()} disabled={restoring} className="border-slate-700 text-slate-200">
          {restoring ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Upload className="w-4 h-4 mr-1.5" />}
          {restoring ? (progress < 100 ? `Enviando… ${progress}%` : "Restaurando…") : "Escolher backup…"}
        </Button>
      </Group>

      <AlertDialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent className="bg-tone-panel border-slate-800" data-testid="backup-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2"><DatabaseBackup className="w-5 h-5 text-amber-300" /> Restaurar este backup?</AlertDialogTitle>
            <AlertDialogDescription className="text-slate-400">
              <span className="font-mono text-slate-200">{pending?.name}</span> vai substituir os dados atuais deste aparelho. Uma cópia do estado
              atual é guardada antes, por segurança.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction data-testid="backup-confirm-btn" onClick={doRestore} className="bg-amber-600 hover:bg-amber-500 text-white">Restaurar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
