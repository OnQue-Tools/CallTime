"use strict";
// The first start after an update drops what Chromium cached for the old version (1.4.2): cached pages,
// their compiled scripts, shaders. Never the settings (calltime-settings.json), never what the windows keep.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { freshCaches, MARK } = require("../electron/fresh-caches");

function fakeSession(over = {}) {
  const calls = [];
  return {
    calls,
    clearCache: over.clearCache || (async () => { calls.push(["clearCache"]); }),
    clearCodeCaches: over.clearCodeCaches || (async (o) => { calls.push(["clearCodeCaches", o]); }),
    clearStorageData: over.clearStorageData || (async (o) => { calls.push(["clearStorageData", o]); }),
  };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ct-caches-"));
const quiet = () => {};
const mark = (dir) => fs.readFileSync(path.join(dir, MARK), "utf8").trim();

test("updated from a version that kept no mark: every cache is dropped, settings and storage are not", async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "calltime-settings.json"), '{"presets":[1]}');
  const s = fakeSession();
  const res = await freshCaches({ dir, version: "1.4.2", session: s, log: quiet });
  assert.equal(res.cleared, true);
  assert.deepEqual(s.calls.map((c) => c[0]).sort(), ["clearCache", "clearCodeCaches", "clearStorageData"]);
  const storages = s.calls.find((c) => c[0] === "clearStorageData")[1].storages;
  for (const gone of ["shadercache", "cachestorage", "serviceworkers"]) assert.ok(storages.includes(gone), gone);
  for (const kept of ["localstorage", "cookies", "indexdb", "filesystem", "websql"]) assert.ok(!storages.includes(kept), kept);
  assert.equal(mark(dir), "1.4.2");
  assert.equal(fs.readFileSync(path.join(dir, "calltime-settings.json"), "utf8"), '{"presets":[1]}');
});

test("the same version again: nothing is dropped", async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, MARK), "1.4.2\n");
  const s = fakeSession();
  assert.equal((await freshCaches({ dir, version: "1.4.2", session: s, log: quiet })).cleared, false);
  assert.deepEqual(s.calls, []);
});

test("another version: dropped once, then not again", async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, MARK), "1.4.1\n");
  const s = fakeSession();
  assert.equal((await freshCaches({ dir, version: "1.4.2", session: s, log: quiet })).cleared, true);
  assert.equal(mark(dir), "1.4.2");
  const n = s.calls.length;
  assert.equal((await freshCaches({ dir, version: "1.4.2", session: s, log: quiet })).cleared, false);
  assert.equal(s.calls.length, n);
});

test("a cache that cannot be dropped never stops the start, and is tried again next time", async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, MARK), "1.4.1\n");
  const s = fakeSession({ clearCache: async () => { throw new Error("disk says no"); } });
  const res = await freshCaches({ dir, version: "1.4.2", session: s, log: quiet });
  assert.equal(res.cleared, false);
  assert.match(res.error, /disk says no/);
  assert.equal(mark(dir), "1.4.1");
});

test("a cache that never answers: the app starts anyway after a short wait", async () => {
  const dir = tmp();
  const s = fakeSession({ clearCodeCaches: () => new Promise(() => {}) });
  const t0 = Date.now();
  const res = await freshCaches({ dir, version: "1.4.2", session: s, timeoutMs: 150, log: quiet });
  assert.ok(Date.now() - t0 < 2000);
  assert.equal(res.cleared, false);
  assert.equal(fs.existsSync(path.join(dir, MARK)), false);
});

test("the app drops the caches before it opens its window", () => {
  const main = fs.readFileSync(path.join(__dirname, "..", "electron", "main.js"), "utf8");
  const ready = main.slice(main.indexOf("app.whenReady()"));
  assert.ok(ready.indexOf("freshCaches(") > -1, "called at start");
  assert.ok(ready.indexOf("freshCaches(") < ready.indexOf("createControlWindow()"), "before the window");
  assert.match(ready, /app\.getVersion\(\)/);
});
