import { useState } from "react";
import { CheckCircle2, ClipboardCopy, Loader2, Stethoscope, XCircle } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { api, errMsg } from "@/lib/api";
import { IN_ANDROID_APP } from "@/lib/nativeApp";
import { clientTools, runDeviceTool } from "@/lib/deviceTools";

type Report = {
  build: string;
  profile: string;
  protocol: string;
  permissions: Record<string, string>;
  chat_route: { provider: string | null; host: string | null; model: string | null };
  phone_tools_from_app: string[];
  offered: string[];
  trace: any[];
};

const Row = ({ ok, title, detail }: { ok: boolean | null; title: string; detail: string }) => (
  <div className="flex items-start gap-2 py-1.5">
    {ok === null ? <span className="w-4 h-4 mt-0.5 rounded-full border border-line-bold shrink-0" /> : ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-ok-400 shrink-0" /> : <XCircle className="w-4 h-4 mt-0.5 text-danger-400 shrink-0" />}
    <div className="min-w-0">
      <div className="text-sm text-fg">{title}</div>
      <div className="text-[11px] text-fg-subtle font-mono break-words">{detail}</div>
    </div>
  </div>
);

/** Settings → Sandbox: checks every link between "abre o Spotify" and the phone, on this device. */
export const ToolsDiagnostics = () => {
  const [report, setReport] = useState<Report | null>(null);
  const [command, setCommand] = useState<any>(undefined);
  const [native, setNative] = useState<{ ok: boolean; summary: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const phone = clientTools();
      const [{ data }, cmd] = await Promise.all([
        api.get<Report>("/tools/diagnose", { params: { client_tools: phone.join(",") } }),
        api.post("/tools/diagnose/command", { text: "abre o spotify", client_tools: phone }),
      ]);
      setReport(data);
      setCommand(cmd.data.match);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const testNative = async () => {
    const r = await runDeviceTool(`diag-${Date.now()}`, "open_app", { name: "Spotify" });
    setNative(r);
  };
  const copy = () => {
    const text = JSON.stringify({ app: { android: IN_ANDROID_APP, phone_tools: clientTools(), ua: navigator.userAgent }, report, command, native }, null, 1);
    navigator.clipboard?.writeText(text).then(() => toast.success("Relatório copiado — cole na conversa"), () => toast.error("Não consegui copiar"));
  };

  const phone = clientTools();
  return (
    <div className="border border-line rounded-lg p-4 bg-surface/40 space-y-2" data-testid="tools-diagnostics">
      <div className="flex items-center gap-2">
        <Stethoscope className="w-4 h-4 text-brand-300" />
        <span className="font-display font-bold text-fg-strong">Diagnóstico das ferramentas</span>
        <button onClick={run} disabled={busy} data-testid="diag-run" className="ml-auto inline-flex items-center gap-1.5 text-xs px-3 h-8 rounded-md bg-brand-500 hover:bg-brand-400 text-white disabled:opacity-50">
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Rodar diagnóstico
        </button>
      </div>
      {report && (
        <div className="divide-y divide-line/70" data-testid="diag-report">
          <Row ok title="Versão deste aparelho" detail={report.build} />
          <Row ok={report.profile === "full"} title="Perfil Full no backend deste aparelho" detail={`perfil: ${report.profile} · protocolo: ${report.protocol}`} />
          <Row ok={IN_ANDROID_APP ? phone.length > 0 : null} title="App Android informou as ações do celular" detail={IN_ANDROID_APP ? (phone.join(", ") || "nenhuma — a ponte nativa não respondeu") : "(não está no app Android)"} />
          <Row ok={report.offered.length > 0} title="Ferramentas que a Lumna recebe" detail={report.offered.join(", ") || "nenhuma"} />
          <Row ok={!!command} title={'"abre o spotify" vira comando direto'} detail={command ? `${command.tool} ${JSON.stringify(command.args)}` : "não reconhecido"} />
          <Row ok title="Modelo do chat" detail={`${report.chat_route.provider} (${report.chat_route.host}) · ${report.chat_route.model}`} />
          <div className="py-2">
            <div className="text-xs text-fg-muted mb-1">Últimas respostas</div>
            {report.trace.length === 0 && <div className="text-[11px] text-fg-subtle">Nenhuma desde que o LUMNA abriu. Mande "abre o spotify" e rode de novo.</div>}
            {report.trace.slice(0, 5).map((t, i) => (
              <div key={i} className="text-[11px] font-mono text-fg-muted py-1 break-words">
                <span className="text-fg">"{t.text}"</span> · ofertas {t.offered.length} (celular {t.client_tools.length}) · direto: {t.direct ?? "não"}
                {t.rounds.map((r: any, j: number) => (
                  <div key={j} className="pl-2 text-fg-subtle">
                    rodada {j + 1}{r.forced ? " (direta)" : r.native ? " (nativa)" : " (texto)"}: chamadas [{r.calls.map((c: any) => c.name).join(", ")}] {r.results.join("; ")}
                    {r.raw && <div className="text-fg-faint">modelo escreveu: {JSON.stringify(r.raw.slice(0, 160))}</div>}
                  </div>
                ))}
                {t.error && <div className="pl-2 text-danger-400">erro: {t.error}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2 pt-1">
        {IN_ANDROID_APP && (
          <button onClick={testNative} data-testid="diag-native" className="text-xs px-3 h-8 rounded-md border border-line-strong text-fg hover:bg-surface-raised">
            Testar só o app: abrir Spotify
          </button>
        )}
        {report && (
          <button onClick={copy} data-testid="diag-copy" className="inline-flex items-center gap-1.5 text-xs px-3 h-8 rounded-md border border-line-strong text-fg hover:bg-surface-raised">
            <ClipboardCopy className="w-3.5 h-3.5" /> Copiar relatório
          </button>
        )}
      </div>
      {native && <Row ok={native.ok} title="Teste direto no app (sem backend nem modelo)" detail={native.summary} />}
    </div>
  );
};
