import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Keyboard } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = MAC ? "⌘" : "Ctrl";

type Row = { keys: string[][]; what: string };
// Every shortcut the app has, by where it works. keys: alternatives, each a combination.
const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: "Em qualquer tela",
    rows: [
      { keys: [[MOD, "K"]], what: "Buscar nas conversas, projetos, skills e ações" },
      { keys: [[MOD, "/"], ["?"]], what: "Esta tela de atalhos" },
      { keys: [["Esc"]], what: "Fechar janela aberta (busca, imagem, arquivo, esta tela)" },
      { keys: [[MOD, "Shift", "L"]], what: "Abrir o Live Speech (conversa por voz)" },
    ],
  },
  {
    title: "Microfone",
    rows: [
      { keys: [[MOD, "M"]], what: "Abrir o microfone (ditado no chat; no Live Speech, ouvir de novo ou interromper a Emma)" },
      { keys: [[MOD, "Shift", "M"]], what: "Fechar o microfone (o ditado vira texto; o Live Speech pausa)" },
    ],
  },
  {
    title: "Conversa",
    rows: [
      { keys: [["Enter"]], what: "Enviar a mensagem" },
      { keys: [["Shift", "Enter"]], what: "Nova linha (no celular é ao contrário: Enter quebra a linha)" },
      { keys: [[MOD, "Z"]], what: "Desfazer no campo de mensagem" },
      { keys: [[MOD, "Shift", "Z"], [MOD, "Y"]], what: "Refazer no campo de mensagem" },
    ],
  },
  {
    title: "Workspace e editor",
    rows: [
      { keys: [[MOD, "S"]], what: "Salvar o arquivo" },
      { keys: [[MOD, "A"]], what: "Selecionar tudo" },
      { keys: [[MOD, "Z"]], what: "Desfazer" },
      { keys: [[MOD, "Y"], [MOD, "Shift", "Z"]], what: "Refazer" },
      { keys: [[MOD, "B"]], what: "Mostrar/esconder o explorador de arquivos" },
      { keys: [["Clique do meio"]], what: "Fechar a aba do arquivo" },
      { keys: [[MOD, "F"]], what: "Buscar no arquivo" },
      { keys: [[MOD, "H"]], what: "Buscar e substituir" },
      { keys: [[MOD, "D"]], what: "Selecionar a próxima ocorrência" },
      { keys: [["Alt", "↑"], ["Alt", "↓"]], what: "Mover a linha" },
      { keys: [["F1"]], what: "Todos os comandos do editor" },
    ],
  },
  {
    title: "Terminal",
    rows: [
      { keys: [["Enter"]], what: "Rodar o comando" },
      { keys: [["↑"], ["↓"]], what: "Comandos anteriores" },
    ],
  },
  {
    title: "Celular (barra sob o campo de mensagem)",
    rows: [
      { keys: [["←"], ["→"]], what: "Trocar o modo (Chat, Plan, Build, Workspace)" },
      { keys: [["Enter"], ["Espaço"]], what: "Mostrar/esconder a barra de abas" },
    ],
  },
];

export const openShortcuts = () => window.dispatchEvent(new Event("lumna:shortcuts"));

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !!el.closest(".monaco-editor, .cm-editor"));
};

/** The keyboard shortcuts, all in one place: Ctrl+/ (or "?" outside a text field), the palette, the status bar. */
export const ShortcutsDialog = () => {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setOpen(false);
        navigate("/conversa");
        return;
      }
      // Ctrl+/ everywhere but inside code editors (where it comments the line); "?" outside text fields.
      const modSlash = (e.ctrlKey || e.metaKey) && !e.altKey && e.key === "/" && !(e.target as HTMLElement | null)?.closest?.(".monaco-editor, .cm-editor");
      const question = e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target);
      if (modSlash || question) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("lumna:shortcuts", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("lumna:shortcuts", onOpen);
    };
  }, [navigate]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto bg-slate-950 border-slate-800" data-testid="shortcuts-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-100"><Keyboard className="w-4 h-4 text-indigo-300" /> Atalhos do teclado</DialogTitle>
          <DialogDescription className="text-slate-500">Abra esta tela com {MOD}+/ ou ? de qualquer lugar.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 sm:grid-cols-2">
          {GROUPS.map((g) => (
            <section key={g.title} className="space-y-2">
              <h3 className="text-[11px] uppercase tracking-wider text-slate-500">{g.title}</h3>
              <ul className="space-y-1.5">
                {g.rows.map((r) => (
                  <li key={r.what} className="flex items-start justify-between gap-3 text-sm">
                    <span className="text-slate-300 leading-snug">{r.what}</span>
                    <span className="flex flex-wrap justify-end gap-1 shrink-0">
                      {r.keys.map((combo, i) => (
                        <span key={i} className="flex items-center gap-0.5">
                          {i > 0 && <span className="text-slate-600 text-xs mx-0.5">ou</span>}
                          {combo.map((k) => (
                            <kbd key={k} className="min-w-[1.6rem] text-center rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-200 shadow-[0_1px_0_#334155]">{k}</kbd>
                          ))}
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
};
