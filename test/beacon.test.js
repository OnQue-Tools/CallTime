const test = require("node:test");
const assert = require("node:assert/strict");
const dgram = require("node:dgram");
const { buildBeacon, startBeacon, broadcastAddresses } = require("../electron/beacon");

const MACHINE = { id: "3f1c7a52-1111-4222-8333-944445555666", name: "STAGE-PC" };
const delay = ms => new Promise(r => setTimeout(r, ms));
const info = (overrides = {}) => ({ machine: MACHINE, remote: true, listening: true, port: 7788, version: "1.1.2", ...overrides });
const parse = buf => JSON.parse(buf.toString("utf8"));

async function waitFor(predicate, ms = 2000) {
  const end = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > end) throw new Error(`waitFor: condition not met within ${ms} ms`);
    await delay(5);
  }
}

// Stands in for a controller listening for beacons (on a test port, not 8761).
async function listener(t) {
  const sock = dgram.createSocket("udp4");
  const got = [];
  sock.on("message", (buf, rinfo) => got.push({ msg: parse(buf), rinfo }));
  await new Promise(r => sock.bind(0, "127.0.0.1", r));
  t.after(() => sock.close());
  return { port: sock.address().port, got };
}

test("beacon while the TCP server listens carries the port", () => {
  const buf = buildBeacon(info());
  assert.ok(Buffer.isBuffer(buf));
  assert.deepEqual(parse(buf), { ct: 1, id: MACHINE.id, name: "STAGE-PC", remote: true, port: 7788, v: "1.1.2" });
});

test("beacon without a listening server has no port", () => {
  const off = parse(buildBeacon(info({ remote: false, listening: false })));
  assert.deepEqual(off, { ct: 1, id: MACHINE.id, name: "STAGE-PC", remote: false, v: "1.1.2" });
  // Remote Control on but the port could not be opened (e.g. in use): remote true, still no port.
  const blocked = parse(buildBeacon(info({ remote: true, listening: false })));
  assert.equal(blocked.remote, true);
  assert.equal("port" in blocked, false);
});

test("beacon has no sq key, so SlideQueue's discovery ignores it", () => {
  assert.equal("sq" in parse(buildBeacon(info())), false);
});

test("a Hebrew machine name goes out as UTF-8", () => {
  const name = "חדר א׳ טיימר";
  assert.equal(parse(buildBeacon(info({ machine: { id: "x", name } }))).name, name);
});

test("broadcastAddresses: global broadcast plus one /24 per external IPv4 address", () => {
  const interfaces = {
    Loopback: [{ family: "IPv4", address: "127.0.0.1", internal: true }],
    Ethernet: [
      { family: "IPv6", address: "fe80::1", internal: false },
      { family: "IPv4", address: "192.168.1.20", internal: false },
    ],
    WiFi: [
      { family: "IPv4", address: "10.0.5.7", internal: false },
      { family: "IPv4", address: "192.168.1.21", internal: false },
    ],
    LinkLocal: [{ family: "IPv4", address: "169.254.3.4", internal: false }],
  };
  assert.deepEqual(broadcastAddresses(interfaces), ["255.255.255.255", "192.168.1.255", "10.0.5.255"]);
  assert.equal(broadcastAddresses()[0], "255.255.255.255");
});

test("startBeacon delivers a parseable beacon at once, from a port that is not 8761", async t => {
  const l = await listener(t);
  const beacon = startBeacon({ getInfo: () => info(), targets: ["127.0.0.1"], port: l.port });
  t.after(() => beacon.stop());
  await waitFor(() => l.got.length >= 1, 4000);
  assert.deepEqual(l.got[0].msg, { ct: 1, id: MACHINE.id, name: "STAGE-PC", remote: true, port: 7788, v: "1.1.2" });
  assert.notEqual(l.got[0].rinfo.port, 8761, "the beacon socket never binds 8761");
});

test("startBeacon repeats, reads getInfo every time, and stop() stops it", async t => {
  const l = await listener(t);
  let listening = true;
  const beacon = startBeacon({ getInfo: () => info({ listening }), everyMs: 30, targets: ["127.0.0.1"], port: l.port });
  t.after(() => beacon.stop());
  await waitFor(() => l.got.length >= 2);
  assert.equal(l.got[1].msg.port, 7788);

  listening = false;
  const n = l.got.length;
  await waitFor(() => l.got.length >= n + 2); // one may already have been in flight
  assert.equal("port" in l.got[l.got.length - 1].msg, false);

  beacon.stop();
  beacon.stop(); // idempotent
  await delay(50);
  const after = l.got.length;
  await delay(200);
  assert.equal(l.got.length, after, "nothing is sent after stop()");
});

test("a failing getInfo skips that beacon and the next one still goes out", async t => {
  const l = await listener(t);
  let calls = 0;
  const getInfo = () => {
    if (++calls === 1) throw new Error("not ready");
    return info();
  };
  const beacon = startBeacon({ getInfo, everyMs: 30, targets: ["127.0.0.1"], port: l.port });
  t.after(() => beacon.stop());
  await waitFor(() => l.got.length >= 1);
  assert.equal(l.got[0].msg.ct, 1);
});

test("the beacon carries this run's instance tag", () => {
  const { buildBeacon } = require("../electron/beacon");
  const msg = JSON.parse(buildBeacon({ machine: { id: "x", name: "T", instance: "run1" }, listening: true, port: 7788, version: "1" }).toString());
  require("node:assert/strict").equal(msg.inst, "run1");
});
