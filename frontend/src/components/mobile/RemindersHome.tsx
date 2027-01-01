// Lembretes: each with its switch. Off doesn't ring; on again while its time hasn't passed.
import { useEffect, useState } from "react";
import { toast } from "@/components/ui/sonner";
import { api, errMsg } from "@/lib/api";
import { fetchReminders, onRemindersChanged, remindersChanged, type Reminder } from "@/lib/reminders";
import { seedChat } from "@/lib/seed";

const when = (iso: string) => {
  const d = new Date(iso), now = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(d) - start(now)) / 86400000);
  const week = d.toLocaleDateString("pt-BR", { weekday: "long" }).replace("-feira", "");
  const day = days <= 0 ? "Hoje" : days === 1 ? "Amanhã" : days < 7 ? week.charAt(0).toUpperCase() + week.slice(1) : d.toLocaleDateString("pt-BR", { day: "numeric", month: "long" });
  return `${day}, ${d.toLocaleTimeString("pt-BR", { hour: "numeric", minute: "2-digit" })}`;
};

export const RemindersHome = () => {
  const [items, setItems] = useState<Reminder[] | null>(null);
  useEffect(() => {
    const load = () => fetchReminders().then((r) => setItems(r.filter((x) => x.status === "pending" || (x.status === "cancelled" && Date.parse(x.at) > Date.now())).sort((a, b) => a.at.localeCompare(b.at)))).catch(() => setItems([]));
    load();
    return onRemindersChanged(load);
  }, []);
  const flip = async (r: Reminder) => {
    const on = r.status !== "pending";
    setItems((l) => l && l.map((x) => (x.id === r.id ? { ...x, status: on ? "pending" : "cancelled" } : x)));
    try {
      await api.put(`/reminders/${r.id}`, { on });
    } catch (e) {
      toast.error(errMsg(e));
    }
    remindersChanged();
  };
  return (
    <section className="lm-body" data-testid="reminders-home">
      {items?.map((r) => {
        const on = r.status === "pending";
        return (
          <div key={r.id} className="lm-rw" data-testid={`reminder-${r.id}`}>
            <button className="m text-left min-h-[44px]" onClick={() => seedChat(`Sobre o lembrete “${r.text}” (${when(r.at)}): `)} aria-label={`Falar com a Emma sobre: ${r.text}`}><b>{r.text}</b><small>{when(r.at)}</small></button>
            <button className="h-11 grid place-items-center" role="switch" aria-checked={on} aria-label={r.text} onClick={() => flip(r)}><span className={`lm-sw ${on ? "on" : ""}`} /></button>
          </div>
        );
      })}
      <p className="lm-hint" style={{ marginTop: 16 }}>É só pedir na conversa: “me lembra de ligar pra minha mãe às sete”.</p>
    </section>
  );
};
