import { useEffect, useRef, useState } from "react";
import * as Alert from "@radix-ui/react-alert-dialog";
import { useBackCloses } from "@/lib/backCloses";
import "@/components/mobile/lm.css";
import "./ask.css";

// "Apagar mesmo?" in the app's own drawing: `if (await askFirst({...})) apaga()`. One at a time; the host is in App.tsx.
type Ask = { title: string; text?: string; action?: string; safe?: boolean };  // safe: nothing is lost
let show: ((a: Ask, answer: (yes: boolean) => void) => void) | null = null;
export const askFirst = (a: Ask) => new Promise<boolean>((done) => (show ? show(a, done) : done(window.confirm([a.title, a.text].filter(Boolean).join("\n")))));

export const AskFirst = () => {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [open, setOpen] = useState(false);
  const answer = useRef<((yes: boolean) => void) | null>(null);
  const say = (yes: boolean) => {
    answer.current?.(yes);
    answer.current = null;
    setOpen(false);
  };
  useEffect(() => {
    show = (a, done) => {
      answer.current?.(false);
      answer.current = done;
      setAsk(a);
      setOpen(true);
    };
    return () => { show = null; };
  }, []);
  useBackCloses(open, () => say(false));
  return (
    <Alert.Root open={open} onOpenChange={(o) => !o && say(false)}>
      <Alert.Portal>
        <Alert.Overlay className="ask-bg" />
        <Alert.Content className="lm ask" data-testid="ask-first" {...(ask?.text ? {} : { "aria-describedby": undefined })}>
          <Alert.Title className="ask-t">{ask?.title}</Alert.Title>
          {ask?.text && <Alert.Description className="ask-d">{ask.text}</Alert.Description>}
          <div className="lm-two">
            <Alert.Cancel asChild><button className="lm-bt g" data-testid="ask-no">Cancelar</button></Alert.Cancel>
            <button className={`lm-bt ${ask?.safe ? "p" : "r"}`} onClick={() => say(true)} data-testid="ask-yes">{ask?.action ?? "Apagar"}</button>
          </div>
        </Alert.Content>
      </Alert.Portal>
    </Alert.Root>
  );
};
