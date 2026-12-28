# CallTime

Stage countdown timer for live events. A clean operator panel plus a full-screen output for the stage or green room.

Free and open source, no account required. Part of the [OnQue](https://onque.io) free tools.

## Download

Current version: **1.4.3** (Windows and macOS)

- **Windows:** [calltime-setup-win-1.4.3.exe](https://github.com/OnQue-Tools/CallTime/releases/download/v1.4.3/calltime-setup-win-1.4.3.exe)
- **macOS (Apple Silicon):** [calltime-mac-arm64-1.4.3.dmg](https://github.com/OnQue-Tools/CallTime/releases/download/v1.4.3/calltime-mac-arm64-1.4.3.dmg)

All versions are on the [Releases page](https://github.com/OnQue-Tools/CallTime/releases).

The macOS build is for Apple Silicon (M1 and later). On first open, allow it under **System Settings → Privacy & Security**.
macOS also asks once to let CallTime use the local network: OnQue Room Control, controlling other CallTimes and
NDI output need it, the rest of CallTime works without it. NDI output on a Mac uses the free NDI runtime
installed there ([NDI Tools](https://ndi.video/tools/) has it).

## What it does

- Operator panel plus a separate full-screen output window
- Countdowns by typing MM:SS, 5m30s or quick presets, with flash messages and red overtime
- Control other CallTimes on your network from one touch screen, with show presets that cue every machine at once
- Stream Deck control through Bitfocus Companion
- NDI® output: the stage picture on your network with no stage screen needed (Windows and Mac)

## Stream Deck control (Bitfocus Companion)

CallTime has a module for [Bitfocus Companion](https://bitfocus.io/companion): start, pause and reset the
timer, set and adjust the time, flash messages, blackout, and the time on a button.

Download [`onque-calltime-1.0.0.tgz`](https://github.com/OnQue-Tools/CallTime/raw/main/companion/onque-calltime-1.0.0.tgz),
then in Companion open **Modules**, click **Import module package** and pick the file. The full steps are
in [companion/README.md](companion/README.md). It needs Companion 4.3 or newer.

## Help and contact

More about the tools: <https://onque.io/#free-tools>

Contact: <support@onque.io>

This repository holds the source and, under Releases, the installers.

## Licence

Copyright © 2026 OnQue. CallTime is published under the MIT licence; the text is in [LICENSE](LICENSE).

The MIT licence covers CallTime's own code. The NDI runtime is © Vizrt NDI AB and stays under the NDI SDK
licence. It is not in this repository (see *NDI output* below); its notices are in
`vendor/ndi/Processing.NDI.Lib.Licenses.txt`. The Windows installers (from 1.4.0) include the runtime; the Mac
app uses the one installed on the Mac.

## Developer notes

A standalone Electron app for live events. Separate from OnQue Showrun — this is a dedicated countdown timer with a clean operator window and a full-screen output display.

### Features

- **Two-window architecture** — operator control panel + separate output window (drag to projector/second screen)
- **Countdown timer** — set by typing `MM:SS`, `5m30s`, or clicking quick presets
- **Logo display** — upload any image (PNG, JPG, SVG, WebP) shown top-center on the output
- **Preset messages** — define phrases with a color (red or white) and duration, trigger with one click to flash on the output for N seconds then auto-hide
- **Overtime mode** — when time runs out, switches to red `+MM:SS` overtime counter
- **Persistent settings** — presets, logo, and background color saved automatically

### Architecture

```
onque-timer/
├── electron/
│   ├── main.js          — Electron main process: windows, IPC, timer logic, file storage
│   └── preload.js       — contextBridge: safe IPC API exposed to renderers
├── src/
│   ├── control/         — Operator window (React)
│   │   ├── index.html
│   │   ├── control-main.tsx
│   │   └── ControlApp.tsx
│   └── output/          — Output/display window (React)
│       ├── index.html
│       ├── output-main.tsx
│       └── OutputApp.tsx
├── shared/
│   └── types.ts         — Shared TypeScript types + IPC channel names
├── vite.config.ts       — Multi-page Vite build (control + output)
└── package.json
```

#### IPC flow

```
Control UI  →  preload.js (invoke)  →  main.js (ipcMain.handle)
                                            ↓
                                    Broadcasts state snapshot
                                            ↓
                              Control window  +  Output window
                              (ipcRenderer.on "state:snapshot")
```

All timer logic (start/pause/reset/overtime) lives in `main.js`. Both windows receive the same state snapshot — no sync issues.

### Development

```bash
# Install dependencies
npm install

# Start in dev mode (Vite dev server + Electron)
npm run dev
```

### Build (distributable)

```bash
# Build for current platform
npm run build

# Output in /release
```

Builds a native installer for macOS (`.dmg`), Windows (`.exe` via NSIS), or Linux (`.AppImage`).

### Settings storage

Settings (presets, logo, background color) are persisted in Electron's `userData` directory as `onque-timer-settings.json`:

- **macOS**: `~/Library/Application Support/onque-stage-timer/`
- **Windows**: `%APPDATA%\onque-stage-timer\`
- **Linux**: `~/.config/onque-stage-timer/`

Logo images are stored as base64 data URLs inside this file, so no external file path dependency.

### Output window

The output window is a separate `BrowserWindow`. Open it from the control panel via the **⎋ Output** button.

Once open, drag it to your projector or second screen and press `F11` / make it fullscreen via the window menu. It will receive live state updates instantly via Electron IPC.

### NDI output

*Settings › NDI Output* sends the stage picture (timer, messages, blackout) to the network as an NDI® source
named `PC-NAME (CallTime)`, at 1920×1080 and 25, 30, 50 or 60 frames a second. It needs no stage screen: a
hidden copy of the output page is drawn off screen (`electron/ndi-view.js`) and each frame is handed to the NDI
runtime (`electron/ndi-lib.js`, through [koffi](https://koffi.dev)); `electron/ndi-output.js` decides when
things start and stop. While nobody is receiving, one frame a second goes out. Off by default. Windows x64 and Mac.

The NDI runtime is not part of this repository. To use NDI output from source on Windows, or to build an installer, copy
`Processing.NDI.Lib.x64.dll` (NDI 6, from the [NDI SDK](https://ndi.video) or an installed NDI Tools) into
`vendor/ndi`, next to the licence text that is already there. Without it CallTime runs and NDI output reports that
the runtime is missing; the two tests that need the file are skipped.

In the Windows installers the runtime (NDI 6.3.2, with its licence text) ships inside the
app in `resources\ndi`; nothing is installed on the PC. To update it, replace both files from a newer NDI SDK.

On a Mac, CallTime does not carry the runtime: it uses the `libndi.dylib` on the Mac, looked for where
`NDI_RUNTIME_DIR_V6` points, in `/usr/local/lib` (NDI's runtime installer), in the NDI SDK, then inside NDI Tools'
programs. Without one, switching NDI on says what to install. macOS also asks once for *Local Network*; without it
receivers do not find the source.
NDI® is a registered trademark of Vizrt NDI AB. [ndi.video](https://ndi.video)

### Keyboard shortcuts (Control window)

| Key | Action |
|-----|--------|
| `Space` | Start / Resume (when focused outside inputs) |
| `R` | Reset |

### Controlling other CallTimes

One CallTime panel can run other CallTime machines on the same network.

**Machine tabs.** A tab row sits under the top bar: **This PC** first, then one tab per machine. Tap **+** to add a machine (name, IP address, port, default `7788`); the dialog checks whether a CallTime answers. Each tab has a dot: green = connected, grey = connecting, red = offline. Machines reconnect by themselves. Tapping a tab points the whole panel (countdown, set/start/pause/reset, ±minutes, that machine's quick presets and saved flash messages (send-only: you can use them but not edit them from here), Flash White/Red, Blackout) at that machine. Output window placement, the logo and editing flash messages are only available on This PC. **⚙ Settings** always configures This PC; its **Machines** section lets you rename, change IP/port, reorder and remove machines (two taps; removing also deletes that machine's preset lines).

**Show presets.** Build them in **⚙ Settings → Show presets**. Each preset can have an optional line per machine (This PC included): Time (set or add/remove), Timer (start/pause/reset), Flash (saved message or custom text, colour, 1–600 seconds) and Blackout (on/off/toggle). The preset buttons sit in a row under the tabs, and one tap fires every machine's line at once. A machine that is offline is skipped and its tab shows "missed: <preset>"; nothing is sent later.

**Reliability.** Every command must be confirmed by the other machine within 1 second. Otherwise it is reported as not confirmed (it may or may not have reached the machine) and the connection is reset, so it can never arrive late.

**Requirements.** Other machines need the CallTime build from Nov 12 2026 or later (the one with Remote Control) with Remote Control switched on (the "Remote Control (Bitfocus Companion)" switch in ⚙ Settings); the older "OnQue Stage Timer" build cannot be controlled. Port 7788 has no password, so keep it on a closed show network.

**Rehearsal without a second computer.** Run a pretend CallTime and add it as a machine at `127.0.0.1:7790`:

```bash
node test/fake-calltime.js 7790
```

### Remote control API (TCP 7788)

Companion, other CallTimes and OnQue Room Control all use the same newline-delimited JSON API, documented in
[`companion-module/README.md`](companion-module/README.md#protocol). Its `state` line also carries `timer.label`
(the text under the clock, which may be Hebrew) and `machine` `{id, name}` (the id is generated once and saved in
the settings file; the name is `machineName` from that file if set, else the PC's host name). Older clients
ignore both.

CallTime also sends a small discovery beacon every 3 s to UDP port 8761 (send-only; it never listens there):
`{"ct":1,"id","name","remote","port"?,"v"}`, with `port` only while the TCP server is listening. OnQue Room
Control uses it to tell "running, but Remote Control is off or blocked" from "switched off".

### Preset Messages

Each preset has:
- **Text** — the message shown full-screen on the output (up to 80 chars)
- **Color** — Red (white text on red background) or White (black text on white background)  
- **Duration** — 1–60 seconds, then auto-hides

Clicking **▶ Send** immediately pushes the message to the output window. If a message is already showing, it is replaced instantly.
