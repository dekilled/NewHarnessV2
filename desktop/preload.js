// The page's bridge to the PC app (only what it needs): updates, the floating assistant, the app's preferences.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("lumnaDesktop", {
  installUpdate: (file) => ipcRenderer.invoke("lumna:install-update", file),
  info: () => ipcRenderer.invoke("lumna:info"),
  overlay: (action, height) => ipcRenderer.send("lumna:overlay", action, height),
  prefs: () => ipcRenderer.invoke("lumna:prefs"),
  setPrefs: (p) => ipcRenderer.invoke("lumna:set-prefs", p),
  onMessage: (f) => ipcRenderer.on("lumna:native", (_e, m) => f(m)),
});
