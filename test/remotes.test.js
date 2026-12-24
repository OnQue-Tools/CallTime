const test = require("node:test");
const assert = require("node:assert/strict");
const { createRemoteManager } = require("../electron/remotes");
const { startFakeCallTime } = require("./fake-calltime");

const HOST = "127.0.0.1";
const FAST = { pingMs: 50, staleMs: 150, replyTimeoutMs: 100, backoffMinMs: 20, backoffMaxMs: 50, connectTimeoutMs: 200 };
const delay = ms => new Promise(r => setTimeout(r, ms));

async function waitFor(predicate, ms = 2000) {
  const end = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > end) throw new Error(`waitFor: condition not met within ${ms} ms`);
    await delay(5);
  }
}

function setup(t, machines, extra = {}) {
  const settings = { remoteMachines: machines, showPresets: [], quickPresets: [], ...extra };
  const emitted = [];
  const localLines = [];
  const mgr = createRemoteManager({
    getSettings: () => settings,
    runLocalLine: line => { localLines.push(line); return { ok: true }; },
    emit: tab => emitted.push(tab),
    clientOptions: FAST,
  });
  t.after(() => mgr.stopAll());
  return { settings, emitted, localLines, mgr };
}

const machine = (id, fake) => ({ id, name: id.toUpperCase(), host: HOST, port: fake.port });
const statusOf = (mgr, id) => mgr.tabs().find(x => x.id === id).status;

async function fakes(t, n) {
  const list = [];
  for (let i = 0; i < n; i++) list.push(await startFakeCallTime());
  t.after(async () => { for (const f of list) await f.close(); });
  return list;
}

test("sync creates clients and tabs report snapshots", async t => {
  const [fa, fb] = await fakes(t, 2);
  const { mgr, emitted } = setup(t, [machine("a", fa), machine("b", fb)]);
  mgr.sync();
  await waitFor(() => mgr.tabs().every(x => x.status === "connected"));
  const tabs = mgr.tabs();
  assert.deepEqual(tabs.map(x => x.id), ["a", "b"]);
  assert.equal(tabs[0].snapshot.settings.logoDataUrl, null);
  assert.equal(tabs[0].snapshot.timer.phase, "idle");
  assert.ok(emitted.some(x => x.id === "a"));
  assert.ok(emitted.some(x => x.id === "b"));
});

test("sync stops removed machines", async t => {
  const [fa, fb] = await fakes(t, 2);
  const { mgr, settings } = setup(t, [machine("a", fa), machine("b", fb)]);
  mgr.sync();
  await waitFor(() => fb.clientCount() === 1);
  settings.remoteMachines = [machine("a", fa)];
  mgr.sync();
  await waitFor(() => fb.clientCount() === 0);
  assert.equal(mgr.tabs().length, 1);
});

test("sync reconnects when host or port changes, not on rename", async t => {
  const [fa, fc] = await fakes(t, 2);
  const { mgr, settings } = setup(t, [machine("a", fa)]);
  mgr.sync();
  await waitFor(() => statusOf(mgr, "a") === "connected");
  settings.remoteMachines = [{ ...machine("a", fa), name: "Renamed" }];
  mgr.sync();
  await delay(60);
  assert.equal(fa.clientCount(), 1);
  settings.remoteMachines = [machine("a", fc)];
  mgr.sync();
  await waitFor(() => fa.clientCount() === 0 && fc.clientCount() === 1);
  await waitFor(() => statusOf(mgr, "a") === "connected");
  const res = await mgr.command("a", "startTimer", []);
  assert.equal(res.ok, true);
  assert.ok(fc.received.some(m => m.cmd === "start"));
  assert.ok(!fa.received.some(m => m.cmd === "start"));
});

test("command translates and returns blackout value", async t => {
  const [fa] = await fakes(t, 1);
  const { mgr } = setup(t, [machine("a", fa)]);
  mgr.sync();
  await waitFor(() => statusOf(mgr, "a") === "connected");
  const r1 = await mgr.command("a", "setTimer", [{ durationMs: 90000, label: "" }]);
  assert.equal(r1.ok, true);
  assert.ok(fa.received.some(m => m.cmd === "set" && m.seconds === 90));
  assert.deepEqual(await mgr.command("a", "blackoutOutput", []), { ok: true, value: true });
  assert.deepEqual(await mgr.command("zzz", "startTimer", []), { ok: false, message: "Unknown machine" });
  const bad = await mgr.command("a", "nope", []);
  assert.equal(bad.ok, false);
  assert.match(bad.message, /Not available/);
});

