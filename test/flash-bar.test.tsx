import { test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { FlashBar } from "../src/control/FlashBar";

const flash = (o: object = {}) => ({ id: "t1", presetId: "p1", text: "Wrap up", color: "red" as const, durationSec: 10, triggeredAt: Date.now(), ...o });

test("a flash half-way through draws a half-full bar in the flash's colour", () => {
  const html = renderToStaticMarkup(<FlashBar flash={flash({ triggeredAt: Date.now() - 5000 })} />);
  const width = Number(/width:([\d.]+)%/.exec(html)?.[1]);
  expect(width).toBeGreaterThan(48);
  expect(width).toBeLessThanOrEqual(50);
  expect(html).toContain("background:#e74c3c");
  expect(html).toContain("pointer-events:none");
});

test("a white flash draws a white bar", () => {
  const html = renderToStaticMarkup(<FlashBar flash={flash({ color: "white" })} />);
  expect(html).toContain("background:rgba(255,255,255,0.85)");
});

test("a flash whose time is up draws nothing", () => {
  expect(renderToStaticMarkup(<FlashBar flash={flash({ triggeredAt: Date.now() - 10_001 })} />)).toBe("");
});
