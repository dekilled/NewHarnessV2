// Copies Monaco's prebuilt files into public/monaco/vs so the editor loads from the app itself
// (offline, e.g. in the Android app) instead of a CDN. Runs before `start` and `build`.
const fs = require("fs");
const path = require("path");

const src = path.dirname(require.resolve("monaco-editor/package.json")) + "/min/vs";
const dest = path.join(__dirname, "..", "public", "monaco", "vs");
// UI translations other than the default (English) and Portuguese are left out.
const skip = (name) => /^nls\.messages\.(?!pt-br\.)[a-z-]+\.js\.js$/.test(name);

fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(src, dest, { recursive: true, filter: (p) => !skip(path.basename(p)) });
console.log(`monaco: ${src} -> ${path.relative(process.cwd(), dest)}`);
