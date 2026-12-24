// The stage output over the remote API (OnQue Room Control, Companion): which displays there are, open the
// output full-screen on one or close it, and its settings (background colour, clock, overtime).
const test = require("node:test");
const assert = require("node:assert/strict");
const { listDisplays, parseOutputCommand, parseOutputSettings } = require("../electron/remote-output");
const { buildRemoteState } = require("../electron/remote-state");

const DISPLAYS = [
  { id: 101, label: "", bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
  { id: 202, label: "DELL U2720Q", bounds: { x: 1920, y: 0, width: 3840, height: 2160 } },
];

test("displays as the control window lists them: primary first-named, the others by number or their own name", () => {
  assert.deepEqual(listDisplays(DISPLAYS, 101), [
    { id: 101, label: "Primary Display", primary: true, width: 1920, height: 1080 },
    { id: 202, label: "DELL U2720Q", primary: false, width: 3840, height: 2160 },
  ]);
  assert.deepEqual(listDisplays([...DISPLAYS, { id: 303, bounds: { width: 1280, height: 720 } }], 101)[2].label, "Display 3");
});

test("output open on a display, on the primary, or close", () => {
  assert.deepEqual(parseOutputCommand({ cmd: "output", action: "open", display: 202 }, DISPLAYS, 101), { action: "open", displayId: 202 });
  assert.deepEqual(parseOutputCommand({ cmd: "output", action: "open", display: "202" }, DISPLAYS, 101), { action: "open", displayId: 202 });
  assert.deepEqual(parseOutputCommand({ cmd: "output", action: "open", display: "primary" }, DISPLAYS, 101), { action: "open", displayId: 101 });
  assert.deepEqual(parseOutputCommand({ cmd: "output", action: "close" }, DISPLAYS, 101), { action: "close" });
});

test("a display that has gone, or no action, is refused with the reason", () => {
  assert.throws(() => parseOutputCommand({ cmd: "output", action: "open", display: 999 }, DISPLAYS, 101), /No such display/);
  assert.throws(() => parseOutputCommand({ cmd: "output", action: "open" }, DISPLAYS, 101), /display/);
  assert.throws(() => parseOutputCommand({ cmd: "output" }, DISPLAYS, 101), /open or close/);
});

test("output settings: background colour, clock, overtime; anything else or a bad value is refused", () => {
  assert.deepEqual(parseOutputSettings({ outputBg: "#0A0A12", showClock: true }), { outputBg: "#0a0a12", showClock: true });
  assert.deepEqual(parseOutputSettings({ overtimeEnabled: false }), { overtimeEnabled: false });
  assert.throws(() => parseOutputSettings({ outputBg: "red" }), /colour like #000000/);
  assert.throws(() => parseOutputSettings({ showClock: "yes" }), /true or false/);
  assert.throws(() => parseOutputSettings({}), /Nothing to change/);
});

test("the state line carries the displays, whether the output is open and where, and its settings", () => {
  const s = buildRemoteState({
    timerState: { phase: "idle", durationMs: 0, remainingMs: 0, overtimeMs: 0, label: "" },
    currentFlash: null,
    blackout: true,
    settings: { presets: [], quickPresets: [], overtimeEnabled: false, outputBg: "#0d1a0d", showClock: true },
    machine: { id: "m", name: "STAGE-PC" },
    displays: listDisplays(DISPLAYS, 101),
    output: { open: true, displayId: 202 },
  });
  assert.deepEqual(s.displays.map((d) => d.id), [101, 202]);
  assert.deepEqual(s.output, { open: true, displayId: 202 });
  assert.equal(s.outputBg, "#0d1a0d");
  assert.equal(s.showClock, true);
  assert.equal(s.overtimeEnabled, false);
  assert.equal(s.blackout, true);
});

test("a state built without display information (older callers) still works and says nothing about the output", () => {
  const s = buildRemoteState({
    timerState: { phase: "idle", durationMs: 0, remainingMs: 0, overtimeMs: 0, label: "" },
    currentFlash: null, blackout: false,
    settings: { presets: [], quickPresets: [], overtimeEnabled: true },
    machine: { id: "m", name: "STAGE-PC" },
  });
  assert.equal("displays" in s, false);
  assert.equal("output" in s, false);
});
