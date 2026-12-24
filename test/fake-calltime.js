"use strict";
// A stand-in for a CallTime instance's TCP remote API, modelled on electron/main.js
// (remoteState, handleRemoteCommand, startRemoteServer). Used by the tests, and runnable by hand
// for end-to-end checks against a real CallTime:
//   node test/fake-calltime.js <port>
// Simplifications: `set` takes numeric seconds only; a running timer only moves when the CLI ticks it.
// The state line has the real shape (electron/remote-state.js), including `timer.label` (set by
// `set {label}`) and `machine` (default id "fake-calltime", name "Fake CallTime").

const net = require("node:net");
const { createLineReader } = require("../electron/remote-protocol");

const SAMPLE_PRESETS = [
  { id: "wrap-up", text: "Please wrap up", color: "red", durationSec: 10 },
  { id: "mic-check", text: "Check your mic", color: "white", durationSec: 5 },
];

const DEFAULT_MACHINE = { id: "fake-calltime", name: "Fake CallTime" };

function initialState(presets, machine) {
  return {
    timer: { phase: "idle", durationMs: 300_000, remainingMs: 300_000, overtimeMs: 0, label: "" },
    flash: null,
    blackout: false,
    presets: presets.map(p => ({ id: p.id, text: p.text, color: p.color, durationSec: p.durationSec })),
    quickPresets: [{ label: "5 min", ms: 300_000 }, { label: "10 min", ms: 600_000 }],
    overtimeEnabled: true,
    machine: { id: machine.id, name: machine.name },
  };
}

function cmdName(msg) {
  return String(msg.cmd ?? "").toLowerCase().replace(/[_-]/g, "");
}

// Advances a running timer like the real 200 ms interval. Returns true when the state changed.
function tick(state, ms) {
  const t = state.timer;
  if (t.phase !== "running") return false;
  const remaining = t.remainingMs - ms;
  if (remaining > 0) {
    t.remainingMs = remaining;
  } else {
    t.remainingMs = 0;
    t.overtimeMs = state.overtimeEnabled ? -remaining : 0;
    t.phase = "done";
  }
  return true;
}

