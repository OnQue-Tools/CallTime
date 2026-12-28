// The Local Network permission on a Mac (macOS 15 and newer, Apple TN3179): outgoing connections and
// broadcasts to the local network need the person's yes; incoming connections do not. So without it
// Room Control cannot find this Mac (no beacon) and CallTime cannot control other CallTime computers,
// while Companion connecting in keeps working. The app says so, and where to allow it.
const test = require("node:test");
const assert = require("node:assert/strict");
const { gatesLocalNetwork, withBlockedHint, BLOCKED_HINT } = require("../electron/mac-network");
const { describeError } = require("../electron/remote-client");
const { startBeacon } = require("../electron/beacon");

const delay = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(predicate, ms = 2000) {
  const end = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > end) throw new Error(`waitFor: condition not met within ${ms} ms`);
    await delay(5);
  }
}

test("macOS 15 and newer ask about the local network; older Macs, Windows and Linux do not", () => {
  assert.equal(gatesLocalNetwork("darwin", "24.0.0"), true);   // macOS 15
  assert.equal(gatesLocalNetwork("darwin", "25.1.0"), true);   // macOS 26
  assert.equal(gatesLocalNetwork("darwin", "23.6.0"), false);  // macOS 14
  assert.equal(gatesLocalNetwork("darwin", ""), false);
  assert.equal(gatesLocalNetwork("darwin", undefined), false);
  assert.equal(gatesLocalNetwork("win32", "10.0.26100"), false);
  assert.equal(gatesLocalNetwork("linux", "6.8.0"), false);
});

test("the hint says where to allow it", () => {
  assert.match(BLOCKED_HINT, /macOS/);
  assert.match(BLOCKED_HINT, /System Settings > Privacy & Security > Local Network/);
});

test("only a host that cannot be reached, on a Mac that asks, gets the hint", () => {
  assert.equal(withBlockedHint("Host unreachable", "EHOSTUNREACH", true), `Host unreachable. ${BLOCKED_HINT}`);
  assert.equal(withBlockedHint("Host unreachable", "EHOSTUNREACH", false), "Host unreachable");
  assert.equal(withBlockedHint("Connection refused", "ECONNREFUSED", true), "Connection refused");
  assert.equal(withBlockedHint("Connection timed out", "ETIMEDOUT", true), "Connection timed out");
});

test("a remote machine's error carries the hint on such a Mac, and stays as it was elsewhere", () => {
  const err = Object.assign(new Error("connect EHOSTUNREACH 192.168.1.20:7788"), { code: "EHOSTUNREACH" });
  assert.equal(describeError(err, true), `Host unreachable. ${BLOCKED_HINT}`);
  assert.equal(describeError(err, false), "Host unreachable");
  assert.equal(describeError(Object.assign(new Error("x"), { code: "ECONNREFUSED" }), true), "Connection refused");
});

// A socket that never reaches the network: every send ends the way `outcome(host)` says.
function fakeSocket(outcome) {
  return {
    on() {}, unref() {}, setBroadcast() {}, close() {},
    bind(_port, cb) { setImmediate(cb); },
    send(_buf, _port, host, cb) { setImmediate(() => cb(outcome(host))); },
  };
}
const unreachable = () => Object.assign(new Error("send EHOSTUNREACH"), { code: "EHOSTUNREACH" });
const info = () => ({ machine: { id: "m1", name: "STAGE-MAC" }, remote: true, listening: true, port: 7788, version: "1.4.3" });

test("the beacon knows when none of its sends could leave for the local network", async t => {
  const beacon = startBeacon({ getInfo: info, everyMs: 20, targets: ["255.255.255.255", "192.168.1.255"], createSocket: () => fakeSocket(unreachable) });
  t.after(() => beacon.stop());
  assert.equal(beacon.blocked(), false); // nothing sent yet
  await waitFor(() => beacon.blocked());
});

test("one beacon that gets out is enough: not blocked", async t => {
  let rounds = 0;
  const beacon = startBeacon({
    getInfo: info, everyMs: 20, targets: ["255.255.255.255", "192.168.1.255"],
    createSocket: () => fakeSocket(host => { if (host === "192.168.1.255") { rounds++; return null; } return unreachable(); }),
  });
  t.after(() => beacon.stop());
  await waitFor(() => rounds >= 3);
  assert.equal(beacon.blocked(), false);
});

test("a beacon that fails for another reason is not called blocked", async t => {
  let rounds = 0;
  const beacon = startBeacon({
    getInfo: info, everyMs: 20, targets: ["255.255.255.255"],
    createSocket: () => fakeSocket(() => { rounds++; return Object.assign(new Error("send ENETDOWN"), { code: "ENETDOWN" }); }),
  });
  t.after(() => beacon.stop());
  await waitFor(() => rounds >= 3);
  assert.equal(beacon.blocked(), false);
});

test("blocked clears as soon as a beacon gets out again", async t => {
  let allow = false;
  const beacon = startBeacon({ getInfo: info, everyMs: 20, targets: ["255.255.255.255"], createSocket: () => fakeSocket(() => (allow ? null : unreachable())) });
  t.after(() => beacon.stop());
  await waitFor(() => beacon.blocked());
  allow = true;
  await waitFor(() => !beacon.blocked());
});

test("the macOS prompt says what the access is for and what does not work without it", () => {
  const pkg = JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "package.json"), "utf8"));
  const text = pkg.build.mac.extendInfo.NSLocalNetworkUsageDescription;
  assert.match(text, /local network/);
  assert.match(text, /OnQue Room Control and NDI receivers can find this Mac/);
  assert.match(text, /control other CallTime computers/);
  assert.match(text, /Without it/);
  assert.match(text, /rest of CallTime/);
});

test("the note in Settings names NDI among what needs the local network", () => {
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "shared", "i18n.ts"), "utf8");
  const notes = src.split(/\r?\n/).filter((l) => l.startsWith('  "remote.macNetwork":'));
  assert.equal(notes.length, 8);
  for (const line of notes) assert.match(line, /NDI/);
});
