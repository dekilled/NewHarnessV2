import { Component, lazy, MutableRefObject, ReactNode, Suspense, useEffect, useLayoutEffect, useRef } from "react";

// Touch screens: Enter adds a line and Shift+Enter sends (the send button is the usual way there);
// with a mouse/keyboard, Enter sends and Shift+Enter adds a line.
export const TOUCH = window.matchMedia("(pointer: coarse)").matches;

export type ComposerInputHandle = { focus: () => void };
export type ComposerInputProps = {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onPaste: (e: ClipboardEvent) => void;
  placeholder: string;
  inputRef: MutableRefObject<ComposerInputHandle | null>;
};

/** The plain text box: shown while the live editor loads, and if it ever fails. */
export const PlainInput = ({ value, onChange, onSubmit, onPaste, placeholder, inputRef }: ComposerInputProps) => {
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    inputRef.current = { focus: () => ta.current?.focus() };
  }, [inputRef]);
  // Grows with the text (line breaks, wrapping) up to 40% of the screen, then scrolls.
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    const max = Math.round(window.innerHeight * 0.4);
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [value]);
  return (
    <textarea
      ref={ta}
      onPaste={(e) => onPaste(e.nativeEvent)}
      data-testid="chat-input"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.shiftKey === TOUCH && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onSubmit();
        }
      }}
      enterKeyHint={TOUCH ? "enter" : "send"}
      rows={2}
      placeholder={placeholder}
      className="w-full resize-none bg-transparent px-3.5 pt-3 text-base md:text-[13.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
    />
  );
};

const LiveMarkdownInput = lazy(() => import("./LiveMarkdownInput"));

class Fallback extends Component<{ plain: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.warn("Editor ao vivo indisponível; usando a caixa simples.", e);
  }
  render() {
    return this.state.failed ? this.props.plain : this.props.children;
  }
}

/** Composer text box with live markdown formatting (Obsidian style). */
export const ComposerInput = (props: ComposerInputProps) => {
  const plain = <PlainInput {...props} />;
  return (
    <Fallback plain={plain}>
      <Suspense fallback={plain}>
        <LiveMarkdownInput {...props} />
      </Suspense>
    </Fallback>
  );
};