test("a frozen done line keeps its startedAt across ping replies and later tabs() calls", async t => {
  const [fa] = await fakes(t, 1);
  // The real server stops updating overtimeMs once done, so every ping reply repeats the same line.
  Object.assign(fa.state.timer, { phase: "done", durationMs: 60_000, remainingMs: 0, overtimeMs: 5000 });
  const { mgr, emitted } = setup(t, [machine("a", fa)]);
  const t0 = Date.now();
  mgr.sync();
  await waitFor(() => mgr.tabs()[0].snapshot !== null);
  const first = mgr.tabs()[0].snapshot.timer.startedAt;
  assert.ok(Math.abs(first - (t0 - 65_000)) < 500, `startedAt ${first - t0} ms from t0`);
  const n = emitted.length;
  await waitFor(() => emitted.length >= n + 3); // three more state lines (ping replies) received
  assert.equal(emitted.at(-1).snapshot.timer.startedAt, first);
  assert.equal(mgr.tabs()[0].snapshot.timer.startedAt, first);
});

test("a running anchor survives ping replies and carries into done; reset clears it", async t => {
  const [fa] = await fakes(t, 1);
  const { mgr, emitted } = setup(t, [machine("a", fa)]);
  mgr.sync();
  await waitFor(() => statusOf(mgr, "a") === "connected");
  assert.equal((await mgr.command("a", "setTimer", [{ durationMs: 60_000, label: "" }])).ok, true);
  assert.equal((await mgr.command("a", "startTimer", [])).ok, true);
  const anchor = mgr.tabs()[0].snapshot.timer.startedAt;
  assert.equal(typeof anchor, "number");
  const n = emitted.length;
  await waitFor(() => emitted.length >= n + 2);
  assert.equal(mgr.tabs()[0].snapshot.timer.startedAt, anchor);
  Object.assign(fa.state.timer, { phase: "done", remainingMs: 0, overtimeMs: 0 });
  await waitFor(() => mgr.tabs()[0].snapshot.timer.phase === "done");
  assert.equal(mgr.tabs()[0].snapshot.timer.startedAt, anchor);
  assert.equal((await mgr.command("a", "resetTimer", [])).ok, true);
  assert.equal(mgr.tabs()[0].snapshot.timer.startedAt, null);
});

test("a snapshot that cannot be built gives that tab snapshot null; tabs() and sync() never throw", async t => {
  const [fa] = await fakes(t, 1);
  let broken = false;
  const settings = {
    remoteMachines: [machine("a", fa)], showPresets: [],
    get language() { if (broken) throw new Error("broken settings"); return "en"; },
  };
  const mgr = createRemoteManager({ getSettings: () => settings, runLocalLine: () => ({ ok: true }), emit() {}, clientOptions: FAST });
  t.after(() => mgr.stopAll());
  mgr.sync();
  await waitFor(() => mgr.tabs()[0].snapshot !== null);
  broken = true;
  await waitFor(() => mgr.tabs()[0].snapshot === null); // the next ping reply cannot be turned into a snapshot
  assert.doesNotThrow(() => mgr.sync());
  assert.equal(mgr.tabs()[0].status, "connected");
  broken = false;
  await waitFor(() => mgr.tabs()[0].snapshot !== null);
});

const PRESET = {
  id: "s2", name: "Session 2",
  lines: {
    local: { time: { mode: "set", ms: 1200000 }, timer: "start" },
    a: { flash: { kind: "custom", text: "Go", color: "white", seconds: 5 } },
    b: { timer: "start" },
    ghost: { timer: "start" },
  },
};

test("firePreset reports ok, missed and ignores unknown machines", async t => {
  const [fa, fb] = await fakes(t, 2);
  const { mgr, settings, localLines } = setup(t, [machine("a", fa), machine("b", fb)], { showPresets: [PRESET] });
  mgr.sync();
  await waitFor(() => mgr.tabs().every(x => x.status === "connected"));
  await fb.close();
  await waitFor(() => statusOf(mgr, "b") === "offline");
  const results = await mgr.firePreset("s2");
  assert.deepEqual(results.map(({ machineId, result }) => ({ machineId, result })), [
    { machineId: "local", result: "ok" },
    { machineId: "a", result: "ok" },
    { machineId: "b", result: "missed" },
  ]);
  assert.deepEqual(localLines, [PRESET.lines.local]);
  assert.ok(fa.received.some(m => m.cmd === "flash" && m.text === "Go"));
  assert.ok(settings.showPresets.length === 1);
});

