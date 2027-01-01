// A sheet from the bottom of the screen: closes with a tap outside, a drag down or the back button.
import { ReactNode } from "react";
import { Drawer } from "vaul";
import { useBackCloses } from "@/lib/backCloses";

export const Folha = ({ open, onClose, title, hint, children, testId, tools }: { open: boolean; onClose: () => void; title: string; hint?: string; children?: ReactNode; testId?: string; tools?: ReactNode }) => {
  useBackCloses(open, onClose);
  return (
    <Drawer.Root open={open} onOpenChange={(o) => !o && onClose()} shouldScaleBackground={false}>
      <Drawer.Portal>
        <Drawer.Overlay className="lm-sh-bg" />
        <Drawer.Content className="lm lm-sh" data-testid={testId} aria-describedby={undefined}>
          <div className="flex items-center"><Drawer.Title asChild><h2 className="flex-1 min-w-0">{title}</h2></Drawer.Title>{tools}</div>
          {hint && <p className="lm-hint">{hint}</p>}
          {children}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
};
