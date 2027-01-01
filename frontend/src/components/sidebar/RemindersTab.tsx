// Sidebar → Lembretes: what is coming, by day. Tap one to open it; "Levar pro chat" puts it in the
// message box, for a conversation about it (lib/seed.ts).
import { useEffect, useState } from "react";
import { ArrowRight, Bell } from "lucide-react";
import { fetchReminders, onRemindersChanged, type Reminder } from "@/lib/reminders";
import { seedChat } from "@/lib/seed";

const dayOf = (iso: string) => {
  const d = new Date(iso), now = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(d) - start(now)) / 86400000);
  return diff <= 0 ? "Hoje" : diff === 1 ? "Amanhã" : "Depois";
};
const hour = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

export const RemindersTab = () => {
  const [items, setItems] = useState<Reminder[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    const load = () => fetchReminders().then((r) => setItems(r.filter((x) => x.status === "pending").sort((a, b) => a.at.localeCompare(b.at)))).catch(() => setItems([]));
    load();
    return onRemindersChanged(load);
  }, []);
  const groups: [string, Reminder[]][] = [];
  for (const r of items || []) {
    const g = dayOf(r.at);
    const last = groups[groups.length - 1];
    if (last && last[0] === g) last[1].push(r);
    else groups.push([g, [r]]);
  }
  return (
    <div className="p-3 space-y-2" data-testid="sidebar-reminders-tab">
      {items && !items.length && <p className="px-2 py-3 text-xs text-fg-subtle">Nada marcado. Peça pra Emma: “me lembra de… amanhã às 9”.</p>}
      {groups.map(([g, list]) => (
        <div key={g} className="space-y-1.5">
          <div className="px-2 pt-1 text-[10.5px] uppercase tracking-[0.14em] text-fg-subtle">{g}</div>
          {list.map((r) => {
            const on = open === r.id;
            return (
              <div key={r.id} className={`rounded-xl border px-3 py-2.5 transition-colors ${on ? "border-warn-500/45 bg-warn-500/[0.07]" : "border-line hover:border-line-strong"}`} data-testid={`reminder-${r.id}`}>
                <button onClick={() => setOpen(on ? null : r.id)} className="w-full text-left">
                  <span className={`block text-[11px] ${on ? "text-warn-300" : "text-fg-subtle"}`}>{hour(r.at)}</span>
                  <span className="block text-[13.5px] font-semibold text-fg">{r.text}</span>
                </button>
                {on && (
                  <button onClick={() => seedChat(`Sobre o lembrete “${r.text}” (${hour(r.at)}): `)} data-testid={`reminder-to-chat-${r.id}`}
                    className="mt-2 inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-warn-500/45 text-warn-200 text-[12px] hover:bg-warn-500/10">
                    Levar pro chat <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ))}
      {items === null && <p className="px-2 py-3 text-xs text-fg-subtle inline-flex items-center gap-1.5"><Bell className="w-3.5 h-3.5" /> carregando…</p>}
    </div>
  );
};
