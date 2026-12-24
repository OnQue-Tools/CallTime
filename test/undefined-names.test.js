"use strict";
// The Electron files (main.js and friends) never load in the unit tests, so a name used without its
// require would only fail inside the running app. TypeScript's checker finds those ("Cannot find
// name ..."; TS2304, or TS2552 when it can suggest a near name). A canary file proves the check ran.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");

function undefinedNames(files) {
  const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc");
  const r = spawnSync(process.execPath, [tsc, "--allowJs", "--checkJs", "--noEmit", "--skipLibCheck", "--target", "es2022", "--module", "commonjs", "--types", "node", ...files], { cwd: root, encoding: "utf8" });
  assert.ok(r.status !== null && !r.error, "tsc did not run");
  return (r.stdout + r.stderr).split(/\r?\n/).filter((l) => /Cannot find name/.test(l));
}

test("the check itself works: a name defined nowhere is reported", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ct-canary-"));
  const canary = path.join(dir, "canary.js");
  fs.writeFileSync(canary, "const clampLabel = (s) => s;\nconst x = clampLabels('a') + clampLabel('b') + neverDefined;\nmodule.exports = { x };\n");
  assert.equal(undefinedNames([canary]).length, 2);
});

test("every name used in the Electron files is defined", () => {
  const files = fs.readdirSync(path.join(root, "electron")).filter((f) => f.endsWith(".js")).map((f) => path.join("electron", f));
  assert.ok(files.length >= 6, "electron files found");
  assert.deepEqual(undefinedNames(files), []);
});
