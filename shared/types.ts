// ─── Shared Types ─────────────────────────────────────────────────────────────
// Used by both the control window and the output window via IPC.

export type TimerPhase = "idle" | "running" | "paused" | "done";

export interface TimerState {
  phase: TimerPhase;
  durationMs: number;
  remainingMs: number;
  overtimeMs: number;
  label: string;
  startedAt: number | null;   // epoch ms, for re-sync
  pausedAt: number | null;
}

export interface FlashMessage {
  id: string;                  // unique per trigger, so output can detect re-trigger
  presetId?: string | null;    // id of the message that was fired; "quick-white"/"quick-red" for the quick buttons
  text: string;
  color: "red" | "white";
  durationSec: number;
  triggeredAt: number;         // epoch ms
}

export interface PresetMessage {
  id: string;
  text: string;
  color: "red" | "white";
  durationSec: number;
}

export interface QuickPreset {
  label: string;
  ms: number;
}

export interface AppSettings {
  logoDataUrl: string | null;  // base64 data URL stored in electron-store
  logoPath: string | null;     // original file path (for display)
  presets: PresetMessage[];
  quickPresets: QuickPreset[];
  outputBg: string;            // CSS color e.g. "#000000"
  overtimeEnabled: boolean;
  showClock: boolean;          // show system time above timer on output
  language?: string;           // BCP-47 language code, e.g. "en" | "de" | "fr" ...
  remoteEnabled?: boolean;     // TCP remote-control API (Bitfocus Companion), default on
  remotePort?: number;         // TCP port for the remote-control API, default 7788
  remoteMachines?: RemoteMachine[];
  showPresets?: ShowPreset[];
  ndiEnabled?: boolean;        // send the stage picture as an NDI source, default off
  ndiFps?: number;             // 25 (default), 30, 50 or 60
}

// What the NDI output is doing right now (Settings shows it).
export interface NdiStatus {
  on: boolean;                 // switched on in Settings
  sending: boolean;            // the source is on the network
  name: string;                // "CallTime"
  source: string;              // as a mixer lists it: "PC-NAME (CallTime)"
  width: number;
  height: number;
  fps: number;
  receivers: number;           // how many are taking the picture
  error: string | null;
  unsupported?: boolean;       // NDI output is not built for this system (it is for Windows and Mac)
  mac?: boolean;               // on a Mac: the help names the NDI runtime on the Mac and Local Network
}

export interface RemoteInfo {
  enabled: boolean;
  port: number;
  listening: boolean;
  error: string | null;
  addresses: string[];         // this machine's IPv4 addresses
  macLocalNetwork?: boolean;   // a Mac where macOS asks whether CallTime may use the local network
  localNetworkBlocked?: boolean; // on such a Mac: nothing is getting out to the local network right now
}

// ─── IPC Channel Names ────────────────────────────────────────────────────────

export const IPC = {
  // Control → Main → Output
  TIMER_UPDATE:    "timer:update",      // TimerState
  FLASH_MESSAGE:   "flash:message",     // FlashMessage
  SETTINGS_UPDATE: "settings:update",   // AppSettings

  // Control → Main
  TIMER_START:     "timer:start",
  TIMER_PAUSE:     "timer:pause",
  TIMER_RESET:     "timer:reset",
  TIMER_SET:       "timer:set",         // { durationMs, label }
  TRIGGER_FLASH:   "flash:trigger",     // PresetMessage
  SAVE_SETTINGS:   "settings:save",     // AppSettings
  LOAD_SETTINGS:   "settings:load",     // → AppSettings
  OPEN_OUTPUT:     "output:open",
  PICK_LOGO:       "logo:pick",         // → { dataUrl, path } | null

  // Main → renderers (broadcast)
  STATE_SNAPSHOT:  "state:snapshot",    // { timer, flash, settings }
} as const;

export interface StateSnapshot {
  timer: TimerState;
  flash: FlashMessage | null;
  settings: AppSettings;
  blackout?: boolean;
}

// ─── Multi-machine control ────────────────────────────────────────────────────

export interface RemoteMachine { id: string; name: string; host: string; port: number }

export interface PresetLine {
  time?: { mode: "set" | "adjust"; ms: number };
  timer?: "start" | "pause" | "reset";
  flash?: { kind: "saved"; presetId: string; color?: "white" | "red"; label: string }
        | { kind: "custom"; text: string; color: "white" | "red"; seconds: number };
  blackout?: "on" | "off" | "toggle";
}

export interface ShowPreset { id: string; name: string; lines: Record<string, PresetLine> } // key "local" or RemoteMachine.id

export type RemoteStatus = "connecting" | "connected" | "offline";
export interface RemoteTabState { id: string; status: RemoteStatus; error: string | null; snapshot: StateSnapshot | null }
export interface PresetFireResult { machineId: string; result: "ok" | "missed" | "failed"; message?: string }
export interface RemoteCommandResult { ok: boolean; message?: string; value?: unknown }
export type BridgeMethod = "setTimer" | "startTimer" | "pauseTimer" | "resetTimer" | "adjustTimer" | "triggerFlash" | "blackoutOutput";
