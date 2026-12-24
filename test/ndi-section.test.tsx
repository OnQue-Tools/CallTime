// Settings › NDI output: the switch, the frame rate, and one line that says what is going out and who takes it.
import { test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NdiSection, ndiLine } from "../src/control/NdiSection";
import { I18nCtx } from "../src/control/ui";
import { translations } from "../shared/i18n";
import type { NdiStatus } from "../shared/types";

const en = (k: string) => translations.en[k] ?? k;
const he = (k: string) => translations.he[k] ?? k;
const base: NdiStatus = { on: false, sending: false, name: "CallTime", source: "HALL-A (CallTime)", width: 1920, height: 1080, fps: 25, receivers: 0, error: null };

function html(settings: object, status: NdiStatus | null, tr = en) {
  return renderToStaticMarkup(
    <I18nCtx.Provider value={tr}>
      <NdiSection settings={settings as any} status={status} onSave={() => {}} />
    </I18nCtx.Provider>,
  );
}

test("off: the switch, what it does, and that nothing is going out", () => {
  const out = html({}, base);
  expect(out).toContain(translations.en["section.ndi"]);
  expect(out).toContain(translations.en["ndi.enable.title"]);
  expect(out).toContain(translations.en["ndi.off"]);
  expect(out).toContain('aria-checked="false"');
  expect(out).not.toContain("HALL-A");
});

test("on: the name to look for in the mixer, the picture size and frame rate, and who is receiving", () => {
  const on = { ...base, on: true, sending: true };
  expect(ndiLine(on, en)).toBe("Sending as HALL-A (CallTime)  ·  1920×1080  ·  25 fps  ·  nobody is receiving yet");
  expect(ndiLine({ ...on, receivers: 1 }, en)).toBe("Sending as HALL-A (CallTime)  ·  1920×1080  ·  25 fps  ·  1 receiving");
  expect(ndiLine({ ...on, receivers: 3, fps: 50 }, en)).toBe("Sending as HALL-A (CallTime)  ·  1920×1080  ·  50 fps  ·  3 receiving");
  const out = html({ ndiEnabled: true }, on);
  expect(out).toContain("Sending as HALL-A (CallTime)");
  expect(out).toContain('aria-checked="true"');
});

test("NDI can't start: the reason is shown", () => {
  const broken = { ...base, on: true, sending: false, error: "The NDI runtime is missing" };
  expect(ndiLine(broken, en)).toBe("NDI can't start: The NDI runtime is missing");
  expect(html({ ndiEnabled: true }, broken)).toContain("The NDI runtime is missing");
});

test("a frame that failed while sending shows next to what is going out", () => {
  const hiccup = { ...base, on: true, sending: true, error: "send failed" };
  expect(ndiLine(hiccup, en)).toContain("Sending as HALL-A (CallTime)");
  expect(ndiLine(hiccup, en)).toContain("send failed");
});

test("before the first answer from the app: just the setting, no made-up status", () => {
  expect(ndiLine(null, en)).toBe("");
  expect(html({ ndiEnabled: true }, null)).toContain('aria-checked="true"');
});

test("the four frame rates, with the saved one chosen (25 when nothing is saved)", () => {
  const out = html({ ndiEnabled: true, ndiFps: 50 }, base);
  for (const fps of [25, 30, 50, 60]) expect(out).toContain(`>${fps}</option>`);
  expect(out).toMatch(/<option value="50" selected="">50<\/option>/);
  expect(html({}, base)).toMatch(/<option value="25" selected="">25<\/option>/);
});

test("the NDI trademark line and where to get NDI tools are always there", () => {
  const out = html({}, base);
  expect(out).toContain("NDI®");
  expect(out).toContain("ndi.video");
});

test("in Hebrew the words are Hebrew and the source name stays as it is", () => {
  const on = { ...base, on: true, sending: true, receivers: 2 };
  const line = ndiLine(on, he);
  expect(line).toContain("HALL-A (CallTime)");
  expect(line).toContain("1920×1080");
  expect(line).not.toContain("Sending");
  expect(line).not.toContain("receiving");
  expect(html({}, base, he)).toContain(translations.he["ndi.enable.title"]);
  expect(translations.he["ndi.enable.title"]).not.toBe(translations.en["ndi.enable.title"]);
});
