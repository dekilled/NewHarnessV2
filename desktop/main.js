// LUMNA for the PC: its own window, the backend (Python, bundled) started hidden, a tray icon that
// keeps it running ("Oi Emma" keeps listening), and updates from GitHub like the phone.
//
// Layout of the packaged app (resources/): python/ (standalone CPython with the backend's packages),
// backend/, frontend/ (the React build), meta/ (BUILD "<run>-<sha>" and SOURCE "owner/repo@branch").
// The user's data never lives there: database, workspace, keys and models go to the user data folder
// (~/.config/LUMNA on Linux, %APPDATA%\LUMNA on Windows), so an update replaces the app only.
const { app, BrowserWindow, Tray, Menu, dialog, ipcMain, shell, nativeImage, screen, globalShortcut } = require("electron");
const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");

const IS_WIN = process.platform === "win32";
const RES = app.isPackaged ? process.resourcesPath : path.join(__dirname, "res");
const DATA = app.getPath("userData");
const LOG = path.join(DATA, "backend.log");
let win = null, tray = null, backend = null, port = 0, quitting = false;
let overlay = null, overlayHeight = 260;

// ---- the PC app's own preferences (where the floating assistant sits, its shortcut)
const PREFS_FILE = path.join(DATA, "desktop.json");
const POSITIONS = ["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"];
const DEFAULT_PREFS = { overlayPos: "bottom-right", overlayShortcut: "Control+Alt+Space" };
function prefs() {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(fs.readFileSync(PREFS_FILE, "utf8")) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}
function savePrefs(p) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(PREFS_FILE, JSON.stringify(p, null, 2));
}

if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => show());

/** Secrets and the admin login, created once (like the phone's Credentials.kt). */
function credentials() {
  const file = path.join(DATA, "secrets.json");
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    const token = (n) => crypto.randomBytes(n).toString("base64url");
    const c = { ADMIN_EMAIL: "admin@harness.app", ADMIN_PASSWORD: token(9), JWT_SECRET: token(32), SECRETS_KEY: token(32), firstRun: true };
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(c, null, 2), { mode: 0o600 });
    return c;
  }
}

function freePort(preferred) {
  const tryPort = (p) => new Promise((resolve) => {
    const s = net.createServer().once("error", () => resolve(0)).once("listening", () => s.close(() => resolve(p)));
    s.listen(p, "127.0.0.1");
  });
  return tryPort(preferred).then((p) => p || tryPort(0).then(() => new Promise((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => { const q = s.address().port; s.close(() => resolve(q)); });
  })));
}

function healthy() {
  return new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port, path: "/api/", timeout: 1500 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on("error", () => resolve(false));
    req.on("timeout", () => { req.destroy(); resolve(false); });
  });
}

async function startBackend() {
  const c = credentials();
  port = await freePort(8001);
  const python = IS_WIN ? path.join(RES, "python", "python.exe") : path.join(RES, "python", "bin", "python3");
  for (const d of ["data", "workspace", "update"]) fs.mkdirSync(path.join(DATA, d), { recursive: true });
  const env = {
    ...process.env,
    ADMIN_EMAIL: c.ADMIN_EMAIL, ADMIN_PASSWORD: c.ADMIN_PASSWORD, JWT_SECRET: c.JWT_SECRET, SECRETS_KEY: c.SECRETS_KEY,
    SQLITE_PATH: path.join(DATA, "data", "harness.db"),
    WORKSPACE_ROOT: path.join(DATA, "workspace"),
    FRONTEND_DIST: path.join(RES, "frontend"),
    CORS_ORIGINS: `http://127.0.0.1:${port}`,
    LUMNA_DESKTOP: process.platform, // the backend's update check looks for the PC build of this system
    LUMNA_HARNESS_DIR: path.join(RES, "meta"),
    LUMNA_UPDATE_DIR: path.join(DATA, "update"),
    PYTHONUNBUFFERED: "1",
    PYTHONNOUSERSITE: "1",
  };
  if (c.reset) env.ADMIN_PASSWORD_RESET = "1";
  const out = fs.openSync(LOG, "a");
  fs.writeSync(out, `\n==== ${new Date().toISOString()} iniciando backend na porta ${port} ====\n`);
  backend = spawn(python, ["-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", String(port)], {
    cwd: path.join(RES, "backend"), env, stdio: ["ignore", out, out], windowsHide: true,
  });
  backend.on("exit", (code) => {
    backend = null;
    if (!quitting) dialog.showErrorBox("LUMNA", `O backend parou (código ${code}). Veja o registro em:\n${LOG}`);
  });
  for (let i = 0; i < 240 && backend; i++) {
    if (await healthy()) return c;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`O backend não respondeu. Registro: ${LOG}`);
}

