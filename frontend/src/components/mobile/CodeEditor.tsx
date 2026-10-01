import { useEffect, useRef } from "react";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, HighlightStyle, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { tags as t } from "@lezer/highlight";

// Same palette as the desktop editor's dark theme, so files look alike on both.
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: "#c792ea" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#c3e88d" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "#f78c6c" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "#64748b", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#82aaff" },
  { tag: [t.typeName, t.className, t.namespace], color: "#ffcb6b" },
  { tag: [t.propertyName, t.attributeName], color: "#89ddff" },
  { tag: [t.tagName, t.angleBracket], color: "#f07178" },
  { tag: [t.definition(t.variableName), t.variableName], color: "#e2e8f0" },
  { tag: [t.operator, t.punctuation, t.separator], color: "#94a3b8" },
  { tag: t.heading, color: "#82aaff", fontWeight: "bold" },
  { tag: [t.emphasis], fontStyle: "italic" },
  { tag: [t.strong], fontWeight: "bold" },
  { tag: [t.link, t.url], color: "#89ddff", textDecoration: "underline" },
  { tag: t.invalid, color: "#ff5370" },
]);

const theme = EditorView.theme(
  {
    "&": { height: "100%", fontSize: "12.5px", backgroundColor: "rgb(var(--tone-deep))", color: "#e2e8f0" },
    ".cm-scroller": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", lineHeight: "1.6" },
    ".cm-content": { caretColor: "#e2e8f0", padding: "8px 0" },
    ".cm-cursor": { borderLeftColor: "#e2e8f0", borderLeftWidth: "2px" },
    ".cm-gutters": { backgroundColor: "transparent", color: "rgb(var(--slate-600))", border: "none" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "#94a3b8" },
    ".cm-activeLine": { backgroundColor: "rgba(148,163,184,0.06)" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "rgba(99,102,241,0.35) !important" },
    ".cm-selectionMatch": { backgroundColor: "rgba(99,102,241,0.18)" },
    ".cm-matchingBracket": { backgroundColor: "rgba(148,163,184,0.2)", outline: "none" },
    ".cm-panels": { backgroundColor: "rgb(var(--tone-panel))", color: "#e2e8f0", borderColor: "rgb(var(--slate-800))" },
    ".cm-textfield": { backgroundColor: "rgb(var(--slate-950))", border: "1px solid rgb(var(--slate-700))", color: "#e2e8f0", fontSize: "14px" },
    ".cm-button": { backgroundImage: "none", backgroundColor: "rgb(var(--slate-800))", border: "1px solid rgb(var(--slate-700))", color: "#e2e8f0" },
    ".cm-foldGutter span": { color: "#475569" },
  },
  { dark: true },
);

const LANGS: Record<string, () => any> = {
  js: () => javascript(), mjs: () => javascript(), cjs: () => javascript(), jsx: () => javascript({ jsx: true }),
  ts: () => javascript({ typescript: true }), tsx: () => javascript({ jsx: true, typescript: true }),
  py: () => python(), html: () => html(), htm: () => html(), vue: () => html(), svelte: () => html(),
  css: () => css(), scss: () => css(), json: () => json(), md: () => markdown(), markdown: () => markdown(),
};
const languageFor = (path: string) => LANGS[(path.split(".").pop() || "").toLowerCase()]?.() ?? [];

/** Touch-friendly code editor with syntax colors (mobile Workspace). Read-only when only viewing. */
const CodeEditor = ({ path, value, onChange, readOnly, wrap }: { path: string; value: string; onChange?: (v: string) => void; readOnly: boolean; wrap: boolean }) => {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const changeCb = useRef(onChange);
  changeCb.current = onChange;
  const ro = useRef(new Compartment());
  const wr = useRef(new Compartment());

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(), foldGutter(), highlightActiveLineGutter(), highlightSpecialChars(), history(), drawSelection(),
          indentOnInput(), bracketMatching(), highlightActiveLine(), highlightSelectionMatches(), search({ top: true }),
          syntaxHighlighting(highlight), theme, languageFor(path),
          keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
          ro.current.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
          wr.current.of(wrap ? EditorView.lineWrapping : []),
          EditorView.contentAttributes.of({ autocapitalize: "off", autocorrect: "off", spellcheck: "false" }),
          EditorView.updateListener.of((u) => u.docChanged && changeCb.current?.(u.state.doc.toString())),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  useEffect(() => {
    view.current?.dispatch({ effects: ro.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]) });
  }, [readOnly]);
  useEffect(() => {
    view.current?.dispatch({ effects: wr.current.reconfigure(wrap ? EditorView.lineWrapping : []) });
  }, [wrap]);
  // Content replaced from outside (file reloaded, edit discarded).
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  return <div ref={host} className="flex-1 min-h-0 overflow-hidden" data-testid={readOnly ? "mobile-file-content" : "mobile-file-editor"} />;
};

export default CodeEditor;
