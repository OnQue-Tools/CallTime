"use strict";
// Owns one RemoteClient per configured remote machine and exposes tab state, single commands and
// show-preset firing. No electron: the main process injects settings access, local execution and emit.

const { RemoteClient } = require("./remote-client");
const { anchorStartedAt, anchorFlash, snapshotFromRemoteState, commandsForCall, commandsForPresetLine } = require("./remote-protocol");

const errMessage = e => (e && e.message ? e.message : String(e));

function createRemoteManager({ getSettings, runLocalLine, emit, clientOptions = {} }) {
  // machine id -> { machine, client, state, anchor, flashAnchor, snapshot }: `state` is the last state line taken
  // in, `anchor`, `flashAnchor` and `snapshot` were built from it when it arrived.
  const entries = new Map();

  const machines = () => getSettings().remoteMachines || [];

  // Builds the snapshot when a new state line arrives, not each time a tab is emitted or listed, so
  // the countdown stays anchored to the receipt time. A line that cannot be turned into a snapshot
  // leaves this machine with snapshot null; one bad machine can never make tabs() or sync() throw.
  function takeIn(entry) {
    const state = entry.client.lastState;
    if (!state || state === entry.state) return;
    entry.state = state;
    const now = Date.now();
    try {
      entry.anchor = anchorStartedAt(entry.anchor, state, now);
      entry.flashAnchor = anchorFlash(entry.flashAnchor, state.flash, now);
      entry.snapshot = snapshotFromRemoteState(state, getSettings(), now, entry.anchor, entry.flashAnchor);
    } catch {
      entry.anchor = null;
      entry.flashAnchor = null;
      entry.snapshot = null;
    }
  }

  function tabFor(id, entry) {
    return { id, status: entry.client.status, error: entry.client.error, snapshot: entry.snapshot };
  }

  function emitTab(id) {
    const entry = entries.get(id);
    if (entry) emit(tabFor(id, entry));
  }

  function startClient(machine) {
    const client = new RemoteClient({ host: machine.host, port: machine.port, ...clientOptions });
    const entry = { machine, client, state: null, anchor: null, flashAnchor: null, snapshot: null };
    const onUpdate = () => {
      if (entries.get(machine.id) !== entry) return;
      takeIn(entry);
      emit(tabFor(machine.id, entry));
    };
    client.on("status", onUpdate);
    client.on("state", onUpdate);
    entries.set(machine.id, entry);
    client.start();
  }

  function sync() {
    const wanted = new Map(machines().map(m => [m.id, m]));
    for (const [id, entry] of [...entries]) {
      const m = wanted.get(id);
      if (!m || m.host !== entry.machine.host || m.port !== entry.machine.port) {
        entry.client.stop();
        entries.delete(id);
      } else {
        entry.machine = m; // keep the name current without restarting
      }
    }
    for (const m of wanted.values()) if (!entries.has(m.id)) startClient(m);
    for (const id of wanted.keys()) emitTab(id);
  }

  function tabs() {
    return machines().filter(m => entries.has(m.id)).map(m => tabFor(m.id, entries.get(m.id)));
  }

  async function command(tabId, method, args) {
    const entry = entries.get(tabId);
    if (!entry) return { ok: false, message: "Unknown machine" };
    const { client } = entry;
    let cmds;
    try {
      cmds = commandsForCall(method, args, client.lastState?.presets);
    } catch (e) {
      return { ok: false, message: errMessage(e) };
    }
    const res = await client.send(cmds);
    if (!res.ok) return { ok: false, message: res.message };
    if (method === "blackoutOutput") return { ok: true, value: client.lastState?.blackout };
    return { ok: true };
  }

  async function firePreset(presetId) {
    const preset = (getSettings().showPresets || []).find(p => p.id === presetId);
    if (!preset) return [];
    const lines = preset.lines || {};
    const results = [];

    if (lines.local && Object.keys(lines.local).length > 0) {
      let r;
      try { r = runLocalLine(lines.local); } catch (e) { r = { ok: false, message: errMessage(e) }; }
      results.push(r.ok
        ? { machineId: "local", result: "ok" }
        : { machineId: "local", result: "failed", message: r.message });
    }

    // Start every remote send before awaiting any of them, so the machines fire together.
    const pending = [];
    for (const m of machines()) {
      const line = lines[m.id];
      if (!line) continue;
      let cmds;
      try { cmds = commandsForPresetLine(line); } catch (e) {
        pending.push(Promise.resolve({ machineId: m.id, result: "failed", message: errMessage(e) }));
        continue;
      }
      if (cmds.length === 0) continue;
      const client = entries.get(m.id)?.client;
      if (!client || client.status !== "connected") {
        pending.push(Promise.resolve({ machineId: m.id, result: "missed", message: "Machine not connected" }));
        continue;
      }
      pending.push(client.send(cmds).then(res => (res.ok
        ? { machineId: m.id, result: "ok" }
        : { machineId: m.id, result: "failed", message: res.message })));
    }
    results.push(...await Promise.all(pending));
    return results;
  }

  function stopAll() {
    for (const { client } of entries.values()) client.stop();
    entries.clear();
  }

  return { sync, tabs, command, firePreset, stopAll };
}

module.exports = { createRemoteManager };
