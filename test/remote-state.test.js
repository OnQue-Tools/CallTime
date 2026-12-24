const test = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");
const { buildRemoteState } = require("../electron/remote-state");
const { RemoteClient } = require("../electron/remote-client");
const { startFakeCallTime } = require("./fake-calltime");

const HOST = "127.0.0.1";
const LABEL = "ד״ר כהן";
const delay = ms => new Promise(r => setTimeout(r, ms));

async function waitFor(predicate, ms = 2000) {
  const end = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > end) throw new Error(`waitFor: condition not met within ${ms} ms`);
    await delay(5);
  }
}

function input(overrides = {}) {
  return {
    timerState: {
      phase: "running", durationMs: 1_200_000, remainingMs: 1_000_000, overtimeMs: 0,
      label: LABEL, startedAt: 1_000, pausedAt: null,
    },
    currentFlash: null,
    blackout: false,
    settings: {
      presets: [{ id: "p1", text: "Wrap up", color: "red", durationSec: 5, extra: "not sent" }],
      quickPresets: [{ label: "5 min", ms: 300_000, extra: "not sent" }],
      overtimeEnabled: true,
      logoDataUrl: "data:not-sent",
    },
    machine: { id: "3f1c7a52-1111-4222-8333-944445555666", name: "STAGE-PC" },
    ...overrides,
  };
}

test("state line carries the timer label and the machine", () => {
  const s = buildRemoteState(input());
  assert.equal(s.type, "state");
  assert.deepEqual(s.timer, { phase: "running", durationMs: 1_200_000, remainingMs: 1_000_000, overtimeMs: 0, label: LABEL });
  assert.deepEqual(s.machine, { id: "3f1c7a52-1111-4222-8333-944445555666", name: "STAGE-PC" });
});

test("existing state fields are unchanged", () => {
  const flash = { id: "f1", presetId: "p1", text: "Wrap up", color: "red", durationSec: 5, triggeredAt: 99 };
  const s = buildRemoteState(input({ currentFlash: flash, blackout: true, nowMs: 99 }));
  assert.deepEqual(Object.keys(s), ["type", "timer", "flash", "blackout", "presets", "quickPresets", "overtimeEnabled", "machine"]);
  assert.deepEqual(s.flash, { id: "f1", presetId: "p1", text: "Wrap up", color: "red", durationSec: 5, remainingMs: 5000 }); // remainingMs is new in 1.3, the rest unchanged
  assert.equal(s.blackout, true);
  assert.deepEqual(s.presets, [{ id: "p1", text: "Wrap up", color: "red", durationSec: 5 }]);
  assert.deepEqual(s.quickPresets, [{ label: "5 min", ms: 300_000 }]);
  assert.equal(s.overtimeEnabled, true);
  assert.equal(buildRemoteState(input()).flash, null);
});

test("a timer without a label sends an empty label", () => {
  const timerState = { phase: "idle", durationMs: 300_000, remainingMs: 300_000, overtimeMs: 0, startedAt: null, pausedAt: null };
  assert.equal(buildRemoteState(input({ timerState })).timer.label, "");
});

test("a Hebrew label survives a TCP line split inside a Hebrew character", async t => {
  const line = Buffer.from(JSON.stringify(buildRemoteState(input())) + "\n", "utf8");
  const at = line.indexOf(Buffer.from("ד", "utf8")) + 1; // between the two bytes of the first Hebrew letter
  assert.ok(at > 0);
  assert.ok(line.subarray(0, at).toString("utf8").endsWith("�"), "the first write ends mid-character");

  const sockets = new Set();
  const server = net.createServer(sock => {
    sockets.add(sock);
    sock.on("error", () => {});
    sock.setNoDelay(true);
    sock.write(line.subarray(0, at), () => setTimeout(() => sock.write(line.subarray(at)), 50));
  });
  await new Promise(r => server.listen(0, HOST, r));
  const client = new RemoteClient({ host: HOST, port: server.address().port });
  t.after(async () => {
    client.stop();
    for (const s of sockets) s.destroy();
    await new Promise(r => server.close(r));
  });
  client.start();
  await waitFor(() => client.status === "connected");
  assert.equal(client.lastState.timer.label, LABEL);
  assert.deepEqual(client.lastState.machine, { id: "3f1c7a52-1111-4222-8333-944445555666", name: "STAGE-PC" });
});

test("the fake CallTime sends the same state shape, and set stores the label", async t => {
  const fake = await startFakeCallTime();
  const client = new RemoteClient({ host: HOST, port: fake.port });
  t.after(async () => { client.stop(); await fake.close(); });
  client.start();
  await waitFor(() => client.status === "connected");
  const real = buildRemoteState(input());
  assert.deepEqual(Object.keys(client.lastState), Object.keys(real));
  assert.deepEqual(Object.keys(client.lastState.timer), Object.keys(real.timer));
  assert.deepEqual(client.lastState.machine, { id: "fake-calltime", name: "Fake CallTime" });
  assert.equal(client.lastState.timer.label, "");

  assert.deepEqual(await client.send([{ cmd: "set", seconds: 1200, start: true, label: LABEL }]), { ok: true });
  assert.equal(client.lastState.timer.label, LABEL);
  assert.equal(client.lastState.timer.phase, "running");
  assert.deepEqual(await client.send([{ cmd: "set", seconds: 60 }]), { ok: true });
  assert.equal(client.lastState.timer.label, "", "set without a label clears it, like the real server");
});

test("the machine block carries this run's instance tag (clones sharing an id are told apart)", () => {
  const { buildRemoteState } = require("../electron/remote-state");
  const s = buildRemoteState({
    timerState: { phase: "idle", durationMs: 1, remainingMs: 1, overtimeMs: 0, label: "" },
    currentFlash: null, blackout: false,
    settings: { presets: [], quickPresets: [], overtimeEnabled: true },
    machine: { id: "x", name: "T", instance: "run1" },
  });
  require("node:assert/strict").deepEqual(s.machine, { id: "x", name: "T", instance: "run1" });
});

test("flash carries remainingMs, clamped at 0", () => {
  const currentFlash = { id: "f1", presetId: "p1", text: "Hi", color: "red", durationSec: 5, triggeredAt: 10_000 };
  assert.equal(buildRemoteState(input({ currentFlash, nowMs: 12_000 })).flash.remainingMs, 3_000);
  assert.equal(buildRemoteState(input({ currentFlash, nowMs: 99_000 })).flash.remainingMs, 0);
});
