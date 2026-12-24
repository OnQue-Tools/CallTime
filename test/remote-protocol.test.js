const test = require("node:test");
const assert = require("node:assert/strict");
const {
  snapshotFromRemoteState, anchorStartedAt, anchorFlash, commandsForCall, commandsForPresetLine, runPresetLineLocal, createLineReader,
} = require("../electron/remote-protocol");

const NOW = 1_000_000;
const P = { id: "p1", text: "Wrap up", color: "red", durationSec: 5 };
const base = { timer: { phase: "running", durationMs: 300000, remainingMs: 120000, overtimeMs: 0 },
  flash: null, blackout: false, presets: [P], quickPresets: [{ label: "5 min", ms: 300000 }], overtimeEnabled: true };
const local = { language: "de", logoDataUrl: "data:x", presets: [], quickPresets: [], overtimeEnabled: false, showClock: true };

function spyOps(calls, { flashSavedReturns = true } = {}) {
  return {
    set: ms => calls.push(["set", ms]),
    adjust: ms => calls.push(["adjust", ms]),
    start: () => calls.push(["start"]),
    pause: () => calls.push(["pause"]),
    reset: () => calls.push(["reset"]),
    flashSaved: (id, color) => { calls.push(["flashSaved", id, color]); return flashSavedReturns; },
    flashCustom: (text, color, seconds) => calls.push(["flashCustom", text, color, seconds]),
    setBlackout: v => calls.push(["setBlackout", v]),
  };
}

test("snapshot: running synthesises startedAt, keeps local language, strips logo", () => {
  const s = snapshotFromRemoteState(base, local, NOW);
  assert.equal(s.timer.startedAt, NOW - 180000);
  assert.equal(s.timer.label, ""); assert.equal(s.timer.pausedAt, null);
  assert.equal(s.settings.language, "de"); assert.equal(s.settings.logoDataUrl, null);
  assert.deepEqual(s.settings.presets, [P]); assert.equal(s.settings.overtimeEnabled, true);
  assert.equal(s.blackout, false); assert.equal(s.flash, null);
});
test("snapshot: done -> startedAt = now - (duration + overtime)", () => {
  const s = snapshotFromRemoteState({ ...base, timer: { phase: "done", durationMs: 60000, remainingMs: 0, overtimeMs: 5000 } }, local, NOW);
  assert.equal(s.timer.startedAt, NOW - 65000);
});
test("snapshot: idle and paused -> startedAt null", () => {
  for (const phase of ["idle", "paused"]) {
    const s = snapshotFromRemoteState({ ...base, timer: { ...base.timer, phase } }, local, NOW);
    assert.equal(s.timer.startedAt, null);
    assert.equal(s.timer.phase, phase);
  }
});
test("snapshot: flash maps with triggeredAt = now", () => {
  const s = snapshotFromRemoteState({ ...base, flash: { id: "f1", presetId: "p1", text: "Hi", color: "red", durationSec: 5 } }, local, NOW);
  assert.deepEqual(s.flash, { id: "f1", presetId: "p1", text: "Hi", color: "red", durationSec: 5, triggeredAt: NOW });
});
test("snapshot: a given anchor supplies startedAt (null anchor -> null)", () => {
  const done = { ...base, timer: { phase: "done", durationMs: 60000, remainingMs: 0, overtimeMs: 5000 } };
  assert.equal(snapshotFromRemoteState(done, local, NOW, { startedAt: 42, phase: "done", durationMs: 60000 }).timer.startedAt, 42);
  assert.equal(snapshotFromRemoteState(base, local, NOW, null).timer.startedAt, null);
});

const line = (phase, durationMs, remainingMs, overtimeMs = 0) => ({ ...base, timer: { phase, durationMs, remainingMs, overtimeMs } });