function stopBackend() {
  if (!backend) return;
  if (IS_WIN) spawn("taskkill", ["/pid", String(backend.pid), "/t", "/f"], { windowsHide: true });
  else backend.kill("SIGTERM");
}

function icon() {
  return nativeImage.createFromPath(path.join(__dirname, "icon.png"));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 420, minHeight: 560, show: false, backgroundColor: "#07060d",
    title: "LUMNA", icon: icon(), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true },
  });
  win.loadFile(path.join(__dirname, "splash.html"));
  win.once("ready-to-show", () => win.show());
  // Links to other sites open in the normal browser, not inside LUMNA.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(`http://127.0.0.1:${port}`)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (port && !url.startsWith(`http://127.0.0.1:${port}`) && !url.startsWith("file:")) { e.preventDefault(); shell.openExternal(url); }
  });
  // Closing the window keeps LUMNA in the tray (the wake word keeps listening); "Sair" quits.
  win.on("close", (e) => {
    if (!quitting) { e.preventDefault(); win.hide(); }
  });
}

function show() {
  if (!win) return;
  win.show();
  win.focus();
}

function showLogin() {
  const c = credentials();
  dialog.showMessageBox(win, {
    type: "info", title: "LUMNA", message: "Seu login na LUMNA",
    detail: `E-mail: ${c.ADMIN_EMAIL}\nSenha inicial: ${c.ADMIN_PASSWORD}\n\nDepois de trocar a senha em Configurações, vale a nova.`,
  });
}

function createTray() {
  tray = new Tray(icon().resize({ width: 22, height: 22 }));
  tray.setToolTip("LUMNA");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Abrir LUMNA", click: show },
    { label: "Falar com a Emma", click: () => showOverlay() },
    { label: "Conversar por voz (tela cheia)", click: () => { show(); win.loadURL(`http://127.0.0.1:${port}/conversa`); } },
    { type: "separator" },
    { label: "Ver login e senha", click: showLogin },
    { label: "Abrir registro do backend", click: () => shell.openPath(LOG) },
    { label: "Reiniciar backend", click: async () => { quitting = true; stopBackend(); await new Promise((r) => setTimeout(r, 1500)); quitting = false; await boot(); } },
    { type: "separator" },
    { label: "Sair", click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on("click", show);
}

async function boot() {
  try {
    const c = await startBackend();
    await win.loadURL(`http://127.0.0.1:${port}/`);
    createOverlay();
    if (c.firstRun) {
      showLogin();
      const file = path.join(DATA, "secrets.json");
      fs.writeFileSync(file, JSON.stringify({ ...c, firstRun: false }, null, 2), { mode: 0o600 });
    }
  } catch (e) {
    dialog.showErrorBox("LUMNA", String(e.message || e));
  }
}

// ---- updates: the backend downloads the new build (app_update.py); this installs it
ipcMain.handle("lumna:install-update", async (_e, file) => {
  const full = path.join(DATA, "update", path.basename(String(file)));
  if (!fs.existsSync(full)) throw new Error("Arquivo de atualização não encontrado.");
  if (IS_WIN) {
    // The installer replaces the app silently and opens it again.
    spawn(full, ["/S", "--force-run"], { detached: true, stdio: "ignore" }).unref();
  } else {
    // AppImage: the new file takes the place of the running one, then LUMNA restarts.
    const current = process.env.APPIMAGE;
    if (!current) throw new Error("Atualização automática só funciona com o LUMNA em AppImage.");
    const tmp = current + ".new";
    fs.copyFileSync(full, tmp);
    fs.chmodSync(tmp, 0o755);
    fs.renameSync(tmp, current);
    fs.unlinkSync(full);
    app.relaunch({ execPath: current });
  }
  quitting = true;
  setTimeout(() => app.quit(), 300);
  return true;
});
ipcMain.handle("lumna:info", () => ({ platform: process.platform, version: app.getVersion() }));

// ---- the floating assistant: the phone's assistant panel (/assistant), over every window, in the
// corner or edge chosen in Settings; opened by the shortcut, the tray or "Oi Emma".
function createOverlay() {
  if (overlay && !overlay.isDestroyed()) overlay.destroy();
  overlay = new BrowserWindow({
    width: 440, height: overlayHeight, show: false, frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, focusable: true, fullscreenable: false, backgroundColor: "#00000000",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true },
  });
  overlay.setAlwaysOnTop(true, "screen-saver");
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.loadURL(`http://127.0.0.1:${port}/assistant?pos=${prefs().overlayPos}`);
  overlay.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  overlay.on("close", (e) => { if (!quitting) { e.preventDefault(); overlay.hide(); } });
}

