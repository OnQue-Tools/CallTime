const test = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");
const { RemoteClient, probeCallTime } = require("../electron/remote-client");
const { startFakeCallTime } = require("./fake-calltime");

const HOST = "127.0.0.1";
const FAST = { pingMs: 50, staleMs: 150, replyTimeoutMs: 100, backoffMinMs: 20, backoffMaxMs: 50, connectTimeoutMs: 200 };
// Node timers can fire up to ~1 ms early when measured with Date.now() (the event loop caches its clock).
const TIMER_SLACK_MS = 5;

const delay = ms => new Promise(r => setTimeout(r, ms));

async function waitFor(predicate, ms = 2000) {
  const end = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > end) throw new Error(`waitFor: condition not met within ${ms} ms`);
    await delay(5);
  }
}

async function closedPort() {
  const srv = net.createServer();
  await new Promise(r => srv.listen(0, HOST, r));
  const { port } = srv.address();
  await new Promise(r => srv.close(r));
  return port;
}

// A TCP server that is not CallTime: accepts connections, records what arrives, writes `greeting` (if any).
async function plainServer(greeting = "") {
  const sockets = new Set();
  let received = "";
  const srv = net.createServer(sock => {
    sockets.add(sock);
    sock.on("error", () => {});
    sock.on("close", () => sockets.delete(sock));
    sock.on("data", d => { received += d; });
    if (greeting) sock.write(greeting);
  });
  await new Promise(r => srv.listen(0, HOST, r));
  return {
    port: srv.address().port,
    received: () => received,
    close: () => new Promise(r => { for (const s of sockets) s.destroy(); srv.close(() => r()); }),
  };
}

async function connectedClient(t, fakeOptions, clientOptions = {}) {
  const fake = await startFakeCallTime(fakeOptions);
  const client = new RemoteClient({ host: HOST, port: fake.port, ...FAST, ...clientOptions });
  t.after(async () => { client.stop(); await fake.close(); });
  client.start();
  await waitFor(() => client.status === "connected");
  return { fake, client };
}

function recordStatus(client) {
  const events = [];
  client.on("status", (status, error) => events.push({ status, error }));
  return events;
}

test("connects and exposes the first state", async t => {
  const fake = await startFakeCallTime();
  const client = new RemoteClient({ host: HOST, port: fake.port, ...FAST });
  t.after(async () => { client.stop(); await fake.close(); });
  const states = [];
  client.on("state", s => states.push(s));
  client.start();
  assert.equal(client.status, "connecting");
  await waitFor(() => client.status === "connected");
  assert.equal(client.error, null);
  assert.equal(client.lastState.timer.phase, "idle");
  assert.deepEqual(states[0], client.lastState);
});

test("send resolves ok and commands arrive in order", async t => {
  const { fake, client } = await connectedClient(t);
  const res = await client.send([{ cmd: "set", seconds: 60 }, { cmd: "start" }]);
  assert.deepEqual(res, { ok: true });
  assert.deepEqual(fake.received.filter(m => m.cmd !== "status"), [{ cmd: "set", seconds: 60 }, { cmd: "start" }]);
  // The server writes its state line before the ok, so lastState is current when send resolves.
  assert.equal(client.lastState.timer.phase, "running");
  assert.equal(client.lastState.timer.durationMs, 60_000);
});

test("send while offline resolves offline at once", async t => {
  const client = new RemoteClient({ host: HOST, port: await closedPort(), ...FAST });
  t.after(() => client.stop());
  client.start();
  const t0 = Date.now();
  const res = await client.send([{ cmd: "start" }]);
  assert.ok(Date.now() - t0 < 50, `took ${Date.now() - t0} ms`);
  assert.equal(res.ok, false);
  assert.equal(res.reason, "offline");
  assert.equal(typeof res.message, "string");
});

test("error reply carries the server message", async t => {
  const { client } = await connectedClient(t);
  const res = await client.send([{ cmd: "flashPreset", id: "nope" }]);
  assert.deepEqual(res, { ok: false, reason: "error", message: "Flash message not found" });
  assert.equal(client.status, "connected");
});

test("no reply within deadline → timeout, offline, then reconnects", async t => {
  const { fake, client } = await connectedClient(t);
  const events = recordStatus(client);
  fake.silent = true;
  const t0 = Date.now();
  const res = await client.send([{ cmd: "start" }]);
  const elapsed = Date.now() - t0;
  assert.equal(res.ok, false);
  assert.equal(res.reason, "timeout");
  assert.ok(elapsed >= 100 - TIMER_SLACK_MS && elapsed <= 250, `resolved after ${elapsed} ms`);
  assert.deepEqual(events[0], { status: "offline", error: "No reply within 0.1 s" });
  assert.equal(res.message, "No reply within 0.1 s");
  fake.silent = false;
  await waitFor(() => client.status === "connected");
  assert.equal(client.error, null);
});

