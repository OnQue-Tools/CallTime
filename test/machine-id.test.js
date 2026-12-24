"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveMachineId } = require("../electron/machine-id");

let n = 0;
const newId = () => `new-${++n}`;

test("first launch: a new id, made on this computer", () => {
  assert.deepEqual(resolveMachineId({}, "STAGE-L", newId), { id: "new-1", host: "STAGE-L", changed: true });
});

test("same computer: the id stays", () => {
  assert.deepEqual(resolveMachineId({ machineId: "abc", machineHost: "STAGE-L" }, "stage-l", newId), { id: "abc", host: "STAGE-L", changed: false });
});

test("an id from before this rule (maybe copied to every PC of an old image) is replaced once", () => {
  const r = resolveMachineId({ machineId: "abc" }, "STAGE-L", newId);
  assert.notEqual(r.id, "abc");
  assert.deepEqual({ host: r.host, changed: r.changed }, { host: "STAGE-L", changed: true });
});

test("an imaged PC with its own computer name gets its own id", () => {
  const r = resolveMachineId({ machineId: "abc", machineHost: "IMAGE-MASTER" }, "HALL-B-TIMER", newId);
  assert.notEqual(r.id, "abc");
  assert.deepEqual({ host: r.host, changed: r.changed }, { host: "HALL-B-TIMER", changed: true });
});

test("New machine ID: a fresh id, recorded for this computer", () => {
  const { freshMachineId } = require("../electron/machine-id");
  assert.deepEqual(freshMachineId("HALL-B-TIMER", () => "brand-new"), { id: "brand-new", host: "HALL-B-TIMER" });
});
