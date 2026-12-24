"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { clampLabel, LABEL_MAX, LABEL_MAX_CHARS } = require("../electron/label");
const { buildRemoteState } = require("../electron/remote-state");

const graphemes = (s) => [...new Intl.Segmenter("he", { granularity: "grapheme" }).segment(s)].map((g) => g.segment);

test("the label limit is 80 letters", () => {
  assert.equal(LABEL_MAX, 80);
});

test("a short Hebrew name is unchanged", () => {
  assert.equal(clampLabel("ד״ר כהן"), "ד״ר כהן");
});

test("a long pointed Hebrew name is cut between letters, never between a letter and its points", () => {
  const word = "שָׁלוֹם ";
  const long = word.repeat(40);
  const out = clampLabel(long);
  assert.ok(out.endsWith("…"));
  const kept = out.slice(0, -1);
  assert.ok(graphemes(out).length <= LABEL_MAX, `${graphemes(out).length} letters`);
  assert.ok(long.startsWith(kept), "the kept part is the start of the name");
  // the cut is at a letter boundary: the original's letters start exactly where the kept part ends
  const boundaries = new Set([0]);
  let at = 0;
  for (const g of graphemes(long)) boundaries.add((at += g.length));
  assert.ok(boundaries.has(kept.length), "cut inside a letter");
  assert.ok(!/\s$/.test(kept), "no space before the ellipsis");
});

test("line breaks and tabs become single spaces; non-text becomes empty", () => {
  assert.equal(clampLabel("ד״ר\nכהן\t "), "ד״ר כהן");
  assert.equal(clampLabel(undefined), "");
  assert.equal(clampLabel(42), "");
});

test("an emoji sequence is never split", () => {
  const family = "👩‍👩‍👧‍👦";
  const out = clampLabel("א".repeat(78) + family.repeat(3)); // 81 letters
  assert.equal(out, "א".repeat(78) + family + "…");
});

test("the state line never carries more than the limit", () => {
  const s = buildRemoteState({
    timerState: { phase: "running", durationMs: 1, remainingMs: 1, overtimeMs: 0, label: "א".repeat(70000) },
    currentFlash: null,
    blackout: false,
    settings: { presets: [], quickPresets: [], overtimeEnabled: true },
    machine: { id: "x", name: "y" },
  });
  assert.ok(graphemes(s.timer.label).length <= LABEL_MAX);
});

test("a label is also capped in size: one letter with thousands of points can't flood the line", () => {
  const out = clampLabel("א" + "ָ".repeat(70000) + " כהן");
  assert.ok(out.length <= LABEL_MAX_CHARS, `${out.length} characters`);
});
