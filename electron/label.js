"use strict";
// The speaker label under the clock. Kept to one line of at most LABEL_MAX letters ("letters" =
// grapheme clusters, so a Hebrew letter is never separated from its points and an emoji is never
// split), cut with "…". It is also capped at LABEL_MAX_CHARS characters, since one letter could carry
// thousands of combining marks; that keeps every state line far under the TCP line-size limit.

const LABEL_MAX = 80;
const LABEL_MAX_CHARS = 320;
const segmenter = new Intl.Segmenter("he", { granularity: "grapheme" });

function clampLabel(text, max = LABEL_MAX) {
  if (typeof text !== "string") return "";
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean; // fewer code units than the limit: fewer letters too
  const letters = [];
  let size = 0;
  let cut = false;
  for (const { segment } of segmenter.segment(clean)) {
    if (letters.length === max || size + segment.length > LABEL_MAX_CHARS - 1) {
      cut = true;
      break;
    }
    letters.push(segment);
    size += segment.length;
  }
  if (!cut) return clean;
  if (letters.length === max) letters.pop(); // room for the ellipsis
  return letters.join("").trimEnd() + "…";
}

module.exports = { clampLabel, LABEL_MAX, LABEL_MAX_CHARS };