async function startFake({ port = 0, host = "127.0.0.1", presets = [], machine = DEFAULT_MACHINE } = {}, { onCommand } = {}) {
  const sockets = new Set();
  let flashTimer = null;
  let flashCount = 0;

  const fake = {
    port: 0,
    received: [],
    state: initialState(presets, machine),
    silent: false,
    close,
    clientCount: () => sockets.size,
  };

  const write = (sock, obj) => {
    if (!fake.silent && !sock.destroyed) sock.write(JSON.stringify(obj) + "\n");
  };
  const stateLine = () => ({ type: "state", ...fake.state });
  const broadcast = () => { for (const sock of sockets) write(sock, stateLine()); };

  function triggerFlash(f) {
    clearTimeout(flashTimer);
    fake.state.flash = { id: `fake-flash-${++flashCount}`, presetId: f.id, text: f.text, color: f.color, durationSec: f.durationSec };
    flashTimer = setTimeout(() => { fake.state.flash = null; broadcast(); }, f.durationSec * 1000);
    flashTimer.unref();
  }

  // Mirrors handleRemoteCommand: mutate state or throw with the real server's message.
  function apply(msg) {
    if (!msg || typeof msg !== "object") throw new Error("Expected a JSON object");
    const s = fake.state;
    const t = s.timer;
    switch (cmdName(msg)) {
      case "start":
        if (t.phase === "done") Object.assign(t, { phase: "idle", remainingMs: t.durationMs, overtimeMs: 0 });
        if (t.phase === "idle" || t.phase === "paused") t.phase = "running";
        break;
      case "pause":
        if (t.phase === "running") t.phase = "paused";
        break;
      case "reset":
        Object.assign(t, { phase: "idle", remainingMs: t.durationMs, overtimeMs: 0 });
        break;
      case "set": {
        const v = msg.duration ?? msg.seconds;
        const ms = typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v * 1000) : null;
        if (!ms) throw new Error("Invalid duration — use seconds, MM:SS or 5m30s");
        const label = typeof msg.label === "string" ? msg.label : "";
        s.timer = { phase: msg.start ? "running" : "idle", durationMs: ms, remainingMs: ms, overtimeMs: 0, label };
        break;
      }
      case "adjust": {
        const deltaMs = Math.round((Number(msg.seconds) || 0) * 1000 + (Number(msg.minutes) || 0) * 60_000);
        if (!deltaMs) throw new Error("adjust needs a non-zero 'seconds' or 'minutes' value");
        if (t.phase === "idle") {
          t.durationMs = Math.max(60_000, t.durationMs + deltaMs);
          t.remainingMs = t.durationMs;
        } else if (t.phase === "running" || t.phase === "paused") {
          t.durationMs = Math.max(t.durationMs - t.remainingMs + 1000, t.durationMs + deltaMs);
          t.remainingMs = Math.min(Math.max(0, t.remainingMs + deltaMs), t.durationMs);
        }
        break;
      }
      case "flash": {
        const color = msg.color === "red" ? "red" : "white";
        triggerFlash({
          id: `remote-${color}`,
          text: typeof msg.text === "string" ? msg.text.slice(0, 200) : "",
          color,
          durationSec: Math.min(600, Math.max(1, Math.round(Number(msg.seconds) || 5))),
        });
        break;
      }
      case "flashpreset": {
        let preset = null;
        if (msg.id != null) preset = s.presets.find(p => p.id === String(msg.id)) ?? null;
        else if (msg.index != null) preset = s.presets[Number(msg.index) - 1] ?? null;
        if (!preset) throw new Error("Flash message not found");
        triggerFlash({ ...preset, color: msg.color === "red" || msg.color === "white" ? msg.color : preset.color });
        break;
      }
      case "blackout": {
        const v = msg.state;
        s.blackout = v === undefined || v === null || v === "toggle" ? !s.blackout
          : (v === true || v === "on" || v === "true" || v === 1);
        break;
      }
      default:
        throw new Error(`Unknown command: ${msg.cmd}`);
    }
  }

  const server = net.createServer(sock => {
    sockets.add(sock);
    sock.setNoDelay(true);
    sock.setEncoding("utf8");
    sock.on("error", () => {});
    sock.on("close", () => sockets.delete(sock));
    sock.on("data", createLineReader(msg => {
      fake.received.push(msg);
      if (onCommand) onCommand(msg);
      if (msg && typeof msg === "object" && cmdName(msg) === "status") { write(sock, stateLine()); return; }
      if (msg && typeof msg === "object" && cmdName(msg) === "newmachineid") {
        fake.state.machine = { ...fake.state.machine, id: `fake-${Math.random().toString(36).slice(2, 10)}` };
        broadcast();
        write(sock, { type: "ok", cmd: msg.cmd });
        return;
      }
      try {
        apply(msg);
      } catch (e) {
        write(sock, { type: "error", cmd: msg && msg.cmd, message: e.message });
        return;
      }
      // Same order as the real server: the state broadcast goes out before the ok reply.
      broadcast();
      write(sock, { type: "ok", cmd: msg.cmd });
    }));
    write(sock, stateLine());
  });

  function close() {
    clearTimeout(flashTimer);
    for (const sock of sockets) sock.destroy();
    return new Promise(resolve => server.close(() => resolve()));
  }

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => { server.off("error", reject); resolve(); });
  });
  fake.port = server.address().port;
  return { fake, broadcast };
}

async function startFakeCallTime(options) {
  return (await startFake(options)).fake;
}

module.exports = { startFakeCallTime };

if (require.main === module) {
  const port = Number(process.argv[2] ?? 7788);
  const log = msg => console.log(new Date().toISOString().slice(11, 23), JSON.stringify(msg));
  startFake({ port, host: "0.0.0.0", presets: SAMPLE_PRESETS }, { onCommand: log }).then(({ fake, broadcast }) => {
    setInterval(() => { if (tick(fake.state, 200)) broadcast(); }, 200);
    console.log(`Fake CallTime listening on 0.0.0.0:${fake.port} (Ctrl+C to stop)`);
  }, err => {
    console.error(`Could not listen on port ${port}: ${err.message}`);
    process.exitCode = 1;
  });
}
