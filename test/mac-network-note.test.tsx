// Settings › Remote control on a Mac that asks about the local network: what needs the access, what keeps
// working without it, and where to allow it. Nothing on Windows, Linux or an older Mac.
import { test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MacNetworkNote } from "../src/control/MacNetworkNote";
import { I18nCtx } from "../src/control/ui";
import { translations } from "../shared/i18n";
import type { RemoteInfo } from "../shared/types";

const en = (k: string) => translations.en[k] ?? k;
const base: RemoteInfo = { enabled: true, port: 7788, listening: true, error: null, addresses: ["192.168.1.10"] };

function html(info: RemoteInfo | null, tr = en) {
  return renderToStaticMarkup(
    <I18nCtx.Provider value={tr}>
      <MacNetworkNote info={info} />
    </I18nCtx.Provider>,
  );
}

test("nothing before the app has answered, and nothing where macOS does not ask", () => {
  expect(html(null)).toBe("");
  expect(html(base)).toBe("");
  expect(html({ ...base, macLocalNetwork: false, localNetworkBlocked: true })).toBe("");
});

test("on a Mac that asks: what needs the access, what works without it, where to allow it", () => {
  const out = html({ ...base, macLocalNetwork: true });
  expect(out).toContain("OnQue Room Control cannot find this Mac");
  expect(out).toContain("cannot control other CallTime computers");
  expect(out).toContain("NDI receivers cannot find its NDI output");
  expect(out).toContain("the rest of CallTime keeps working");
  expect(out).toContain("System Settings &gt; Privacy &amp; Security &gt; Local Network");
  expect(out).not.toContain(translations.en["remote.macBlocked"].slice(0, 30));
});

test("while nothing gets out to the local network, it says so as a warning", () => {
  const out = html({ ...base, macLocalNetwork: true, localNetworkBlocked: true });
  expect(out).toContain("CallTime cannot reach the local network right now");
  expect(out).toContain('role="alert"');
  expect(out).toContain("OnQue Room Control cannot find this Mac"); // the note stays under it
});

test("every language names what stops and where to allow it", () => {
  for (const lang of ["en", "de", "fr", "he", "it", "nl", "pt", "es"] as const) {
    const note = translations[lang]["remote.macNetwork"];
    const blocked = translations[lang]["remote.macBlocked"];
    expect(note, lang).toContain("Room Control");
    expect(note, lang).toContain("CallTime");
    expect(note, lang).toMatch(/ > .+ > /);    // the path in System Settings
    expect(blocked, lang).toMatch(/ > .+ > /);
    expect(blocked, lang).toContain("macOS");
  }
});
