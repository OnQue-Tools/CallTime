"use strict";
// Discovery beacon for OnQue Room Control. Send-only: every few seconds one small UDP datagram goes to
// port 8761, so a controller can tell "CallTime is running but Remote Control is off / its port is
// blocked" from "this PC is switched off". The socket binds an ephemeral port, never 8761, so it cannot
// clash with a SlideQueue on the same PC. SlideQueue's own discovery (also on 8761) ignores these
// datagrams: they have no "sq" key.

const dgram = require("node:dgram");
const os = require("node:os");

const BEACON_PORT = 8761;

// {"ct":1,"id","name","remote","port"?,"v"}: `remote` = Remote Control switched on in Settings,
// `port` only while the TCP server is actually listening.
function buildBeacon({ machine, remote, listening, port, version }) {
  const msg = { ct: 1, id: String(machine.id), name: String(machine.name ?? ""), remote: !!(remote ?? listening) };
  if (listening) msg.port = port;
  if (machine.instance) msg.inst = String(machine.instance); // this run's tag: tells clones sharing an id apart
  msg.v = String(version ?? "");
  return Buffer.from(JSON.stringify(msg), "utf8");
}

// 255.255.255.255 plus a /24 broadcast per external IPv4 address (Windows sends the global broadcast
// out of one adapter only), like SlideQueue's fleet._broadcast_addresses.
function broadcastAddresses(interfaces = os.networkInterfaces()) {
  const out = ["255.255.255.255"];
  for (const list of Object.values(interfaces)) {
    for (const a of list || []) {
      if ((a.family !== "IPv4" && a.family !== 4) || a.internal) continue;
      if (a.address.startsWith("127.") || a.address.startsWith("169.254.")) continue;
      const b = a.address.split(".").slice(0, 3).join(".") + ".255";
      if (!out.includes(b)) out.push(b);
    }
  }
  return out;
}

// Sends at once, then every `everyMs`. `getInfo()` is read for every beacon; without `targets` the
// broadcast addresses are recomputed every time too (an adapter may come up after launch).
// blocked(): none of the last round's beacons could leave for the local network (EHOSTUNREACH on every
// one). On a Mac that is what a refused Local Network permission looks like (see mac-network.js).
function startBeacon({ getInfo, everyMs = 3000, targets, port = BEACON_PORT, createSocket = () => dgram.createSocket("udp4") }) {
  const sock = createSocket();
  let stopped = false;
  let ready = false;
  let blocked = false;

  function send() {
    if (stopped || !ready) return;
    let buf;
    try { buf = buildBeacon(getInfo()); } catch { return; }
    const hosts = targets ?? broadcastAddresses();
    const round = { left: hosts.length, unreachable: 0 };
    const done = (err) => {
      if (err && err.code === "EHOSTUNREACH") round.unreachable++;
      if (--round.left === 0 && !stopped) blocked = hosts.length > 0 && round.unreachable === hosts.length;
    };
    for (const host of hosts) {
      try { sock.send(buf, port, host, done); } catch (e) { done(e); /* next one in a few seconds */ }
    }
  }

  sock.on("error", () => {}); // a beacon must never take the app down
  sock.bind(0, () => {
    if (stopped) return;
    try { sock.setBroadcast(true); } catch {}
    ready = true;
    send();
  });
  sock.unref();
  const timer = setInterval(send, everyMs);
  timer.unref();

  return {
    blocked: () => blocked,
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      try { sock.close(); } catch {}
    },
  };
}

module.exports = { BEACON_PORT, buildBeacon, broadcastAddresses, startBeacon };
