const { app, BrowserWindow, ipcMain, dialog, nativeImage, screen, Menu, shell, session } = require("electron");
const { freshCaches } = require("./fresh-caches");
const path = require("path");
const fs = require("fs");
const net = require("net");
const os = require("os");
const crypto = require("crypto");
const { runPresetLineLocal } = require("./remote-protocol");
const { buildRemoteState } = require("./remote-state");
const { listDisplays, parseOutputCommand, parseOutputSettings } = require("./remote-output");
const { clampLabel } = require("./label");
const { resolveMachineId, freshMachineId } = require("./machine-id");
const { startBeacon } = require("./beacon");
const { gatesLocalNetwork } = require("./mac-network");
const { probeCallTime } = require("./remote-client");
const { createRemoteManager } = require("./remotes");
const { createNdiOutput } = require("./ndi-output");
const { createNdiView } = require("./ndi-view");
const { openNdiSender, ndiSupported } = require("./ndi-lib");
const { aboutBox, aboutLink } = require("./about");

// ─── Electron Store (simple JSON persistence) ─────────────────────────────────
// We roll our own tiny store to avoid the ESM/CJS dance with electron-store v9+
const DATA_PATH = path.join(app.getPath("userData"), "calltime-settings.json");

function loadData() {
  try {
    if (fs.existsSync(DATA_PATH)) return JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
  } catch {}
  return {};
}
function saveData(obj) {
  try {
    fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
    fs.writeFileSync(DATA_PATH, JSON.stringify(obj, null, 2));
  } catch {}
}

// ─── State ────────────────────────────────────────────────────────────────────

const DEFAULT_QUICK_PRESETS = [
  { label: "1 min",  ms: 60_000 },
  { label: "2 min",  ms: 120_000 },
  { label: "3 min",  ms: 180_000 },
  { label: "5 min",  ms: 300_000 },
  { label: "10 min", ms: 600_000 },
  { label: "15 min", ms: 900_000 },
  { label: "20 min", ms: 1_200_000 },
  { label: "30 min", ms: 1_800_000 },
];

const saved = loadData();
let settings = {
  logoDataUrl: null,
  logoPath: null,
  presets: [],
  quickPresets: DEFAULT_QUICK_PRESETS,
  outputBg: "#000000",
  overtimeEnabled: true,
  showClock: false,
  remoteEnabled: true,
  remotePort: 7788,
  ...saved,
  // ensure arrays are not undefined after merge
  presets: saved.presets ?? [],
  quickPresets: saved.quickPresets ?? DEFAULT_QUICK_PRESETS,
  remoteMachines: saved.remoteMachines ?? [],
  showPresets: saved.showPresets ?? [],
};

// This CallTime's identity on the network (state line, discovery beacon). The id is generated once
// and saved, so a controller recognises this PC after an IP change or a restart. RUN_INSTANCE is made
// fresh at every start: two PCs sharing an id (cloned from one image) show different tags, one PC seen
// through two network cards shows the same tag on both.
const RUN_INSTANCE = crypto.randomUUID();

// "New machine ID": this PC was cloned from another one's disk image and reports the same id.
function newMachineId() {
  const r = freshMachineId(os.hostname());
  settings.machineId = r.id;
  settings.machineHost = r.host;
  saveData(settings);
  broadcast(); // controllers see the new id on the next state line
  return r.id;
}

function machineIdentity() {
  const r = resolveMachineId(settings, os.hostname());
  if (r.changed) {
    settings.machineId = r.id;
    settings.machineHost = r.host;
    saveData(settings);
  }
  return { id: settings.machineId, name: settings.machineName || os.hostname(), instance: RUN_INSTANCE };
}

let timerState = {
  phase: "idle",
  durationMs: 300_000,
  remainingMs: 300_000,
  overtimeMs: 0,
  label: "",
  startedAt: null,
  pausedAt: null,
};

let currentFlash = null;
let flashTimeout = null;
let blackout = false;

// In-process timer tick (for keeping remainingMs accurate for snapshots)
let timerInterval = null;

function startTimerInterval() {
  stopTimerInterval();
  timerInterval = setInterval(() => {
    if (timerState.phase !== "running" || !timerState.startedAt) return;
    const elapsed = Date.now() - timerState.startedAt;
    const remaining = timerState.durationMs - elapsed;
    if (remaining > 0) {
      timerState.remainingMs = remaining;
      timerState.overtimeMs = 0;
    } else {
      timerState.remainingMs = 0;
      timerState.overtimeMs = settings.overtimeEnabled ? -remaining : 0;
      if (timerState.phase !== "done") {
        timerState.phase = "done";
        if (!settings.overtimeEnabled) stopTimerInterval();
      }
    }
    broadcast();
  }, 200);
}

