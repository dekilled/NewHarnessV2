// "Guardei isto": what she kept about him in this answer, with the button to take it back (backend/memories.py).
import { useState } from "react";
import { Brain, Loader2, X } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { toast } from "@/components/ui/sonner";
import { api, errMsg } from "@/lib/api";
import type { ToolUse } from "@/lib/types";
import "@/components/mobile/lm.css";
import "./agents.css";

export const KeptLine = ({ m }: { m: NonNullable<ToolUse["memory"]> }) => {
  const { bumpMemory } = useApp();
  const [gone, setGone] = useState(!!m.gone);
  const [busy, setBusy] = useState(false);
  const drop = async () => {
    setBusy(true);
    try {
      await api.delete(`/memories/${m.id}`);
      setGone(true);
      bumpMemory();
    } catch (e: any) {
      if (e?.response?.status === 404) setGone(true);  // deleted already, in the list
      else toast.error(errMsg(e));
    }
    setBusy(false);
  };
  return (
    <div className="kept" data-gone={gone} data-testid={`kept-${m.id}`}>
      <Brain />
      <span><small>{gone ? "Apagado da memória" : m.project ? `Guardei isto, só em ${m.project}` : "Guardei isto"}</small>{m.text}</span>
      {!gone && <button type="button" onClick={drop} disabled={busy} aria-label={`Apagar da memória: ${m.text}`} title="Apagar" data-testid={`kept-delete-${m.id}`}>{busy ? <Loader2 className="animate-spin" /> : <X />}</button>}
    </div>
  );
};