test("firePreset reports failed for unknown saved flash", async t => {
  const [fa] = await fakes(t, 1);
  const preset = { id: "p", name: "P", lines: { a: { flash: { kind: "saved", presetId: "gone", label: "x" } } } };
  const { mgr } = setup(t, [machine("a", fa)], { showPresets: [preset] });
  mgr.sync();
  await waitFor(() => statusOf(mgr, "a") === "connected");
  assert.deepEqual(await mgr.firePreset("p"), [{ machineId: "a", result: "failed", message: "Flash message not found" }]);
});

test("firePreset skips empty lines", async t => {
  const [fa] = await fakes(t, 1);
  const preset = { id: "p", name: "P", lines: { local: {}, a: {} } };
  const { mgr } = setup(t, [machine("a", fa)], { showPresets: [preset] });
  mgr.sync();
  assert.deepEqual(await mgr.firePreset("p"), []);
  assert.deepEqual(await mgr.firePreset("nope"), []);
});

test("firePreset with unknown id returns []", async t => {
  const { mgr } = setup(t, []);
  assert.deepEqual(await mgr.firePreset("nope"), []);
});

test("firePreset maps a failed local line to failed", async () => {
  const preset = { id: "p", name: "P", lines: { local: { timer: "start" } } };
  const settings = { remoteMachines: [], showPresets: [preset] };
  const mgr = createRemoteManager({ getSettings: () => settings, runLocalLine: () => ({ ok: false, message: "boom" }), emit() {}, clientOptions: FAST });
  assert.deepEqual(await mgr.firePreset("p"), [{ machineId: "local", result: "failed", message: "boom" }]);
});

test("firePreset never rejects: a throwing local runner still lets remotes fire", async t => {
  const [fa] = await fakes(t, 1);
  const preset = { id: "p", name: "P", lines: { local: { timer: "start" }, a: { timer: "start" } } };
  const settings = { remoteMachines: [machine("a", fa)], showPresets: [preset] };
  const mgr = createRemoteManager({ getSettings: () => settings, runLocalLine: () => { throw new Error("kaboom"); }, emit() {}, clientOptions: FAST });
  t.after(() => mgr.stopAll());
  mgr.sync();
  await waitFor(() => statusOf(mgr, "a") === "connected");
  assert.deepEqual(await mgr.firePreset("p"), [
    { machineId: "local", result: "failed", message: "kaboom" },
    { machineId: "a", result: "ok" },
  ]);
  assert.ok(fa.received.some(m => m.cmd === "start"));
});

test("firePreset maps a malformed remote line to failed without blocking other machines", async t => {
  const [fa, fb] = await fakes(t, 2);
  const bad = { get timer() { throw new Error("bad line"); } };
  const preset = { id: "p", name: "P", lines: { a: bad, b: { timer: "start" } } };
  const { mgr } = setup(t, [machine("a", fa), machine("b", fb)], { showPresets: [preset] });
  mgr.sync();
  await waitFor(() => mgr.tabs().every(x => x.status === "connected"));
  assert.deepEqual(await mgr.firePreset("p"), [
    { machineId: "a", result: "failed", message: "bad line" },
    { machineId: "b", result: "ok" },
  ]);
});

test("a live flash keeps its start time across later state lines (an older CallTime sends no remainingMs)", async t => {
  const [fa] = await fakes(t, 1);
  fa.state.flash = { id: "fake-flash-x", presetId: "p1", text: "Wrap up", color: "red", durationSec: 30 };
  const { mgr, emitted } = setup(t, [machine("a", fa)]);
  mgr.sync();
  await waitFor(() => mgr.tabs()[0].snapshot !== null);
  const first = mgr.tabs()[0].snapshot.flash.triggeredAt;
  const n = emitted.length;
  await waitFor(() => emitted.length >= n + 3); // three more state lines (ping replies) received
  await delay(20);
  assert.equal(emitted.at(-1).snapshot.flash.triggeredAt, first);
  assert.equal(mgr.tabs()[0].snapshot.flash.presetId, "p1");
});
