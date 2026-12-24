"use strict";
// Builds the {"type":"state"} line of the TCP remote API (port 7788). Pure: no electron, no sockets.
// Additive only: older clients (the Companion module, older CallTimes) pick the fields they know and
// ignore `timer.label` and `machine`.

const { clampLabel } = require("./label");

function buildRemoteState({ timerState, currentFlash, blackout, settings, machine, displays, output, nowMs = Date.now() }) {
  const state = {
    type: "state",
    timer: {
      phase: timerState.phase,
      durationMs: timerState.durationMs,
      remainingMs: timerState.remainingMs,
      overtimeMs: timerState.overtimeMs,
      label: clampLabel(timerState.label),
    },
    flash: currentFlash ? {
      id: currentFlash.id,
      presetId: currentFlash.presetId ?? null,
      text: currentFlash.text,
      color: currentFlash.color,
      durationSec: currentFlash.durationSec,
      // How long the flash has left (1.3): lets a controller draw its progress without our clock.
      remainingMs: Math.max(0, currentFlash.triggeredAt + currentFlash.durationSec * 1000 - nowMs),
    } : null,
    blackout,
    presets: settings.presets.map(p => ({ id: p.id, text: p.text, color: p.color, durationSec: p.durationSec })),
    quickPresets: settings.quickPresets.map(p => ({ label: p.label, ms: p.ms })),
    overtimeEnabled: !!settings.overtimeEnabled,
    machine: machine.instance ? { id: machine.id, name: machine.name, instance: machine.instance } : { id: machine.id, name: machine.name },
  };
  // The stage output (1.3): which displays there are, whether the output is open and on which, its look.
  if (displays) {
    state.displays = displays;
    state.output = output || { open: false, displayId: null };
    state.outputBg = settings.outputBg || "#000000";
    state.showClock = !!settings.showClock;
  }
  return state;
}

module.exports = { buildRemoteState };
