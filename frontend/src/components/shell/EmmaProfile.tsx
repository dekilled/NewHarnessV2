// The computer's way behind her photo: how she is, her voice, and the private profile.
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PersonaSection } from "@/components/settings/PersonaSection";
import { VoiceSection } from "@/components/settings/VoiceSection";
import { useEmmaAsked, type EmmaPlace } from "@/lib/emmaAsk";
import { PrivateSwitch } from "./ProfileButton";

const TABS: [EmmaPlace, string][] = [["self", "Personalidade"], ["voice", "Voz"]];
export const EmmaProfile = () => {
  const [tab, setTab] = useState<EmmaPlace | null>(null);
  useEmmaAsked(setTab);
  return (
    <Dialog open={!!tab} onOpenChange={(o) => !o && setTab(null)}>
      <DialogContent className="bg-tone-panel border-line max-w-2xl max-h-[86vh] overflow-y-auto" data-testid="emma-profile">
        <DialogHeader>
          <DialogTitle className="font-display">Emma</DialogTitle>
          <DialogDescription className="text-fg-muted text-sm">Quem ela é e como ela fala. Vale em todas as conversas.</DialogDescription>
        </DialogHeader>
        <div className="flex gap-1" role="tablist">
          {TABS.map(([k, name]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`emma-profile-${k}`} className={`px-4 h-10 rounded-full text-sm transition-colors ${tab === k ? "bg-surface-raised text-fg-strong font-medium" : "text-fg-muted hover:text-fg"}`}>{name}</button>)}
        </div>
        {tab === "voice" ? <VoiceSection /> : <><PersonaSection /><PrivateSwitch className="mt-2 pt-4 border-t border-line" /></>}
      </DialogContent>
    </Dialog>
  );
};
