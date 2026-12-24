import { test } from "node:test";
import assert from "node:assert/strict";
import { removeMachine, moveItem, isLineEmpty, normalizeLine } from "../src/control/settingsOps.ts";

const m = (id: string) => ({ id, name: id, host: "1.2.3.4", port: 7788 });

test("removeMachine drops the machine and its preset lines", () => {
  const s: any = {
    remoteMachines: [m("a"), m("b")],
    showPresets: [{ id: "p", name: "P", lines: { local: { blackout: "on" }, a: { timer: "start" }, b: { timer: "pause" } } }],
  };
  const snap = JSON.stringify(s);
  const r: any = removeMachine(s, "a");
  assert.deepEqual(r.remoteMachines.map((x: any) => x.id), ["b"]);
  assert.deepEqual(Object.keys(r.showPresets[0].lines), ["local", "b"]);
  assert.equal(JSON.stringify(s), snap);
});

test("moveItem moves within bounds", () => {
  assert.deepEqual(moveItem([1, 2, 3], 0, -1), [1, 2, 3]);
  assert.deepEqual(moveItem([1, 2, 3], 0, 1), [2, 1, 3]);
});

test("isLineEmpty", () => {
  assert.equal(isLineEmpty(undefined), true);
  assert.equal(isLineEmpty({}), true);
  assert.equal(isLineEmpty({ blackout: "on" }), false);
});

test("normalizeLine clamps and drops", () => {
  const f = (seconds: number, text = "x") => (normalizeLine({ flash: { kind: "custom", text, color: "white", seconds } }).flash as any);
  assert.equal(f(0).seconds, 1);
  assert.equal(f(900).seconds, 600);
  assert.equal(f(2.6).seconds, 3);
  assert.equal(f(5, "a".repeat(250)).text.length, 200);
  assert.equal(normalizeLine({ time: { mode: "set", ms: 400 } }).time, undefined);
  assert.equal(normalizeLine({ time: { mode: "adjust", ms: 0 } }).time, undefined);
  assert.equal(normalizeLine({ time: { mode: "set", ms: 90400 } }).time!.ms, 90000);
});