test("anchorStartedAt: a frozen done line fed twice 2 s apart keeps the same startedAt", () => {
  const done = line("done", 60000, 0, 5000);
  const a1 = anchorStartedAt(null, done, NOW);
  assert.deepEqual(a1, { startedAt: NOW - 65000, phase: "done", durationMs: 60000 });
  const a2 = anchorStartedAt(a1, done, NOW + 2000);
  assert.deepEqual(a2, a1);
});
test("anchorStartedAt: running lines with up to 200 ms stale remainingMs keep the anchor, and it carries into done", () => {
  const a1 = anchorStartedAt(null, line("running", 300000, 120000), NOW);
  assert.deepEqual(a1, { startedAt: NOW - 180000, phase: "running", durationMs: 300000 });
  // 1 s later a ping reply still reports the value from the last 200 ms tick (119.2 s instead of 119 s).
  assert.equal(anchorStartedAt(a1, line("running", 300000, 119200), NOW + 1000).startedAt, a1.startedAt);
  // A fresh line 200 ms earlier than the anchor predicts is kept too.
  assert.equal(anchorStartedAt(a1, line("running", 300000, 118800), NOW + 1000).startedAt, a1.startedAt);
  // Reaching zero: the done line (frozen overtime) keeps the running anchor.
  const d = anchorStartedAt(a1, line("done", 300000, 0, 0), NOW + 120400);
  assert.deepEqual(d, { startedAt: a1.startedAt, phase: "done", durationMs: 300000 });
  assert.equal(anchorStartedAt(d, line("done", 300000, 0, 0), NOW + 122400).startedAt, a1.startedAt);
});
test("anchorStartedAt: a jump of more than 500 ms re-anchors a running timer", () => {
  const a1 = anchorStartedAt(null, line("running", 300000, 120000), NOW);
  // Restarted elsewhere with the same duration: 300 s left again.
  assert.equal(anchorStartedAt(a1, line("running", 300000, 300000), NOW + 1000).startedAt, NOW + 1000);
  // 600 ms off is beyond the tolerance as well.
  assert.equal(anchorStartedAt(a1, line("running", 300000, 120600), NOW).startedAt, NOW - 179400);
});
test("anchorStartedAt: an adjust (durationMs change) re-anchors", () => {
  const a1 = anchorStartedAt(null, line("running", 300000, 120000), NOW);
  // +1 min while running: elapsed is unchanged, but the duration is new, so take the derived value.
  assert.deepEqual(anchorStartedAt(a1, line("running", 360000, 180000), NOW + 100),
    { startedAt: NOW + 100 - 180000, phase: "running", durationMs: 360000 });
  // A done line with a different duration does not keep the old anchor either.
  assert.equal(anchorStartedAt(a1, line("done", 60000, 0, 3000), NOW + 500).startedAt, NOW + 500 - 63000);
});
test("anchorStartedAt: paused and idle clear the anchor; the next running line starts fresh", () => {
  const a1 = anchorStartedAt(null, line("running", 300000, 120000), NOW);
  for (const phase of ["paused", "idle"]) assert.equal(anchorStartedAt(a1, line(phase, 300000, 120000), NOW + 100), null);
  assert.equal(anchorStartedAt(null, line("running", 300000, 120000), NOW + 5000).startedAt, NOW + 5000 - 180000);
  // done straight after a pause/idle: derived from the reported overtime.
  assert.equal(anchorStartedAt(null, line("done", 60000, 0, 2000), NOW).startedAt, NOW - 62000);
});
test("commandsForCall translations", () => {
  assert.deepEqual(commandsForCall("setTimer", [{ durationMs: 330000, label: "" }], [P]), [{ cmd: "set", seconds: 330 }]);
  assert.deepEqual(commandsForCall("adjustTimer", [{ deltaMs: -60000 }], [P]), [{ cmd: "adjust", seconds: -60 }]);
  assert.deepEqual(commandsForCall("startTimer", [], [P]), [{ cmd: "start" }]);
  assert.deepEqual(commandsForCall("pauseTimer", [], [P]), [{ cmd: "pause" }]);
  assert.deepEqual(commandsForCall("resetTimer", [], [P]), [{ cmd: "reset" }]);
  assert.deepEqual(commandsForCall("triggerFlash", [{ ...P, color: "white" }], [P]), [{ cmd: "flashPreset", id: "p1", color: "white" }]);
  assert.deepEqual(commandsForCall("triggerFlash", [{ id: "quick-white", text: "", color: "white", durationSec: 1 }], [P]),
    [{ cmd: "flash", text: "", color: "white", seconds: 1 }]);
  assert.deepEqual(commandsForCall("blackoutOutput", [], [P]), [{ cmd: "blackout", state: "toggle" }]);
  assert.throws(() => commandsForCall("pickLogo", [], [P]), /Not available on a remote machine: pickLogo/);
});
test("commandsForPresetLine: set+start merge", () => {
  assert.deepEqual(commandsForPresetLine({ time: { mode: "set", ms: 1200000 }, timer: "start" }), [{ cmd: "set", seconds: 1200, start: true }]);
});
test("commandsForPresetLine: order time, timer, flash, blackout", () => {
  assert.deepEqual(commandsForPresetLine({ time: { mode: "adjust", ms: 60000 }, timer: "pause",
    flash: { kind: "custom", text: "Doors", color: "white", seconds: 10 }, blackout: "off" }),
    [{ cmd: "adjust", seconds: 60 }, { cmd: "pause" }, { cmd: "flash", text: "Doors", color: "white", seconds: 10 }, { cmd: "blackout", state: false }]);
});
test("commandsForPresetLine: saved flash with/without colour, empty line", () => {
  assert.deepEqual(commandsForPresetLine({ flash: { kind: "saved", presetId: "p1", label: "Wrap up" } }), [{ cmd: "flashPreset", id: "p1" }]);
  assert.deepEqual(commandsForPresetLine({ flash: { kind: "saved", presetId: "p1", color: "red", label: "x" } }), [{ cmd: "flashPreset", id: "p1", color: "red" }]);
  assert.deepEqual(commandsForPresetLine({}), []);
});
test("commandsForPresetLine: blackout on and toggle", () => {
  assert.deepEqual(commandsForPresetLine({ blackout: "on" }), [{ cmd: "blackout", state: true }]);
  assert.deepEqual(commandsForPresetLine({ blackout: "toggle" }), [{ cmd: "blackout", state: "toggle" }]);
});
test("runPresetLineLocal: calls ops in order and reports a missing saved flash", () => {
  const calls = []; const ops = spyOps(calls, { flashSavedReturns: false });
  const r = runPresetLineLocal({ time: { mode: "set", ms: 1200000 }, timer: "start",
    flash: { kind: "saved", presetId: "p1", color: "red", label: "x" }, blackout: "toggle" }, ops);
  assert.deepEqual(calls, [["set", 1200000], ["start"], ["flashSaved", "p1", "red"], ["setBlackout", "toggle"]]);
  assert.deepEqual(r, { ok: false, message: "Flash message not found" });
});
test("runPresetLineLocal: ok when everything succeeds", () => {
  const calls = [];
  const r = runPresetLineLocal({ flash: { kind: "custom", text: "Hi", color: "red", seconds: 3 } }, spyOps(calls));
  assert.deepEqual(calls, [["flashCustom", "Hi", "red", 3]]);
  assert.deepEqual(r, { ok: true });
});
test("createLineReader: joins split chunks, skips bad lines", () => {
  const got = []; const feed = createLineReader(o => got.push(o));
  feed('{"type":"st'); feed('ate"}\n\nnot json\n{"type":"ok"}\n');
  assert.deepEqual(got, [{ type: "state" }, { type: "ok" }]);
});
test("createLineReader: drops the buffer past 64 KB without a newline", () => {
  const got = []; const feed = createLineReader(o => got.push(o));
  feed("x".repeat(70000));
  feed('{"a":1}\n');
  assert.deepEqual(got, [{ a: 1 }]);
});

