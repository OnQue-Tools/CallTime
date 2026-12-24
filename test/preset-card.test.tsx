import { test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PresetCard } from "../src/control/ControlApp";

// The operator's message card must show a Hebrew message the way the stage screen shows it (dir="auto"
// there too), or "עוד 5 דקות!" reads "!עוד 5 דקות" here and the operator "corrects" it.
const preset = { id: "p1", text: "עוד 5 דקות!", color: "red" as const, durationSec: 10 };
const noop = () => {};

test("a Hebrew message card shows its text in the text's own direction", () => {
  const html = renderToStaticMarkup(<PresetCard preset={preset} onChange={noop} onDelete={noop} onTrigger={noop} liveFlash={null} />);
  expect(html).toMatch(/<span dir="auto"[^>]*>עוד 5 דקות!<\/span>/);
});

test("editing a Hebrew message types in the text's own direction", () => {
  const html = renderToStaticMarkup(<PresetCard preset={preset} onChange={noop} onDelete={noop} onTrigger={noop} liveFlash={null} initialEditing />);
  expect(html).toMatch(/<input[^>]*dir="auto"[^>]*value="עוד 5 דקות!"|<input[^>]*value="עוד 5 דקות!"[^>]*dir="auto"/);
});

test("a custom Hebrew message in a show preset types in the text's own direction", async () => {
  const { LineEditor } = await import("../src/control/ShowPresetsSection");
  const line = { flash: { kind: "custom" as const, text: "סיים בבקשה.", color: "red" as const, seconds: 10 } };
  const html = renderToStaticMarkup(<LineEditor line={line} flashOptions={null} onChange={noop} />);
  expect(html).toMatch(/<input[^>]*value="סיים בבקשה\."[^>]*>/);
  expect(html.match(/<input[^>]*value="סיים בבקשה\."[^>]*>/)![0]).toContain('dir="auto"');
});