function stopTimerInterval() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
}

// ─── Windows ─────────────────────────────────────────────────────────────────

let controlWin = null;
let outputWin = null;

const isDev = process.env.NODE_ENV === "development" || !app.isPackaged;
const CONTROL_URL = isDev ? "http://localhost:5173/src/control/index.html" : `file://${path.join(__dirname, "../dist/src/control/index.html")}`;
const OUTPUT_URL  = isDev ? "http://localhost:5173/src/output/index.html"  : `file://${path.join(__dirname, "../dist/src/output/index.html")}`;

// ─── Control window zoom ──────────────────────────────────────────────────────

const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

function currentControlZoom() {
  const z = Number(settings.controlZoom);
  return z >= ZOOM_STEPS[0] && z <= ZOOM_STEPS[ZOOM_STEPS.length - 1] ? z : 1;
}

function applyControlZoom() {
  if (controlWin && !controlWin.isDestroyed()) controlWin.webContents.send("zoom:set", currentControlZoom());
}

function setControlZoom(factor) {
  settings.controlZoom = factor;
  saveData(settings);
  applyControlZoom();
}

function stepControlZoom(dir) {
  const cur = currentControlZoom();
  const next = dir > 0
    ? ZOOM_STEPS.find(z => z > cur + 0.001)
    : [...ZOOM_STEPS].reverse().find(z => z < cur - 0.001);
  if (next) setControlZoom(next);
}

function createControlWindow() {
  controlWin = new BrowserWindow({
    width: 520,
    height: 820,
    minWidth: 420,
    minHeight: 600,
    title: "CallTime — Control",
    backgroundColor: "#0b0b0b",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  controlWin.loadURL(CONTROL_URL);
  controlWin.webContents.on("did-finish-load", applyControlZoom);
  // Ctrl + mouse wheel
  controlWin.webContents.on("zoom-changed", (_e, direction) => stepControlZoom(direction === "in" ? 1 : -1));
  // Ctrl/Cmd with + / - / 0 (matched by physical key so it works on any keyboard layout)
  controlWin.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || !(input.control || input.meta) || input.alt) return;
    if (input.code === "Equal" || input.code === "NumpadAdd") stepControlZoom(1);
    else if (input.code === "Minus" || input.code === "NumpadSubtract") stepControlZoom(-1);
    else if (input.code === "Digit0" || input.code === "Numpad0") setControlZoom(1);
    else return;
    event.preventDefault();
  });
  if (isDev) controlWin.webContents.openDevTools({ mode: "detach" });
  controlWin.on("closed", () => {
    if (outputWin && !outputWin.isDestroyed()) outputWin.close();
    ndi.stop(); // its hidden view is a window too: left open, the app would never quit
    controlWin = null;
  });
}

// ─── NDI output ───────────────────────────────────────────────────────────────
// The stage picture as an NDI source. A hidden copy of the output page is drawn off screen at 1920x1080 and
// each drawn frame is handed to the NDI runtime; it needs no stage screen and follows timer, messages and
// blackout like the real one. ndi-output.js decides when things start and stop.

let ndiWin = null;

// Windows, packaged: resources\ndi (see "extraResources" in package.json); from source: vendor\ndi.
// On a Mac nothing is there, and ndi-lib.js goes on to the NDI runtime installed on the Mac.
function ndiRuntimeDir() {
  return app.isPackaged ? path.join(process.resourcesPath, "ndi") : path.join(__dirname, "..", "vendor", "ndi");
}

function openNdiView(opts) {
  let mine = null;
  return createNdiView({
    ...opts,
    BrowserWindow,
    url: OUTPUT_URL,
    preload: path.join(__dirname, "preload.js"),
    // an old view may close after a new one has opened (off and straight on again): only forget our own
    onWindow: (win) => { if (win) { mine = win; ndiWin = win; } else if (ndiWin === mine) ndiWin = null; },
    onLoaded: () => setTimeout(broadcast, 150),
  });
}

