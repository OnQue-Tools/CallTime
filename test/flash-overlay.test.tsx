import { test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { FlashOverlay } from "../src/output/OutputApp";

const flash = (text: string) => ({ id: "f1", text, color: "red" as const, durationSec: 10, triggeredAt: Date.now() });

test("a Hebrew flash message on the stage screen takes its direction from its own text", () => {
  // Without it the page is left-to-right: "עוד 5 דקות!" shows its "!" at the start of the sentence
  // and "5 דקות" reads "דקות 5".
  const html = renderToStaticMarkup(<FlashOverlay flash={flash("עוד 5 דקות!")} />);
  expect(html).toMatch(/<div dir="auto"[^>]*>עוד 5 דקות!<\/div>/);
});

test("a quick flash (no text) has no text block", () => {
  const html = renderToStaticMarkup(<FlashOverlay flash={flash("")} />);
  expect(html).not.toContain('dir="auto"');
});
