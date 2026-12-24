"use strict";
// Pure helpers for controlling another CallTime instance over its TCP API.
// No electron, no sockets: everything here is deterministic and unit-tested.

const MAX_BUFFER = 64 * 1024;
// A running line may be up to one 200 ms tick old (ping replies) plus network delay.
const ANCHOR_TOLERANCE_MS = 500;

// Places a remote countdown on this machine's clock when a state line arrives (nowMs = receipt
// time). Returns the anchor { startedAt, phase, durationMs }, or null when there is none.
// The remote's tick stops at "done", so its overtimeMs freezes there and every later ping reply
// repeats it: re-deriving startedAt from each line would make the count-up jump back every 2 s.
function anchorStartedAt(prev, state, nowMs) {
  const t = state.timer;
  const { phase, durationMs } = t;
  const continues = prev !== null && prev !== undefined && prev.durationMs === durationMs
    && (prev.phase === "running" || prev.phase === "done");
  if (phase === "running") {
    const derived = nowMs - (durationMs - t.remainingMs);
    const keep = continues && Math.abs(derived - prev.startedAt) <= ANCHOR_TOLERANCE_MS;
    return { startedAt: keep ? prev.startedAt : derived, phase, durationMs };
  }
  if (phase === "done") {
    if (continues) return { startedAt: prev.startedAt, phase, durationMs };
    // Known limit: connecting while the remote is already in overtime, we only have its frozen
    // overtimeMs (from when it reached zero), so the true overtime cannot be known here.
    return { startedAt: nowMs - (durationMs + t.overtimeMs), phase, durationMs };
  }
  return null; // idle / paused: no anchor
}

// Places a remote flash on this machine's clock, once per flash id. Returns { id, triggeredAt } or
// null. The same flash is repeated on every later state line (timer ticks, ping replies), so its
// start time is kept, never re-derived. An older CallTime sends no remainingMs: first seen = start.
function anchorFlash(prev, flash, nowMs) {
  if (!flash) return null;
  if (prev && prev.id === flash.id) return prev;
  const durationMs = (Number(flash.durationSec) || 0) * 1000;
  const elapsed = Number.isFinite(flash.remainingMs) ? Math.max(0, durationMs - flash.remainingMs) : 0;
  return { id: flash.id, triggeredAt: nowMs - elapsed };
}

// `anchor` is the receipt-time anchor for this line (see anchorStartedAt); without one it is
// derived from the line alone.
function snapshotFromRemoteState(state, localSettings, nowMs, anchor = anchorStartedAt(null, state, nowMs),
  flashAnchor = anchorFlash(null, state.flash, nowMs)) {
  const t = state.timer;
  const startedAt = anchor ? anchor.startedAt : null;

  const f = state.flash;
  return {
    timer: {
      phase: t.phase,
      durationMs: t.durationMs,
      remainingMs: t.remainingMs,
      overtimeMs: t.overtimeMs,
      label: "",
      startedAt,
      pausedAt: null,
    },
    flash: f ? { id: f.id, presetId: f.presetId ?? null, text: f.text, color: f.color, durationSec: f.durationSec, triggeredAt: flashAnchor ? flashAnchor.triggeredAt : nowMs } : null,
    blackout: !!state.blackout,
    settings: {
      ...localSettings,
      logoDataUrl: null,
      logoPath: null,
      presets: state.presets,
      quickPresets: state.quickPresets,
      overtimeEnabled: !!state.overtimeEnabled,
    },
  };
}

function commandsForCall(method, args, remotePresets) {
  switch (method) {
    case "setTimer": return [{ cmd: "set", seconds: args[0].durationMs / 1000 }];
    case "adjustTimer": return [{ cmd: "adjust", seconds: args[0].deltaMs / 1000 }];
    case "startTimer": return [{ cmd: "start" }];
    case "pauseTimer": return [{ cmd: "pause" }];
    case "resetTimer": return [{ cmd: "reset" }];
    case "blackoutOutput": return [{ cmd: "blackout", state: "toggle" }];
    case "triggerFlash": {
      const p = args[0];
      if ((remotePresets || []).some(r => r.id === p.id)) return [{ cmd: "flashPreset", id: p.id, color: p.color }];
      return [{ cmd: "flash", text: p.text, color: p.color, seconds: p.durationSec }];
    }
    default:
      throw new Error(`Not available on a remote machine: ${method}`);
  }
}

function blackoutState(b) {
  return b === "on" ? true : b === "off" ? false : "toggle";
}

function commandsForPresetLine(line) {
  const cmds = [];
  let timer = line.timer;
  if (line.time) {
    const seconds = line.time.ms / 1000;
    if (line.time.mode === "set") {
      const c = { cmd: "set", seconds };
      if (timer === "start") { c.start = true; timer = undefined; }
      cmds.push(c);
    } else {
      cmds.push({ cmd: "adjust", seconds });
    }
  }
  if (timer) cmds.push({ cmd: timer });
  if (line.flash) {
    const f = line.flash;
    if (f.kind === "saved") {
      const c = { cmd: "flashPreset", id: f.presetId };
      if (f.color) c.color = f.color;
      cmds.push(c);
    } else {
      cmds.push({ cmd: "flash", text: f.text, color: f.color, seconds: f.seconds });
    }
  }
  if (line.blackout) cmds.push({ cmd: "blackout", state: blackoutState(line.blackout) });
  return cmds;
}

function runPresetLineLocal(line, ops) {
  let message = null;
  const attempt = fn => {
    try { fn(); } catch (e) { message = message ?? (e && e.message ? e.message : String(e)); }
  };
  if (line.time) attempt(() => (line.time.mode === "set" ? ops.set(line.time.ms) : ops.adjust(line.time.ms)));
  if (line.timer) attempt(() => ops[line.timer]());
  if (line.flash) {
    const f = line.flash;
    if (f.kind === "saved") {
      attempt(() => { if (!ops.flashSaved(f.presetId, f.color)) message = message ?? "Flash message not found"; });
    } else {
      attempt(() => ops.flashCustom(f.text, f.color, f.seconds));
    }
  }
  if (line.blackout) attempt(() => ops.setBlackout(blackoutState(line.blackout)));
  return message === null ? { ok: true } : { ok: false, message };
}

function createLineReader(onMessage) {
  let buf = "";
  return chunk => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      let obj;
      try { obj = JSON.parse(line); } catch { continue; }
      onMessage(obj);
    }
    if (buf.length > MAX_BUFFER) buf = "";
  };
}

module.exports = {
  anchorStartedAt,
  anchorFlash,
  snapshotFromRemoteState,
  commandsForCall,
  commandsForPresetLine,
  runPresetLineLocal,
  createLineReader,
};
