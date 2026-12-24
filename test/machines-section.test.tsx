import { test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MachinesSection } from "../src/control/MachinesSection";
import { I18nCtx } from "../src/control/ui";
import { translations } from "../shared/i18n";

const settings = { remoteMachines: [], machineId: "0f3c9a2e-1111-2222-3333-444455556666" } as any;

test("Settings shows this PC's machine ID and a New machine ID button", () => {
  const tr = (k: string) => translations.en[k] ?? k;
  const html = renderToStaticMarkup(
    <I18nCtx.Provider value={tr}>
      <MachinesSection settings={settings} onSave={() => {}} />
    </I18nCtx.Provider>,
  );
  expect(html).toContain(translations.en["machines.newId"]);
  expect(html).toContain(translations.en["machines.thisId"].replace(/'/g, "&#x27;"));
  expect(html).toContain("0f3c9a2e");
});

test("the button text is translated (Hebrew)", () => {
  const tr = (k: string) => translations.he[k] ?? k;
  const html = renderToStaticMarkup(
    <I18nCtx.Provider value={tr}>
      <MachinesSection settings={settings} onSave={() => {}} />
    </I18nCtx.Provider>,
  );
  expect(html).toContain(translations.he["machines.newId"]);
  expect(translations.he["machines.newId"]).not.toBe(translations.en["machines.newId"]);
});
