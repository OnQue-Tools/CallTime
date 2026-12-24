"use strict";
// This CallTime's id on the network. Event PCs are often cloned from one disk image, which copies the
// saved id too; so the id remembers the computer name it was made on, and a PC that now has a
// different name (each imaged PC gets its own when deployed) makes a fresh id. An id saved before this
// rule (no name recorded) may sit on every PC made from an old image, so it is replaced once too.

const crypto = require("node:crypto");

function resolveMachineId(settings, hostname, newId = () => crypto.randomUUID()) {
  const id = typeof settings.machineId === "string" ? settings.machineId : "";
  const host = typeof settings.machineHost === "string" ? settings.machineHost : "";
  const same = host && host.toLowerCase() === String(hostname).toLowerCase();
  if (id && same) return { id, host, changed: false };
  return { id: newId(), host: hostname, changed: true };
}

// "New machine ID" (Settings, or a controller over the TCP API): for a PC cloned after this version.
function freshMachineId(hostname, newId = () => crypto.randomUUID()) {
  return { id: newId(), host: hostname };
}

module.exports = { resolveMachineId, freshMachineId };
