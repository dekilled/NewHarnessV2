import { loader } from "@monaco-editor/react";

// Monaco is served by the app itself (copied by scripts/copy-monaco.js), not fetched from a CDN,
// so the editors also work offline.
loader.config({ paths: { vs: `${window.location.origin}${process.env.PUBLIC_URL || ""}/monaco/vs` } });

// Switching tabs disposes Monaco models while async work is in flight; Monaco rejects that work
// with a "Canceled" error that nobody awaits. It is expected and harmless, so keep it out of the console.
window.addEventListener("unhandledrejection", (e) => {
  const r = e.reason;
  if (r && (r.name === "Canceled" || r.message === "Canceled")) e.preventDefault();
});
