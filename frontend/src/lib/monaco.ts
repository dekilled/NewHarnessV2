import { loader } from "@monaco-editor/react";

// Monaco is served by the app itself (copied by scripts/copy-monaco.js), not fetched from a CDN,
// so the editors also work offline.
loader.config({ paths: { vs: `${window.location.origin}${process.env.PUBLIC_URL || ""}/monaco/vs` } });