function ndiStatus() {
  const s = ndi.status();
  // source: as NDI lists it on the network. unsupported: not this system (Linux): Settings says so, with no
  // switch. mac: Settings shows the Mac's own help (the runtime on the Mac, the Local Network permission).
  return {
    ...s, source: `${os.hostname().toUpperCase()} (${s.name})`,
    unsupported: !ndiSupported(), mac: process.platform === "darwin",
  };
}

const ndi = createNdiOutput({
  openSender: (name) => openNdiSender(name, ndiRuntimeDir()),
  createView: openNdiView,
  onChange: () => {
    if (controlWin && !controlWin.isDestroyed()) controlWin.webContents.send("ndi:status", ndiStatus());
  },
});

ipcMain.handle("ndi:status", () => ndiStatus());
ipcMain.handle("ndi:site", () => shell.openExternal("https://ndi.video"));

function createOutputWindow(displayBounds, customWidth, customHeight) {
  if (outputWin && !outputWin.isDestroyed()) {
    outputWin.focus();
    return;
  }
  const winOpts = {
    width: customWidth || (displayBounds ? displayBounds.width : 1280),
    height: customHeight || (displayBounds ? displayBounds.height : 720),
    frame: false,
    title: "CallTime — Output",
    backgroundColor: "#000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  };
  if (displayBounds) {
    winOpts.x = displayBounds.x;
    winOpts.y = displayBounds.y;
  }
  outputWin = new BrowserWindow(winOpts);
  outputWin.loadURL(OUTPUT_URL);
  outputWin.on("closed", () => { outputWin = null; setTimeout(broadcast, 50); });
}

// ─── Broadcast helpers ────────────────────────────────────────────────────────

function snapshot() {
  return { timer: timerState, flash: currentFlash, settings, blackout };
}

function broadcast() {
  const snap = snapshot();
  if (controlWin && !controlWin.isDestroyed()) controlWin.webContents.send("state:snapshot", snap);
  if (outputWin  && !outputWin.isDestroyed())  outputWin.webContents.send("state:snapshot", snap);
  if (ndiWin     && !ndiWin.isDestroyed())     ndiWin.webContents.send("state:snapshot", snap);
  remoteBroadcast();
}

// ─── Timer / flash / blackout operations (shared by IPC and the remote API) ───

function timerSet(durationMs, label) {
  stopTimerInterval();
  timerState = { phase: "idle", durationMs, remainingMs: durationMs, overtimeMs: 0, label: clampLabel(label || ""), startedAt: null, pausedAt: null };
  broadcast();
}

function timerStart() {
  if (timerState.phase === "idle") {
    timerState.phase = "running";
    timerState.startedAt = Date.now();
    timerState.pausedAt = null;
  } else if (timerState.phase === "paused") {
    // Resume — adjust startedAt so elapsed is correct
    const pausedRemaining = timerState.remainingMs;
    timerState.phase = "running";
    timerState.startedAt = Date.now() - (timerState.durationMs - pausedRemaining);
    timerState.pausedAt = null;
  }
  startTimerInterval();
  broadcast();
}

function timerPause() {
  if (timerState.phase !== "running") return;
  stopTimerInterval();
  timerState.phase = "paused";
  timerState.pausedAt = Date.now();
  broadcast();
}

function timerReset() {
  stopTimerInterval();
  timerState = {
    ...timerState,
    phase: "idle",
    remainingMs: timerState.durationMs,
    overtimeMs: 0,
    startedAt: null,
    pausedAt: null,
  };
  broadcast();
}

function timerAdjust(deltaMs) {
  if (timerState.phase === "idle") {
    timerState.durationMs = Math.max(60_000, timerState.durationMs + deltaMs);
    timerState.remainingMs = timerState.durationMs;
  } else if (timerState.phase === "running" && timerState.startedAt) {
    timerState.durationMs = Math.max(timerState.durationMs - timerState.remainingMs + 1000, timerState.durationMs + deltaMs);
    timerState.remainingMs = Math.max(0, timerState.durationMs - (Date.now() - timerState.startedAt));
  } else if (timerState.phase === "paused") {
    timerState.durationMs = Math.max(timerState.durationMs - timerState.remainingMs + 1000, timerState.durationMs + deltaMs);
    timerState.remainingMs = Math.min(Math.max(0, timerState.remainingMs + deltaMs), timerState.durationMs);
  }
  broadcast();
}

function flashTrigger(preset) {
  if (flashTimeout) { clearTimeout(flashTimeout); flashTimeout = null; }
  currentFlash = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    presetId: preset.id ?? null,
    text: preset.text,
    color: preset.color,
    durationSec: preset.durationSec,
    triggeredAt: Date.now(),
  };
  broadcast();
  flashTimeout = setTimeout(() => {
    currentFlash = null;
    broadcast();
  }, preset.durationSec * 1000);
}

