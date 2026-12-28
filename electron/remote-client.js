"use strict";
// TCP client for one remote CallTime (its newline-delimited JSON API on port 7788).
// Live-show rule: a command either arrives now or is reported as not delivered — it never arrives
// late. Every command has a reply deadline; on a missed deadline or a dead link the socket is reset
// (discarding anything still buffered) and we reconnect. Commands are never queued or retried.

const net = require("node:net");
const { EventEmitter } = require("node:events");
const os = require("node:os");
const { createLineReader } = require("./remote-protocol");
const { gatesLocalNetwork, withBlockedHint } = require("./mac-network");

// A Mac that asks about the local network: an unreachable host may be macOS saying no (mac-network.js).
const GATED = gatesLocalNetwork(process.platform, os.release());

const PING_LINE = JSON.stringify({ cmd: "status" }) + "\n";

const ERROR_TEXT = {
  ECONNREFUSED: "Connection refused",
  ECONNRESET: "Connection reset",
  ETIMEDOUT: "Connection timed out",
  EHOSTUNREACH: "Host unreachable",
  ENETUNREACH: "Network unreachable",
  ENOTFOUND: "Host not found",
  EAI_AGAIN: "Host not found",
};

function describeError(err, gated = GATED) {
  const text = (err && ERROR_TEXT[err.code]) || (err && err.message) || "Connection error";
  return withBlockedHint(text, err && err.code, gated);
}

function isObject(msg) {
  return msg !== null && typeof msg === "object" && !Array.isArray(msg);
}

// Close so nothing still in the send buffer can reach the peer later. resetAndDestroy() sends a RST
// and drops the buffer, but while the TCP connect is still in progress it only resets once the
// connection completes — so an attempt in progress is aborted with destroy(). Nothing has been
// written at that point, so there is nothing to discard.
function abortSocket(sock) {
  if (!sock || sock.destroyed) return;
  if (sock.connecting) sock.destroy();
  else sock.resetAndDestroy();
}

class RemoteClient extends EventEmitter {
  constructor({ host, port, pingMs = 2000, staleMs = 5000, replyTimeoutMs = 1000, backoffMinMs = 1000, backoffMaxMs = 5000, connectTimeoutMs = 3000 }) {
    super();
    this.host = host;
    this.port = port;
    this._opt = { pingMs, staleMs, replyTimeoutMs, backoffMinMs, backoffMaxMs, connectTimeoutMs };
    this._status = "offline";
    this._error = null;
    this._lastState = null;
    this._running = false;
    this._sock = null;
    this._pending = []; // one entry per command written, in write order: { group, timer }
    this._backoffMs = backoffMinMs;
    this._retryTimer = null;
    this._connectTimer = null;
    this._pingTimer = null;
    this._staleTimer = null;
  }

  get status() { return this._status; }
  get error() { return this._error; }
  get lastState() { return this._lastState; }

  start() {
    if (this._running) return;
    this._running = true;
    this._backoffMs = this._opt.backoffMinMs;
    this._setStatus("connecting", null);
    this._connect();
  }

  // Closes the link and stops reconnecting. Silent: no events are emitted from here on.
  stop() {
    this._running = false;
    clearTimeout(this._retryTimer);
    this._retryTimer = null;
    const sock = this._sock;
    this._sock = null;
    this._clearLinkTimers();
    this._settlePending("lost", "Disconnected");
    abortSocket(sock);
    this._status = "offline";
    this._error = null;
  }

  send(commands) {
    if (this._status !== "connected" || !this._sock) {
      return Promise.resolve({ ok: false, reason: "offline", message: this._error || "Not connected" });
    }
    if (!commands.length) return Promise.resolve({ ok: true });
    const payload = commands.map(c => JSON.stringify(c) + "\n").join("");
    return new Promise(resolve => {
      const group = { remaining: commands.length, error: null, done: false, settle: null };
      group.settle = result => {
        if (group.done) return;
        group.done = true;
        resolve(result);
      };
      for (let i = 0; i < commands.length; i++) {
        const timer = setTimeout(() => this._onReplyTimeout(), this._opt.replyTimeoutMs);
        this._pending.push({ group, timer });
      }
      this._sock.write(payload);
    });
  }

  _connect() {
    const sock = new net.Socket();
    this._sock = sock;
    let sockError = null;
    const read = createLineReader(msg => this._onMessage(sock, msg));
    sock.setEncoding("utf8");
    sock.on("connect", () => {
      sock.setNoDelay(true);
      sock.setKeepAlive(true, 5000);
    });
    sock.on("data", chunk => { if (sock === this._sock) read(chunk); });
    sock.on("error", err => { sockError = err; });
    sock.on("close", () => {
      if (sock === this._sock) this._drop(sockError ? describeError(sockError) : "Connection closed");
    });
    // Covers both the TCP connect and the wait for the first state line.
    this._connectTimer = setTimeout(() => {
      this._drop(sock.connecting ? "Connection timed out" : "No CallTime answering");
    }, this._opt.connectTimeoutMs);
    try {
      sock.connect(this.port, this.host);
    } catch (err) {
      this._drop(describeError(err));
    }
  }

