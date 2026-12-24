import { test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TimerLabel } from "../src/output/TimerLabel";

test("a long label stays on one line on the stage screen, cut with an ellipsis on its own side", () => {
  const html = renderToStaticMarkup(<TimerLabel label={"ד״ר כהן ".repeat(20)} />);
  expect(html).toContain("white-space:nowrap");
  expect(html).toContain("text-overflow:ellipsis");
  expect(html).toContain("overflow:hidden");
});

test("a Hebrew label renders with dir=auto and bidi isolation", () => {
  const html = renderToStaticMarkup(<TimerLabel label="ד״ר כהן" />);
  expect(html).toContain('dir="auto"');
  expect(html).toContain("unicode-bidi:isolate");
  expect(html).toContain("ד״ר כהן");
});