function setBlackout(value) {
  blackout = !!value;
  broadcast();
  return blackout;
}

// ─── IPC Handlers ─────────────────────────────────────────────────────────────

// ─── Multi-machine control ────────────────────────────────────────────────────

// Runs one show-preset line against this machine (same semantics as the remote API).
function runLocalLine(line) {
  return runPresetLineLocal(line, {
    set: (ms) => timerSet(ms, ""),
    adjust: timerAdjust,
    start: remoteStart, // a finished timer starts fresh, like the remote API
    pause: timerPause,
    reset: timerReset,
    flashSaved: (id, color) => {
      const p = settings.presets.find((x) => x.id === id);
      if (!p) return false;
      flashTrigger({ ...p, color: color ?? p.color });
      return true;
    },
    flashCustom: (text, color, seconds) =>
      flashTrigger({ id: `preset-${color}`, text, color, durationSec: seconds }),
    setBlackout: (v) => setBlackout(v === "toggle" ? !blackout : v),
  });
}

const remotes = createRemoteManager({
  getSettings: () => settings,
  runLocalLine,
  emit: (tab) => controlWin && !controlWin.isDestroyed() && controlWin.webContents.send("remote:tab", tab),
});

ipcMain.handle("remote:tabs", () => remotes.tabs());
ipcMain.handle("remote:cmd", (_e, tabId, method, args) => remotes.command(tabId, method, args));
ipcMain.handle("remote:probe", (_e, host, port) => probeCallTime(host, port));
ipcMain.handle("showPreset:fire", (_e, presetId) => remotes.firePreset(presetId));

ipcMain.handle("settings:load", () => snapshot());

ipcMain.handle("settings:save", (_e, newSettings) => {
  // controlZoom and machineId are owned by the main process — don't let a stale renderer copy overwrite them
  const prevRemote = `${settings.remoteEnabled}:${remotePort()}`;
  settings = { ...settings, ...newSettings, controlZoom: settings.controlZoom, machineId: settings.machineId, machineHost: settings.machineHost };
  saveData(settings);
  if (`${settings.remoteEnabled}:${remotePort()}` !== prevRemote) startRemoteServer();
  ndi.apply(settings);
  broadcast();
  buildMenu();
  remotes.sync();
  return true;
});

ipcMain.handle("logo:pick", async () => {
  const result = await dialog.showOpenDialog(controlWin, {
    title: "Choose Logo Image",
    filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "svg", "gif", "webp"] }],
    properties: ["openFile"],
  });
  if (result.canceled || !result.filePaths.length) return null;
  const filePath = result.filePaths[0];
  try {
    const buf = fs.readFileSync(filePath);
    const ext = path.extname(filePath).slice(1).toLowerCase();
    const mime = ext === "svg" ? "image/svg+xml" : ext === "gif" ? "image/gif" : ext === "webp" ? "image/webp" : ext === "png" ? "image/png" : "image/jpeg";
    const dataUrl = `data:${mime};base64,${buf.toString("base64")}`;
    settings.logoDataUrl = dataUrl;
    settings.logoPath = filePath;
    saveData(settings);
    broadcast();
    return { dataUrl, path: filePath };
  } catch (e) {
    return null;
  }
});

ipcMain.handle("timer:set", (_e, { durationMs, label }) => timerSet(durationMs, label));
ipcMain.handle("timer:start", () => timerStart());
ipcMain.handle("timer:pause", () => timerPause());
ipcMain.handle("timer:reset", () => timerReset());
ipcMain.handle("flash:trigger", (_e, preset) => flashTrigger(preset));
ipcMain.handle("timer:adjust", (_e, { deltaMs }) => timerAdjust(deltaMs));

ipcMain.handle("displays:list", () => {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  return displays.map(d => ({
    id: d.id,
    label: d.label || (d.id === primary.id ? "Primary Display" : `Display ${displays.indexOf(d) + 1}`),
    bounds: d.bounds,
    scaleFactor: d.scaleFactor,
    isPrimary: d.id === primary.id,
  }));
});

// macOS uses "simple" fullscreen for the output: it fills the display at once, with no new Space
// and no slide animation (native fullscreen would ignore a move while it animates).
function setOutputFullScreen(on) {
  if (!outputWin || outputWin.isDestroyed()) return;
  if (process.platform === "darwin") outputWin.setSimpleFullScreen(on);
  else outputWin.setFullScreen(on);
}

