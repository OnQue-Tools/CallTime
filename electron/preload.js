const { contextBridge, ipcRenderer, webFrame } = require("electron");

// Zoom is driven from the main process (View menu, Ctrl +/-/0, Ctrl+wheel).
// webFrame zoom is per-window, so zooming the control never affects the output.
ipcRenderer.on("zoom:set", (_event, factor) => webFrame.setZoomFactor(factor));

// Expose a safe, typed API to the renderer processes.
contextBridge.exposeInMainWorld("timerBridge", {
  // Load initial state
  loadSettings: () => ipcRenderer.invoke("settings:load"),

  // Settings & logo
  saveSettings: (settings) => ipcRenderer.invoke("settings:save", settings),
  pickLogo: () => ipcRenderer.invoke("logo:pick"),

  // Timer controls
  setTimer: (opts) => ipcRenderer.invoke("timer:set", opts),
  adjustTimer: (opts) => ipcRenderer.invoke("timer:adjust", opts),
  startTimer: () => ipcRenderer.invoke("timer:start"),
  pauseTimer: () => ipcRenderer.invoke("timer:pause"),
  resetTimer: () => ipcRenderer.invoke("timer:reset"),

  // Flash messages
  triggerFlash: (preset) => ipcRenderer.invoke("flash:trigger", preset),

  // Output window
  openOutput: (displayId, width, height) => ipcRenderer.invoke("output:open", displayId, width, height),
  blackoutOutput: () => ipcRenderer.invoke("output:blackout"),
  listScreens: () => ipcRenderer.invoke("screen:list"),
  listDisplays: () => ipcRenderer.invoke("displays:list"),
  openOutputOnDisplay: (displayId) => ipcRenderer.invoke("output:open-on-display", displayId),
  getOutputBounds: () => ipcRenderer.invoke("output:get-bounds"),
  setOutputBounds: (bounds) => ipcRenderer.invoke("output:set-bounds", bounds),

  // Remote control (Bitfocus Companion) status
  getRemoteInfo: () => ipcRenderer.invoke("remote:info"),

  // NDI output: what it is doing now, and a message each time that changes
  getNdiStatus: () => ipcRenderer.invoke("ndi:status"),
  openNdiSite: () => ipcRenderer.invoke("ndi:site"),
  onNdiStatus: (cb) => {
    const handler = (_event, status) => cb(status);
    ipcRenderer.on("ndi:status", handler);
    return () => ipcRenderer.removeListener("ndi:status", handler);
  },
  newMachineId: () => ipcRenderer.invoke("machine:new-id"),

  // Multi-machine control
  listRemoteTabs: () => ipcRenderer.invoke("remote:tabs"),
  remoteCommand: (tabId, method, args) => ipcRenderer.invoke("remote:cmd", tabId, method, args),
  probeMachine: (host, port) => ipcRenderer.invoke("remote:probe", host, port),
  firePreset: (presetId) => ipcRenderer.invoke("showPreset:fire", presetId),
  onRemoteTab: (cb) => {
    const handler = (_event, tab) => cb(tab);
    ipcRenderer.on("remote:tab", handler);
    return () => ipcRenderer.removeListener("remote:tab", handler);
  },

  // Subscribe to state snapshots from main
  onSnapshot: (cb) => {
    const handler = (_event, snap) => cb(snap);
    ipcRenderer.on("state:snapshot", handler);
    // Return unsubscribe fn
    return () => ipcRenderer.removeListener("state:snapshot", handler);
  },
});
