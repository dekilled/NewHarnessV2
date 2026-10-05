// The page's bridge to the PC app (only what it needs): installing a downloaded update.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("lumnaDesktop", {
  installUpdate: (file) => ipcRenderer.invoke("lumna:install-update", file),
  info: () => ipcRenderer.invoke("lumna:info"),
});
