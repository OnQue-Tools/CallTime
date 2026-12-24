"use strict";
// The first start after an update drops what Chromium cached for the version before (1.4.2): cached pages,
// their compiled scripts, shaders, service workers. A window that loads a new version's page with an old
// version's cached pieces can come up blank. Only caches go: the settings (calltime-settings.json), and
// whatever the windows themselves keep, are never touched.
//
// The mark is the version that last started, kept next to the caches themselves. No mark means a version
// from before 1.4.2 ran here (or nothing did): the caches go then too. Clearing never stops the app from
// starting: a cache that cannot be dropped, or does not answer in time, is tried again at the next start.
const fs = require("node:fs");
const path = require("node:path");

const MARK = "last-run-version";
const STORAGES = ["shadercache", "cachestorage", "serviceworkers"];

function within(promise, ms) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

async function freshCaches({ dir, version, session, timeoutMs = 4000, log = console.warn }) {
  const file = path.join(dir, MARK);
  let last = null;
  try { last = fs.readFileSync(file, "utf8").trim() || null; } catch { /* no mark yet */ }
  if (last === version) return { cleared: false, from: last };
  try {
    await within(Promise.all([
      Promise.resolve().then(() => session.clearCache()),
      Promise.resolve().then(() => session.clearCodeCaches({})),
      Promise.resolve().then(() => session.clearStorageData({ storages: STORAGES })),
    ]), timeoutMs);
  } catch (err) {
    const error = String((err && err.message) || err);
    log(`[caches] not cleared after the update (${error}); tried again at the next start`);
    return { cleared: false, from: last, error };
  }
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, `${version}\n`);
  } catch (err) {
    log(`[caches] cleared, but the mark could not be written (${(err && err.message) || err})`);
  }
  return { cleared: true, from: last };
}

module.exports = { freshCaches, MARK, STORAGES };
