import { test } from "node:test";
import assert from "node:assert/strict";
import { flashTarget, flashProgress } from "../src/control/flashView.ts";

const f = (o: any = {}) => ({ id: "t1", presetId: "p1", text: "Wrap up", color: "red", durationSec: 10, triggeredAt: 1000, ...o });

test("flashTarget", () => {
  assert.deepEqual(flashTarget(null, ["p1"]), { kind: "none" });
  assert.deepEqual(flashTarget(f(), ["p0", "p1"]), { kind: "card", presetId: "p1" });
  assert.deepEqual(flashTarget(f({ text: "" }), ["p1"]), { kind: "card", presetId: "p1" }); // a saved message with no text
  assert.deepEqual(flashTarget(f({ presetId: "quick-white", text: "", color: "white" }), ["p1"]), { kind: "quick", color: "white" });
  assert.deepEqual(flashTarget(f({ presetId: "remote-red", text: "" }), []), { kind: "quick", color: "red" });
  assert.deepEqual(flashTarget(f({ presetId: "remote-red" }), ["p1"]), { kind: "row" });      // custom text from Companion
  assert.deepEqual(flashTarget(f({ presetId: undefined }), ["p1"]), { kind: "row" });          // older remote CallTime
  assert.deepEqual(flashTarget(f({ presetId: "gone" }), ["p1"]), { kind: "row" });             // deleted meanwhile
});

test("flashProgress drains from triggeredAt and is clamped", () => {
  assert.equal(flashProgress(f(), 1000), 1);
  assert.equal(flashProgress(f(), 6000), 0.5);   // also: a window opened mid-flash starts part-way
  assert.equal(flashProgress(f(), 11000), 0);
  assert.equal(flashProgress(f(), 99000), 0);
  assert.equal(flashProgress(f(), 0), 1);        // clock a little behind
  assert.equal(flashProgress(f({ triggeredAt: 6000 }), 6000), 1); // fired again: full again
  assert.equal(flashProgress(f({ durationSec: 0 }), 1000), 0);
  assert.equal(flashProgress(f({ durationSec: undefined }), 1000), 0);
});