  _onMessage(sock, msg) {
    if (sock !== this._sock || !isObject(msg)) return;
    // A state line without a timer object is unusable: ignore it, so it never counts as connected.
    if (msg.type === "state" && !isObject(msg.timer)) return;
    if (this._staleTimer) this._staleTimer.refresh();
    if (msg.type === "state") {
      this._lastState = msg;
      if (this._status !== "connected") this._onConnected();
      this._emitSafe("state", msg);
    } else if (msg.type === "ok" || msg.type === "error") {
      const entry = this._pending.shift();
      if (!entry) return;
      clearTimeout(entry.timer);
      const group = entry.group;
      if (msg.type === "error" && group.error === null) group.error = String(msg.message || "Error");
      if (--group.remaining === 0) {
        group.settle(group.error === null ? { ok: true } : { ok: false, reason: "error", message: group.error });
      }
    }
  }

  _onConnected() {
    clearTimeout(this._connectTimer);
    this._connectTimer = null;
    this._backoffMs = this._opt.backoffMinMs;
    this._pingTimer = setInterval(() => {
      if (this._sock && this._status === "connected") this._sock.write(PING_LINE);
    }, this._opt.pingMs);
    this._staleTimer = setTimeout(() => this._onStale(), this._opt.staleMs);
    this._setStatus("connected", null);
  }

  _onStale() {
    // A command in flight has its own, shorter deadline; let that report it as a timeout.
    if (this._pending.length) { this._staleTimer.refresh(); return; }
    this._drop(`No response for ${this._opt.staleMs / 1000} s`);
  }

  _onReplyTimeout() {
    const message = `No reply within ${this._opt.replyTimeoutMs / 1000} s`;
    this._drop(message, "timeout", message);
  }

  // Ends the current link: resolve what is pending, reset the socket, go offline, retry later.
  _drop(error, pendingReason = "lost", pendingMessage = error) {
    const sock = this._sock;
    this._sock = null;
    this._clearLinkTimers();
    this._settlePending(pendingReason, pendingMessage);
    abortSocket(sock);
    this._setStatus("offline", error);
    this._scheduleReconnect();
  }

  _settlePending(reason, message) {
    const pending = this._pending;
    this._pending = [];
    for (const entry of pending) clearTimeout(entry.timer);
    for (const entry of pending) entry.group.settle({ ok: false, reason, message });
  }

  _scheduleReconnect() {
    if (!this._running) return;
    const delay = this._backoffMs;
    this._backoffMs = Math.min(this._backoffMs * 2, this._opt.backoffMaxMs);
    this._retryTimer = setTimeout(() => {
      this._retryTimer = null;
      this._connect();
    }, delay);
  }

  _clearLinkTimers() {
    clearTimeout(this._connectTimer);
    clearInterval(this._pingTimer);
    clearTimeout(this._staleTimer);
    this._connectTimer = this._pingTimer = this._staleTimer = null;
  }

  // Status stays "offline" (with the latest reason) while reconnecting after a failure, so the
  // UI does not flicker between offline and connecting on every retry.
  _setStatus(status, error) {
    if (status === this._status && error === this._error) return;
    this._status = status;
    this._error = error;
    this._emitSafe("status", status, error);
  }

  // A bug in a listener must not kill the line reader or the link, nor stop later listeners.
  _emitSafe(event, ...args) {
    for (const listener of this.rawListeners(event)) {
      try { listener.apply(this, args); } catch { /* ignored on purpose */ }
    }
  }
}

function probeCallTime(host, port, timeoutMs = 2000) {
  return new Promise(resolve => {
    const sock = new net.Socket();
    let done = false;
    const finish = result => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      finish({ ok: false, message: sock.connecting ? "Connection timed out" : "No CallTime answering" });
      abortSocket(sock);
    }, timeoutMs);
    sock.setEncoding("utf8");
    sock.on("error", err => finish({ ok: false, message: describeError(err) }));
    sock.on("close", () => finish({ ok: false, message: "Connection closed" }));
    sock.on("data", createLineReader(msg => {
      if (done || !isObject(msg) || msg.type !== "state") return;
      finish({ ok: true });
      sock.end();
    }));
    try {
      sock.connect(port, host);
    } catch (err) {
      finish({ ok: false, message: describeError(err) });
      abortSocket(sock);
    }
  });
}

module.exports = { RemoteClient, probeCallTime, describeError };
