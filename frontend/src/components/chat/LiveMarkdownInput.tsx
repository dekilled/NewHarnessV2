import { useEffect, useRef } from "react";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap, placeholder as cmPlaceholder } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, insertNewline } from "@codemirror/commands";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { deleteMarkupBackward, insertNewlineContinueMarkup, markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { tags as t } from "@lezer/highlight";
import { TOUCH, type ComposerInputProps } from "./ComposerInput";

// Obsidian-like: the text is formatted as you type, the markdown symbols stay visible but faded.
const style = HighlightStyle.define([
  { tag: t.heading1, fontSize: "1.3em", fontWeight: "700", color: "#f8fafc" },
  { tag: t.heading2, fontSize: "1.17em", fontWeight: "700", color: "#f8fafc" },
  { tag: [t.heading3, t.heading4, t.heading5, t.heading6], fontSize: "1.06em", fontWeight: "700", color: "#f8fafc" },
  { tag: t.strong, fontWeight: "700", color: "#f8fafc" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through", color: "rgb(var(--slate-400))" },
  { tag: t.monospace, fontFamily: "'JetBrains Mono', monospace", fontSize: "0.9em", color: "#c4b5fd", backgroundColor: "rgb(var(--slate-800) / 0.7)", borderRadius: "4px" },
  { tag: t.link, color: "#93c5fd", textDecoration: "underline" },
  { tag: t.url, color: "#7dd3fc" },
  { tag: t.quote, color: "rgb(var(--slate-400))", fontStyle: "italic" },
  { tag: [t.processingInstruction, t.contentSeparator], color: "rgb(var(--slate-500))", fontWeight: "400", fontStyle: "normal" },
]);

const theme = EditorView.theme({
  "&": { maxHeight: "40dvh", backgroundColor: "transparent", color: "#f1f5f9" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "1.55", overflowX: "hidden" },
  ".cm-content": { padding: "12px 14px 6px", minHeight: "3.7em", caretColor: "#e2e8f0" },
  ".cm-line": { padding: "0" },
  ".cm-placeholder": { color: "rgb(var(--slate-500))" },
});

const newline = (v: EditorView) => insertNewlineContinueMarkup(v) || insertNewline(v);

export default function LiveMarkdownInput({ value, onChange, onSubmit, onPaste, placeholder, inputRef }: ComposerInputProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const placeholderSlot = useRef(new Compartment());
  // Handlers change every render; the editor is built once and reads the latest ones from here.
  const latest = useRef({ onChange, onSubmit, onPaste });
  latest.current = { onChange, onSubmit, onPaste };

  useEffect(() => {
    const submit = () => {
      latest.current.onSubmit();
      return true;
    };
    // On Android, CodeMirror replays Enter from the input events without the Shift modifier,
    // so remember it from the real key event (hardware keyboards on phones).
    let shiftEnterAt = 0;
    const touchEnter = (v: EditorView) => (Date.now() - shiftEnterAt < 500 ? ((shiftEnterAt = 0), submit()) : newline(v));
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        selection: { anchor: value.length },
        extensions: [
          history(),
          // Same rule as the plain box: touch screens add a line on Enter, keyboards send.
          Prec.highest(keymap.of([
            { key: "Enter", run: TOUCH ? touchEnter : submit, shift: TOUCH ? submit : newline },
            { key: "Backspace", run: deleteMarkupBackward },
          ])),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          markdown({ base: markdownLanguage, addKeymap: false, completeHTMLTags: false }),
          syntaxHighlighting(style),
          EditorView.lineWrapping,
          placeholderSlot.current.of(cmPlaceholder(placeholder)),
          EditorView.contentAttributes.of({
            "data-testid": "chat-input",
            "aria-label": "Mensagem",
            enterkeyhint: TOUCH ? "enter" : "send",
            autocapitalize: "sentences",
            autocorrect: "on",
            spellcheck: "true",
          }),
          EditorView.domEventHandlers({
            paste: (e) => {
              latest.current.onPaste(e);
              return e.defaultPrevented;
            },
          }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) latest.current.onChange(u.state.doc.toString());
          }),
          theme,
        ],
      }),
    });
    // Capture phase: CodeMirror takes Enter on Android before its own event handlers would see it.
    const onKeyDown = (e: KeyboardEvent) => {
      // Only the real key; CodeMirror's own replay (untrusted, without Shift) passes here too.
      if (e.key === "Enter" && e.isTrusted) shiftEnterAt = e.shiftKey ? Date.now() : 0;
    };
    v.contentDOM.addEventListener("keydown", onKeyDown, true);
    view.current = v;
    inputRef.current = { focus: () => v.focus() };
    return () => {
      v.contentDOM.removeEventListener("keydown", onKeyDown, true);
      v.destroy();
      view.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Text set from outside (cleared after sending, dictation, "paste into the text").
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const current = v.state.doc.toString();
    if (current !== value) v.dispatch({ changes: { from: 0, to: current.length, insert: value }, selection: { anchor: value.length } });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: placeholderSlot.current.reconfigure(cmPlaceholder(placeholder)) });
  }, [placeholder]);

  return <div ref={host} className="text-base md:text-[13.5px]" data-testid="chat-input-live" />;
}