// Full-screen on that display (the control window's display buttons, and the remote API's output open).
function openOutputOnDisplay(displayId) {
  const displays = screen.getAllDisplays();
  const target = displays.find(d => d.id === displayId) || displays[0];
  const { x, y, width, height } = target.bounds;
  if (outputWin && !outputWin.isDestroyed()) {
    // Exit fullscreen first so setBounds can reposition across displays on Windows
    setOutputFullScreen(false);
    setTimeout(() => {
      if (!outputWin || outputWin.isDestroyed()) return;
      outputWin.setBounds({ x, y, width, height });
      setOutputFullScreen(true);
      outputWin.focus();
      setTimeout(broadcast, 300);
    }, 100);
    return;
  }
  outputWin = new BrowserWindow({
    x, y, width, height,
    frame: false,
    title: "CallTime — Output",
    backgroundColor: "#000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  outputWin.loadURL(OUTPUT_URL);
  outputWin.webContents.once("did-finish-load", () => {
    setOutputFullScreen(true);
    setTimeout(broadcast, 150);
  });
  outputWin.on("closed", () => { outputWin = null; setTimeout(broadcast, 50); });
  setTimeout(broadcast, 800);
}

ipcMain.handle("output:open-on-display", (_e, displayId) => openOutputOnDisplay(displayId));

function closeOutput() {
  if (outputWin && !outputWin.isDestroyed()) outputWin.close();
}

ipcMain.handle("output:get-bounds", () => {
  if (outputWin && !outputWin.isDestroyed()) return outputWin.getBounds();
  const primary = screen.getPrimaryDisplay();
  return primary.bounds;
});

ipcMain.handle("output:set-bounds", (_e, bounds) => {
  const { x, y, width, height } = bounds;
  const rx = Math.round(x), ry = Math.round(y), rw = Math.max(50, Math.round(width)), rh = Math.max(30, Math.round(height));
  if (outputWin && !outputWin.isDestroyed()) {
    outputWin.setBounds({ x: rx, y: ry, width: rw, height: rh });
    setTimeout(broadcast, 150);
    return;
  }
  outputWin = new BrowserWindow({
    x: rx, y: ry, width: rw, height: rh,
    frame: false,
    title: "CallTime — Output",
    backgroundColor: "#000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  outputWin.loadURL(OUTPUT_URL);
  outputWin.on("closed", () => { outputWin = null; setTimeout(broadcast, 50); });
  setTimeout(broadcast, 800);
});

ipcMain.handle("output:blackout", () => setBlackout(!blackout));

ipcMain.handle("remote:info", () => remoteInfo());
ipcMain.handle("machine:new-id", () => newMachineId());

ipcMain.handle("screen:list", () => {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  return displays.map(d => ({
    id: d.id,
    label: d.id === primary.id ? "Primary Display" : `Display ${displays.indexOf(d) + 1}`,
    bounds: d.bounds,
    isPrimary: d.id === primary.id,
  }));
});

ipcMain.handle("output:open", (_e, displayId, width, height) => {
  if (outputWin && !outputWin.isDestroyed()) {
    outputWin.focus();
    setTimeout(broadcast, 300);
    return;
  }
  let bounds = null;
  if (displayId != null) {
    const target = screen.getAllDisplays().find(d => d.id === displayId);
    if (target) bounds = target.bounds;
  }
  createOutputWindow(bounds, width, height);
  setTimeout(broadcast, 800);
});

// ─── Remote control API (TCP, newline-delimited JSON) ─────────────────────────
// Used by the Bitfocus Companion module (see companion-module/). Each line is one
// JSON object. Clients receive a {"type":"state"} line on connect and whenever
// anything changes; commands are {"cmd":"..."} and are answered with
// {"type":"ok"} or {"type":"error","message":"..."}.

const DEFAULT_REMOTE_PORT = 7788;
let remoteServer = null;
let remoteError = null;
const remoteClients = new Set();

function remotePort() {
  const p = Number(settings.remotePort);
  return Number.isInteger(p) && p >= 1024 && p <= 65535 ? p : DEFAULT_REMOTE_PORT;
}

function remoteState() {
  const primaryId = screen.getPrimaryDisplay().id;
  const open = !!(outputWin && !outputWin.isDestroyed());
  return buildRemoteState({
    timerState, currentFlash, blackout, settings, machine: machineIdentity(), nowMs: Date.now(),
    displays: listDisplays(screen.getAllDisplays(), primaryId),
    output: { open, displayId: open ? screen.getDisplayMatching(outputWin.getBounds()).id : null },
  });
}

function remoteSend(sock, obj) {
  try { sock.write(JSON.stringify(obj) + "\n"); } catch {}
}

function remoteBroadcast() {
  if (remoteClients.size === 0) return;
  const line = JSON.stringify(remoteState()) + "\n";
  for (const sock of remoteClients) {
    try { sock.write(line); } catch {}
  }
}

// Accepts seconds as a number, or "MM:SS", "H:MM:SS", "5m30s", "90s", "5" (minutes)
function parseDurationMs(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.round(value * 1000);
  const t = String(value ?? "").trim();
  const colon = t.match(/^(\d{1,3}):(\d{2})(?::(\d{2}))?$/);
  if (colon) {
    const [, a, b, c] = colon;
    return c !== undefined
      ? (parseInt(a) * 3600 + parseInt(b) * 60 + parseInt(c)) * 1000
      : (parseInt(a) * 60 + parseInt(b)) * 1000;
  }
  if (/^\d+$/.test(t)) return parseInt(t) * 60_000;
  const hms = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  if (hms && t.length > 0) {
    const total = (parseInt(hms[1] || "0") * 3600 + parseInt(hms[2] || "0") * 60 + parseInt(hms[3] || "0")) * 1000;
    if (total > 0) return total;
  }
  return null;
}

function remoteStart() {
  // "Start" on a finished timer starts a fresh run of the same duration (like the Start New button)
  if (timerState.phase === "done") timerSet(timerState.durationMs, timerState.label);
  timerStart();
}

function handleRemoteCommand(msg) {
  if (!msg || typeof msg !== "object") throw new Error("Expected a JSON object");
  const cmd = String(msg.cmd ?? "").toLowerCase().replace(/[_-]/g, "");
  switch (cmd) {
    case "status":
      return remoteState();
    case "start":
      remoteStart();
      break;
    case "pause":
      timerPause();
      break;
    case "toggle":
      if (timerState.phase === "running") timerPause(); else remoteStart();
      break;
    case "reset":
      timerReset();
      break;
    case "set": {
      const ms = parseDurationMs(msg.duration ?? msg.seconds);
      if (!ms) throw new Error("Invalid duration — use seconds, MM:SS or 5m30s");
      timerSet(ms, typeof msg.label === "string" ? msg.label : "");
      if (msg.start) timerStart();
      break;
    }
    case "adjust": {
      const deltaMs = Math.round((Number(msg.seconds) || 0) * 1000 + (Number(msg.minutes) || 0) * 60_000);
      if (!deltaMs) throw new Error("adjust needs a non-zero 'seconds' or 'minutes' value");
      timerAdjust(deltaMs);
      break;
    }
    case "flash": {
      const seconds = Math.min(600, Math.max(1, Math.round(Number(msg.seconds) || 5)));
      flashTrigger({
        id: `remote-${msg.color === "red" ? "red" : "white"}`,
        text: typeof msg.text === "string" ? msg.text.slice(0, 200) : "",
        color: msg.color === "red" ? "red" : "white",
        durationSec: seconds,
      });
      break;
    }
    case "newmachineid":
      newMachineId();
      break;
    case "flashpreset": {
      let preset = null;
      if (msg.id != null) preset = settings.presets.find(p => p.id === String(msg.id)) ?? null;
      else if (msg.index != null) preset = settings.presets[Number(msg.index) - 1] ?? null;
      if (!preset) throw new Error("Flash message not found");
      const color = msg.color === "red" || msg.color === "white" ? msg.color : preset.color;
      flashTrigger({ ...preset, color });
      break;
    }
    case "output": {
      const o = parseOutputCommand(msg, screen.getAllDisplays(), screen.getPrimaryDisplay().id);
      if (o.action === "open") openOutputOnDisplay(o.displayId);
      else closeOutput();
      break;
    }
    case "outputsettings": {
      // saved like the Settings screen's own changes, and shown there
      settings = { ...settings, ...parseOutputSettings(msg) };
      saveData(settings);
      broadcast();
      remotes.sync();
      break;
    }
    case "blackout": {
      const s = msg.state;
      const next = (s === undefined || s === null || s === "toggle") ? !blackout
        : (s === true || s === "on" || s === "true" || s === 1);
      setBlackout(next);
      break;
    }
    default:
      throw new Error(`Unknown command: ${msg.cmd}`);
  }
  return { type: "ok", cmd: msg.cmd };
}

function stopRemoteServer() {
  for (const sock of remoteClients) { try { sock.destroy(); } catch {} }
  remoteClients.clear();
  if (remoteServer) { try { remoteServer.close(); } catch {} remoteServer = null; }
}

function startRemoteServer() {
  stopRemoteServer();
  remoteError = null;
  if (settings.remoteEnabled === false) return;
  const port = remotePort();
  const server = net.createServer(sock => {
    sock.setNoDelay(true);
    sock.setEncoding("utf8");
    remoteClients.add(sock);
    let buf = "";
    sock.on("data", chunk => {
      buf += chunk;
      if (buf.length > 64 * 1024) { buf = ""; remoteSend(sock, { type: "error", message: "Message too long" }); return; }
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { remoteSend(sock, { type: "error", message: "Invalid JSON" }); continue; }
        try { remoteSend(sock, handleRemoteCommand(msg)); }
        catch (e) { remoteSend(sock, { type: "error", cmd: msg && msg.cmd, message: e.message }); }
      }
    });
    sock.on("error", () => {});
    sock.on("close", () => remoteClients.delete(sock));
    remoteSend(sock, remoteState());
  });
  server.on("error", e => {
    remoteError = e.code === "EADDRINUSE" ? `Port ${port} is already in use` : (e.message || String(e));
    if (remoteServer === server) remoteServer = null;
    broadcast();
  });
  server.listen(port, "0.0.0.0", () => broadcast());
  remoteServer = server;
}

// Discovery beacon (UDP 8761, send-only) so OnQue Room Control can find this CallTime and tell
// "Remote Control off / port blocked" from "switched off". See electron/beacon.js.
let beacon = null;
const MAC_LOCAL_NETWORK = gatesLocalNetwork(process.platform, os.release());

function startDiscoveryBeacon() {
  if (beacon) return;
  beacon = startBeacon({
    getInfo: () => ({
      machine: machineIdentity(),
      remote: settings.remoteEnabled !== false,
      listening: !!(remoteServer && remoteServer.listening),
      port: remotePort(),
      version: app.getVersion(),
    }),
  });
}

function stopDiscoveryBeacon() {
  if (beacon) { beacon.stop(); beacon = null; }
}

function remoteInfo() {
  const addresses = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === "IPv4" && !a.internal) addresses.push(a.address);
    }
  }
  return {
    enabled: settings.remoteEnabled !== false,
    port: remotePort(),
    listening: !!(remoteServer && remoteServer.listening),
    error: remoteError,
    addresses,
    // A Mac that asks about the local network, and whether the beacon is getting out (mac-network.js)
    macLocalNetwork: MAC_LOCAL_NETWORK,
    localNetworkBlocked: MAC_LOCAL_NETWORK && !!(beacon && beacon.blocked()),
  };
}

