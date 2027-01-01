import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Ic } from "@/components/mobile/Ic";
import "@/components/mobile/lm.css";
import "@/components/settings/phone.css";

/** A page of its own on the phone, drawn like the settings (SettingsPage): top with back, title and one action. */
export const PhonePage = ({ title, testid, backId, action, below, children }: {
  title: string; testid: string; backId: string; action?: ReactNode; below?: ReactNode; children: ReactNode;
}) => {
  const navigate = useNavigate();
  return (
    <div className="lm lm-page h-[100dvh] flex flex-col overflow-hidden" data-testid={testid}>
      <header className="lm-head !items-center !justify-start !gap-3">
        <button className="lm-ib" onClick={() => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate("/"))} aria-label="Voltar" data-testid={backId}><Ic n="volta" /></button>
        <h1 className="lm-tt min-w-0 flex-1 truncate">{title}</h1>
        {action}
      </header>
      {below}
      <main className="lm-body lm-cfg">{children}</main>
    </div>
  );
};
