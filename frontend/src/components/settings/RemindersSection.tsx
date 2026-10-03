import { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { api, errMsg } from "@/lib/api";
import { IN_ANDROID_APP } from "@/lib/nativeApp";
import { fetchReminders, onRemindersChanged, remindersChanged, type Reminder } from "@/lib/reminders";

/** The Lumna's reminders: pending ones (cancel), and the last month's. */
export const RemindersSection = () => {
  const [items, setItems] = useState<Reminder[] | null>(null);
  const [perm, setPerm] = useState(() => ("Notification" in window ? Notification.permission : "unsupported"));
  const load = useCallback(() => fetchReminders().then(setItems).catch((e) => toast.error(errMsg(e))), []);
  useEffect(() => {
    load();
    return onRemindersChanged(load);
  }, [load]);

  const cancel = async (r: Reminder) => {
    try {
      await api.delete(`/reminders/${r.id}`);
      remindersChanged("cancel_reminder");
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const pending = items?.filter((r) => r.status === "pending") ?? [];
  const past = items?.filter((r) => r.status !== "pending") ?? [];
  return (
    <div className="space-y-5 max-w-xl" data-testid="reminders-section">
      <p className="text-sm text-slate-400 leading-relaxed">
        Peça à Lumna (Modo Full): <i>"me lembra de ligar pro dentista amanhã às 10"</i>.{" "}
        {IN_ANDROID_APP ? "O celular mostra a notificação na hora, mesmo com o app fechado." : "Neste computador o aviso aparece enquanto o LUMNA estiver aberto (ou instalado como app)."}
      </p>
      {!IN_ANDROID_APP && perm === "default" && (
        <Button variant="ghost" className="text-amber-300" onClick={() => Notification.requestPermission().then(setPerm)} data-testid="reminders-notify-btn">
          <Bell className="w-4 h-4 mr-1" /> Ativar notificações deste navegador
        </Button>
      )}
      {!IN_ANDROID_APP && perm === "denied" && <p className="text-xs text-amber-300">As notificações estão bloqueadas neste navegador; os lembretes aparecem só dentro do LUMNA.</p>}
      {items === null ? (
        <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
      ) : (
        <>
          <div className="space-y-2">
            <h3 className="text-xs uppercase tracking-wider text-slate-500">Pendentes</h3>
            {!pending.length && <p className="text-sm text-slate-500">Nenhum lembrete pendente.</p>}
            {pending.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-lg border border-slate-800 px-3 py-2" data-testid="reminder-item">
                <Bell className="w-4 h-4 text-indigo-300 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-slate-200 truncate">{r.text}</div>
                  <div className="text-xs text-slate-500">{r.label}</div>
                </div>
                <button onClick={() => cancel(r)} aria-label="Cancelar lembrete" title="Cancelar" className="w-8 h-8 grid place-items-center rounded text-slate-500 hover:text-rose-300" data-testid="reminder-cancel">
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
          {!!past.length && (
            <div className="space-y-1.5">
              <h3 className="text-xs uppercase tracking-wider text-slate-500">Últimos 30 dias</h3>
              {past.map((r) => (
                <div key={r.id} className="flex items-center gap-3 px-3 py-1 text-xs text-slate-500">
                  {r.status === "cancelled" ? <BellOff className="w-3.5 h-3.5 shrink-0" /> : <Bell className="w-3.5 h-3.5 shrink-0" />}
                  <span className={`flex-1 truncate ${r.status === "cancelled" ? "line-through" : ""}`}>{r.text}</span>
                  <span>{r.label}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