// ─── App lifecycle ────────────────────────────────────────────────────────────

const HELP_TEXT = [
  "CALLTIME — Quick Guide",
  "",
  "TIMER",
  "• Enter a duration (MM:SS, e.g. 05:00) and press Start.",
  "• Use quick presets to load common durations instantly.",
  "• ±adjust buttons add/remove time while the timer is running.",
  "• Reset (↺) returns the timer to its set duration.",
  "",
  "OUTPUT",
  "• Click ⎋ Output to position the output window.",
  "• Drag the green rectangle or enter X/Y/W/H values.",
  "• Use the fullscreen snap buttons to fill a display.",
  "",
  "FLASH MESSAGES",
  "• Flash White / Flash Red — instant full-screen colour flash.",
  "• Add custom preset messages with timed text banners.",
  "• ⚪ sends in white, 🔴 sends in red.",
  "",
  "SETTINGS",
  "• Upload a logo to display on the output.",
  "• Toggle system clock above the countdown.",
  "• Toggle overtime counting past zero.",
  "",
  "REMOTE CONTROL (BITFOCUS COMPANION)",
  "• Settings shows the IP address and port Companion should connect to.",
  "• Add the “OnQue CallTime” connection in Companion to control the timer from a Stream Deck.",
  "",
  "NDI OUTPUT",
  "• Settings › NDI Output sends the stage picture to the network as an NDI® source, with or without a stage screen.",
  "• Pick “PC-NAME (CallTime)” in vMix, OBS, a video mixer or NDI Studio Monitor on the same network.",
  "",
  "OTHER MACHINES",
  "• Tap + on the tab row to add another CallTime (name, IP address, port 7788).",
  "• Tap a tab to control that machine; the dot shows green connected, grey connecting, red offline.",
  "• Show presets live in Settings and fire a line on every machine at once; offline machines are skipped.",
  "",
  "More info at onque.io",
].join("\n");

