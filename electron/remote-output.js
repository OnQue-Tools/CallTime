"use strict";
// The stage output over the remote API (port 7788): the displays this PC has, opening the output full-screen
// on one or closing it, and the output's settings. Pure (no electron): main.js passes Electron's displays in
// and acts on what these return; a bad request throws with a message the remote shows.

function listDisplays(displays, primaryId) {
  return displays.map((d, i) => ({
    id: d.id,
    label: d.label || (d.id === primaryId ? "Primary Display" : `Display ${i + 1}`),
    primary: d.id === primaryId,
    width: d.bounds ? d.bounds.width : 0,
    height: d.bounds ? d.bounds.height : 0,
  }));
}

// {cmd:"output", action:"open", display:<id>|"primary"} → {action:"open", displayId}; {action:"close"}.
function parseOutputCommand(msg, displays, primaryId) {
  const action = String(msg.action ?? "").toLowerCase();
  if (action === "close") return { action: "close" };
  if (action !== "open") throw new Error("output needs action open or close");
  if (msg.display === undefined || msg.display === null || msg.display === "") throw new Error("output open needs a display (its id, or \"primary\")");
  const want = msg.display === "primary" ? primaryId : Number(msg.display);
  const found = displays.find((d) => d.id === want);
  if (!found) throw new Error(`No such display: ${msg.display}`);
  return { action: "open", displayId: found.id };
}

// {outputBg?: "#rrggbb", showClock?: bool, overtimeEnabled?: bool} → the settings to change.
function parseOutputSettings(msg) {
  const out = {};
  if (msg.outputBg !== undefined) {
    if (typeof msg.outputBg !== "string" || !/^#[0-9a-f]{6}$/i.test(msg.outputBg)) throw new Error("outputBg must be a colour like #000000");
    out.outputBg = msg.outputBg.toLowerCase();
  }
  for (const key of ["showClock", "overtimeEnabled"]) {
    if (msg[key] === undefined) continue;
    if (typeof msg[key] !== "boolean") throw new Error(`${key} must be true or false`);
    out[key] = msg[key];
  }
  if (!Object.keys(out).length) throw new Error("Nothing to change: give outputBg, showClock or overtimeEnabled");
  return out;
}

module.exports = { listDisplays, parseOutputCommand, parseOutputSettings };