test("socket closed while replies are pending → lost", async t => {
  // Its own long reply deadline: the close must win, not the 100 ms timeout (that would be "timeout").
  const { fake, client } = await connectedClient(t, undefined, { replyTimeoutMs: 2000 });
  fake.silent = true;
  const pending = client.send([{ cmd: "start" }]);
  await waitFor(() => fake.received.some(m => m.cmd === "start"));
  await fake.close();
  const res = await pending;
  assert.equal(res.ok, false);
  assert.equal(res.reason, "lost");
  assert.equal(client.status, "offline");
});

test("stale link while idle goes offline", async t => {
  const { fake, client } = await connectedClient(t);
  const events = recordStatus(client);
  fake.silent = true;
  await waitFor(() => events.some(e => e.status === "offline"), 400);
  assert.deepEqual(events[0], { status: "offline", error: "No response for 0.15 s" });
});

test("non-CallTime server never becomes connected", async t => {
  const plain = await plainServer();
  const client = new RemoteClient({ host: HOST, port: plain.port, ...FAST });
  t.after(async () => { client.stop(); await plain.close(); });
  const events = recordStatus(client);
  client.start();
  await delay(400);
  assert.ok(!events.some(e => e.status === "connected"));
  assert.notEqual(client.status, "connected");
  // The connect timeout also covers the wait for the first state line.
  assert.ok(events.some(e => e.status === "offline" && e.error === "No CallTime answering"), JSON.stringify(events));
  const res = await client.send([{ cmd: "start" }]);
  assert.equal(res.reason, "offline");
  assert.equal(plain.received(), "", "nothing may be written before the link is connected");
});

test("lines that are not JSON objects are ignored", async t => {
  const state = { type: "state", timer: { phase: "paused", durationMs: 1000, remainingMs: 500, overtimeMs: 0 } };
  const plain = await plainServer(`null\n[1,2]\n42\n"text"\nnot json\n{"type":"ok"}\n${JSON.stringify(state)}\n`);
  const client = new RemoteClient({ host: HOST, port: plain.port, ...FAST });
  t.after(async () => { client.stop(); await plain.close(); });
  client.start();
  await waitFor(() => client.status === "connected");
  assert.deepEqual(client.lastState, state);
});

test("a state line without a timer object does not count as connected", async t => {
  const plain = await plainServer('{"type":"state"}\n{"type":"state","timer":null}\n{"type":"state","timer":[1]}\n{"type":"state","timer":"x"}\n');
  const client = new RemoteClient({ host: HOST, port: plain.port, ...FAST });
  t.after(async () => { client.stop(); await plain.close(); });
  const events = recordStatus(client);
  client.start();
  await waitFor(() => events.some(e => e.status === "offline" && e.error === "No CallTime answering"), 1000);
  assert.ok(!events.some(e => e.status === "connected"), JSON.stringify(events));
  assert.equal(client.lastState, null);
});

test("a throwing listener does not break the link", async t => {
  const fake = await startFakeCallTime();
  const client = new RemoteClient({ host: HOST, port: fake.port, ...FAST });
  t.after(async () => { client.stop(); await fake.close(); });
  client.on("status", () => { throw new Error("status listener bug"); });
  client.on("state", () => { throw new Error("state listener bug"); });
  let later = 0;
  client.on("state", () => { later++; });
  client.start();
  await waitFor(() => client.status === "connected");
  const res = await client.send([{ cmd: "blackout", state: "on" }]);
  assert.deepEqual(res, { ok: true });
  assert.equal(client.lastState.blackout, true);
  assert.ok(later >= 2, "listeners after a throwing one still run");
  assert.equal(client.status, "connected");
});

test("stop() closes and does not reconnect", async t => {
  const { fake, client } = await connectedClient(t);
  const events = recordStatus(client);
  assert.equal(fake.clientCount(), 1);
  client.stop();
  await waitFor(() => fake.clientCount() === 0);
  await delay(200);
  assert.equal(fake.clientCount(), 0);
  assert.equal(client.status, "offline");
  assert.deepEqual(events, [], "stop() emits nothing");
  assert.equal((await client.send([{ cmd: "start" }])).reason, "offline");
});

test("probeCallTime", async t => {
  const fake = await startFakeCallTime();
  const plain = await plainServer();
  t.after(async () => { await fake.close(); await plain.close(); });
  assert.deepEqual(await probeCallTime(HOST, fake.port), { ok: true });
  await waitFor(() => fake.clientCount() === 0);

  const closed = await probeCallTime(HOST, await closedPort());
  assert.equal(closed.ok, false);
  assert.equal(typeof closed.message, "string");

  const t0 = Date.now();
  const silent = await probeCallTime(HOST, plain.port, 200);
  assert.equal(silent.ok, false);
  assert.ok(Date.now() - t0 < 400, `took ${Date.now() - t0} ms`);

  const badPort = await probeCallTime(HOST, 70000);
  assert.equal(badPort.ok, false, "an invalid port resolves, it does not throw");
});
