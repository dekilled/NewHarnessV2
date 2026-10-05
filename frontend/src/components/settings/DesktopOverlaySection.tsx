import { useEffect, useState } from "react";
import { PanelsTopLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DESKTOP, type DesktopPrefs, type OverlayPos } from "@/lib/nativeApp";

const SPOTS: { pos: OverlayPos; label: string; cls: string }[] = [
  { pos: "top-left", label: "Superior esquerdo", cls: "top-1.5 left-1.5" },
  { pos: "top-center", label: "Centro superior", cls: "top-1.5 left-1/2 -translate-x-1/2" },
  { pos: "top-right", label: "Superior direito", cls: "top-1.5 right-1.5" },
  { pos: "bottom-left", label: "Inferior esquerdo", cls: "bottom-1.5 left-1.5" },
  { pos: "bottom-center", label: "Centro inferior", cls: "bottom-1.5 left-1/2 -translate-x-1/2" },
  { pos: "bottom-right", label: "Inferior direito", cls: "bottom-1.5 right-1.5" },
];

/**
 * PC app only: the floating assistant (the phone's assistant panel over every window). Where it sits on
 * the screen and the key that opens it from anywhere (also: the tray menu and "Oi Emma").
 */
export const DesktopOverlaySection = () => {
  const [p, setP] = useState<(DesktopPrefs & { shortcutOk: boolean }) | null>(null);
  const [shortcut, setShortcut] = useState("");
  useEffect(() => {
    DESKTOP?.prefs().then((x) => (setP(x), setShortcut(x.overlayShortcut)));
  }, []);
  if (!DESKTOP || !p) return null;
  const save = async (patch: Partial<DesktopPrefs>) => {
    const x = await DESKTOP!.setPrefs(patch);
    setP(x);
    setShortcut(x.overlayShortcut);
  };
  const current = SPOTS.find((s) => s.pos === p.overlayPos);

  return (
    <div className="space-y-3 rounded-xl border border-slate-800 p-4" data-testid="desktop-overlay">
      <div>
        <h4 className="text-sm font-medium text-slate-200 flex items-center gap-2"><PanelsTopLeft className="w-4 h-4 text-indigo-300" /> Assistente flutuante</h4>
        <p className="text-xs text-slate-500 leading-snug">
          A Emma num cartão por cima de qualquer janela, como o assistente do celular. Abre pelo atalho, pelo ícone da bandeja ou com "Oi Emma".
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        {/* a little screen: click where the card should appear */}
        <div className="relative w-56 h-32 rounded-lg border border-slate-700 bg-slate-950/70" role="radiogroup" aria-label="Posição na tela" data-testid="desktop-overlay-screen">
          {SPOTS.map((s) => (
            <button key={s.pos} role="radio" aria-checked={p.overlayPos === s.pos} title={s.label} onClick={() => save({ overlayPos: s.pos })} data-testid={`overlay-pos-${s.pos}`}
              className={`absolute ${s.cls} w-14 h-9 rounded-md border transition-colors ${p.overlayPos === s.pos ? "border-indigo-400 bg-indigo-500/30" : "border-slate-700 bg-slate-900 hover:border-slate-500"}`} />
          ))}
        </div>
        <span className="text-sm text-slate-300" data-testid="desktop-overlay-current">{current?.label}</span>
      </div>
      <div className="space-y-1">
        <span className="text-xs text-slate-400">Atalho para abrir de qualquer lugar</span>
        <div className="flex gap-2">
          <Input value={shortcut} onChange={(e) => setShortcut(e.target.value)} className="font-mono text-xs" placeholder="Control+Alt+Space" data-testid="desktop-overlay-shortcut" />
          <Button variant="ghost" className="text-amber-300 shrink-0" disabled={shortcut.trim() === p.overlayShortcut} onClick={() => save({ overlayShortcut: shortcut })}>Salvar</Button>
          <Button variant="ghost" className="text-slate-300 shrink-0" onClick={() => DESKTOP!.overlay("show")} data-testid="desktop-overlay-try">Testar</Button>
        </div>
        {!p.shortcutOk && (
          <p className="text-xs text-amber-200" data-testid="desktop-overlay-shortcut-warn">
            O sistema não liberou esse atalho (outro programa pode estar usando, ou o Wayland bloqueia atalhos globais). Use a bandeja ou
            cadastre o atalho nas configurações do sistema apontando para a LUMNA.
          </p>
        )}
      </div>
    </div>
  );
};
