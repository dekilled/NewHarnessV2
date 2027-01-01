// Emma's eye: when she opens the app to check it, the page loads here for real, behind the screen, and tells
// the backend what it shows and what broke (the script of backend/preview_tap.py). He sees nothing of it.
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { appFrame, onOpenForHer } from "@/lib/appView";

const PHONE = /(?:^|\/)src\/[^/]+\/assets(?:\/|$)/; // the screens of an Android app: seen at a phone's size, on the PC too
const KEEP = 30_000; // what breaks a little later still counts

export const AppEye = () => {
  const [view, setView] = useState<{ n: number; src: string; sandbox: string; phone: boolean } | null>(null);
  const n = useRef(0);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const off = onOpenForHer(async ({ app, path }) => {
      const mine = ++n.current;
      const { data } = await api.get(`/projects/${app.project_id}/preview-token`).catch(() => ({ data: { token: "" } }));
      if (mine !== n.current) return;
      const frame = appFrame(app, data.token, path);
      setView({ n: mine, src: frame.src, sandbox: frame.sandbox.replace(" allow-modals", ""), phone: PHONE.test(app.folder || "") }); // no alert box out of nowhere
      clearTimeout(t);
      t = setTimeout(() => setView(null), KEEP);
    });
    return () => {
      off();
      clearTimeout(t);
    };
  }, []);
  if (!view) return null;
  // In the window and with the size of a real screen (a frame out of it is not drawn), but unseen and out of reach.
  return (
    <div aria-hidden className="fixed inset-0 -z-50 overflow-hidden pointer-events-none opacity-0" ref={(el) => el?.setAttribute("inert", "")} data-testid="app-eye">
      <iframe key={view.n} title="app" src={view.src} sandbox={view.sandbox} allow="autoplay 'none'" tabIndex={-1} className="w-full h-full border-0" style={view.phone ? { maxWidth: 412, maxHeight: 892 } : undefined} />
    </div>
  );
};