const fl = (extra = {}) => ({ id: "f1", presetId: "p1", text: "Hi", color: "red", durationSec: 5, ...extra });

test("anchorFlash: remainingMs places the start on the local clock", () => {
  assert.deepEqual(anchorFlash(null, fl({ remainingMs: 3000 }), NOW), { id: "f1", triggeredAt: NOW - 2000 });
});
test("anchorFlash: no remainingMs (older CallTime) uses first-seen time and keeps it", () => {
  const a1 = anchorFlash(null, fl(), NOW);
  assert.deepEqual(a1, { id: "f1", triggeredAt: NOW });
  assert.equal(anchorFlash(a1, fl(), NOW + 200), a1);
});
test("anchorFlash: same id keeps the anchor even when remainingMs moves; a new id re-anchors; no flash clears", () => {
  const a1 = anchorFlash(null, fl({ remainingMs: 5000 }), NOW);
  assert.equal(anchorFlash(a1, fl({ remainingMs: 4700 }), NOW + 400), a1);
  assert.deepEqual(anchorFlash(a1, fl({ id: "f2", remainingMs: 5000 }), NOW + 400), { id: "f2", triggeredAt: NOW + 400 });
  assert.equal(anchorFlash(a1, null, NOW + 400), null);
});
test("snapshotFromRemoteState: flash keeps presetId and uses the flash anchor", () => {
  const state = { ...base, flash: fl({ remainingMs: 1000 }) };
  const s = snapshotFromRemoteState(state, local, NOW, null, { id: "f1", triggeredAt: 42 });
  assert.equal(s.flash.presetId, "p1");
  assert.equal(s.flash.triggeredAt, 42);
  assert.equal(snapshotFromRemoteState(state, local, NOW).flash.triggeredAt, NOW - 4000);
});