// The About box (about.js), the same on Windows and macOS. A link opens in the default browser or
// mail program only when its button is pressed; showing the box opens nothing.
function showAbout() {
  dialog.showMessageBox(controlWin || null, aboutBox(app.getVersion(), settings.language)).then(({ response }) => {
    const url = aboutLink(response);
    if (url) shell.openExternal(url);
  });
}

function buildMenu() {
  const isMac = process.platform === "darwin";
  const currentLang = settings.language ?? "en";
  const languages = [
    { code: "en", label: "English" },
    { code: "de", label: "Deutsch" },
    { code: "fr", label: "Français" },
    { code: "he", label: "עברית" },
    { code: "it", label: "Italiano" },
    { code: "nl", label: "Nederlands" },
    { code: "pt", label: "Português" },
    { code: "es", label: "Español" },
  ];
  const template = [
    ...(isMac ? [{
      label: app.name,
      submenu: [
        { label: `About ${app.name}`, click() { showAbout(); } },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    }] : []),
    {
      label: "File",
      submenu: [
        isMac ? { role: "close" } : { role: "quit", label: "Exit" },
      ],
    },
    // macOS: copy/paste/undo in text boxes only work through an Edit menu.
    ...(isMac ? [{ role: "editMenu" }] : []),
    {
      label: "View",
      // Shortcuts are handled in before-input-event; accelerators here are display-only.
      submenu: [
        { label: "Zoom In", accelerator: "CmdOrCtrl+Plus", registerAccelerator: false, click() { stepControlZoom(1); } },
        { label: "Zoom Out", accelerator: "CmdOrCtrl+-", registerAccelerator: false, click() { stepControlZoom(-1); } },
        { label: "Actual Size", accelerator: "CmdOrCtrl+0", registerAccelerator: false, click() { setControlZoom(1); } },
      ],
    },
    {
      label: "Language",
      submenu: languages.map(({ code, label }) => ({
        label,
        type: "radio",
        checked: currentLang === code,
        click() {
          settings.language = code;
          saveData(settings);
          broadcast();
          buildMenu();
        },
      })),
    },
    ...(isMac ? [{ role: "windowMenu" }] : []),
    {
      label: "Help",
      submenu: [
        {
          label: "How to use CallTime…",
          click() {
            dialog.showMessageBox(controlWin || null, {
              type: "none",
              title: "CallTime — Help",
              message: "CallTime — Quick Guide",
              detail: HELP_TEXT.split("\n").slice(2).join("\n"),
              buttons: ["Open onque.io", "Close"],
              defaultId: 1,
              cancelId: 1,
            }).then(({ response }) => {
              if (response === 0) shell.openExternal("https://onque.io");
            });
          },
        },
        { type: "separator" },
        {
          label: "onque.io",
          click() { shell.openExternal("https://onque.io"); },
        },
        ...(!isMac ? [
          { type: "separator" },
          { label: "About CallTime", click() { showAbout(); } },
        ] : []),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(async () => {
  // The first start after an update: what Chromium cached for the old version goes before a window opens
  // (never the settings). It cannot fail the start: see fresh-caches.js.
  await freshCaches({ dir: app.getPath("userData"), version: app.getVersion(), session: session.defaultSession });
  machineIdentity(); // generate and save the machine id on first launch
  buildMenu();
  createControlWindow();
  startRemoteServer();
  startDiscoveryBeacon();
  remotes.sync();
  ndi.apply(settings);
  app.on("activate", () => {
    if (controlWin) return;
    createControlWindow();
    ndi.apply(settings);
    remotes.sync(); // macOS: window-all-closed stopped the remote machines' links
  });
});

// Closing the control window quits CallTime on every system, macOS included: a CallTime left
// running without a window would have its remote server stopped and nothing on screen.
app.on("window-all-closed", () => {
  stopTimerInterval();
  stopRemoteServer();
  remotes.stopAll();
  app.quit();
});

app.on("will-quit", stopDiscoveryBeacon);
app.on("will-quit", () => ndi.stop());