/** Where the card goes: the chosen corner/edge of the screen the mouse is on. */
function placeOverlay() {
  if (!overlay) return;
  const pos = prefs().overlayPos;
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const w = 440, h = Math.min(Math.max(overlayHeight, 140), area.height - 32), m = 16;
  const x = pos.endsWith("left") ? area.x + m : pos.endsWith("right") ? area.x + area.width - w - m : area.x + Math.round((area.width - w) / 2);
  const y = pos.startsWith("top") ? area.y + m : area.y + area.height - h - m;
  overlay.setBounds({ x, y, width: w, height: h });
}

function showOverlay() {
  if (!port) return;
  if (!overlay || overlay.isDestroyed()) createOverlay();
  placeOverlay();
  overlay.show();
  overlay.focus();
  overlay.webContents.send("lumna:native", { type: "assist-shown" });
}

function toggleOverlay() {
  if (overlay && overlay.isVisible()) overlay.hide();
  else showOverlay();
}

let shortcutOk = false;
function registerShortcut() {
  globalShortcut.unregisterAll();
  try {
    shortcutOk = globalShortcut.register(prefs().overlayShortcut, toggleOverlay);
  } catch {
    shortcutOk = false;
  }
}

ipcMain.on("lumna:overlay", (_e, action, height) => {
  if (action === "show") showOverlay();
  else if (action === "hide") overlay?.hide();
  else if (action === "open-app") { overlay?.hide(); show(); }
  else if (action === "resize" && overlay && Number.isFinite(height)) {
    overlayHeight = Math.round(height);
    if (overlay.isVisible()) placeOverlay();
  }
});
ipcMain.handle("lumna:prefs", () => ({ ...prefs(), shortcutOk }));
ipcMain.handle("lumna:set-prefs", (_e, patch) => {
  const p = prefs();
  if (patch && POSITIONS.includes(patch.overlayPos)) p.overlayPos = patch.overlayPos;
  if (patch && typeof patch.overlayShortcut === "string" && patch.overlayShortcut.trim()) p.overlayShortcut = patch.overlayShortcut.trim();
  savePrefs(p);
  registerShortcut();
  if (port) createOverlay(); // the page learns its new side (?pos=)
  return { ...p, shortcutOk };
});

app.whenReady().then(async () => {
  createWindow();
  createTray();
  registerShortcut();
  await boot();
});
app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("before-quit", () => { quitting = true; stopBackend(); });
app.on("window-all-closed", (e) => e.preventDefault());
