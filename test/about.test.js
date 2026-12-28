"use strict";
// The About box and its support links: the donation link, the page for requests and problems, and the
// support address. They are in About only, say the same as the support card on onque.io in every
// language CallTime has, and a link opens only when its button is pressed.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const about = require("../electron/about");

const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const filesUnder = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? filesUnder(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

// The languages of shared/i18n.ts (the Language menu offers the same ones)
const appLanguages = () => {
  const m = /export type LangCode = ([^;]+);/.exec(read("shared/i18n.ts"));
  assert.ok(m, "the language list in shared/i18n.ts");
  return m[1].split("|").map((s) => s.trim().replace(/"/g, ""));
};

test("the links lead to Ko-fi, to the GitHub issues page and to the support address", () => {
  assert.equal(about.DONATE_URL, "https://ko-fi.com/emmanuelferron");
  assert.equal(about.ISSUES_URL, "https://github.com/OnQue-Tools/CallTime/issues");
  assert.equal(about.SUPPORT_MAIL, "support@onque.io");
});

test("every language of the app has the three texts", () => {
  const langs = appLanguages();
  assert.equal(langs.length, 8);
  assert.deepEqual(Object.keys(about.TEXT).sort(), [...langs].sort());
  for (const lang of langs) {
    const t = about.aboutText(lang);
    for (const key of ["line", "donate", "request"]) assert.ok(typeof t[key] === "string" && t[key].trim().length > 5, `${lang}.${key}`);
  }
});

test("the wording is the support card of onque.io", () => {
  assert.equal(about.aboutText("en").line, "Free to use. If it saved your show, help me build the next one.");
  assert.equal(about.aboutText("en").donate, "Support these tools");
  assert.equal(about.aboutText("en").request, "Request a feature or report a problem");
  assert.equal(about.aboutText("he").donate, "לתמוך בכלים האלה");
  assert.equal(about.aboutText("nl").line, "Gratis te gebruiken. Heeft het je show gered? Help me dan de volgende tool te bouwen.");
});

test("an unknown or missing language reads English", () => {
  assert.equal(about.aboutText("xx"), about.TEXT.en);
  assert.equal(about.aboutText(undefined), about.TEXT.en);
  assert.equal(about.aboutText("toString"), about.TEXT.en);
});

test("the About box keeps what it said and adds the support line and three link buttons before Close", () => {
  const box = about.aboutBox("1.4.3", "en");
  assert.equal(box.title, "About CallTime");
  assert.equal(box.message, "CallTime  v1.4.3");
  for (const part of ["Professional countdown timer for live events.", "onque.io",
    "Free to use. If it saved your show, help me build the next one.",
    "NDI® is a registered trademark of Vizrt NDI AB. ndi.video"]) {
    assert.ok(box.detail.includes(part), part);
  }
  assert.deepEqual(box.buttons, ["Support these tools", "Request a feature or report a problem", "support@onque.io", "Close"]);
  assert.equal(box.defaultId, 3, "Enter closes the box");
  assert.equal(box.cancelId, 3, "Esc and the window's X close the box");
});

test("the buttons are in the app's language", () => {
  const box = about.aboutBox("1.4.3", "de");
  assert.deepEqual(box.buttons.slice(0, 2), ["Diese Tools unterstützen", "Funktion wünschen oder Problem melden"]);
  assert.ok(box.detail.includes(about.TEXT.de.line));
  assert.equal(box.buttons[3], "Close");
});

test("only the three link buttons lead somewhere", () => {
  assert.equal(about.aboutLink(0), "https://ko-fi.com/emmanuelferron");
  assert.equal(about.aboutLink(1), "https://github.com/OnQue-Tools/CallTime/issues");
  assert.equal(about.aboutLink(2), "mailto:support@onque.io");
  for (const r of [3, 4, -1, undefined, null, "0", 0.5]) assert.equal(about.aboutLink(r), null, String(r));
});

test("main.js shows this box on both systems and opens a link only from the pressed button", () => {
  const main = read("electron/main.js");
  assert.ok(/function showAbout\(\)/.test(main), "one About for Windows and macOS");
  assert.ok(/aboutBox\(app\.getVersion\(\), settings\.language\)/.test(main));
  assert.ok(/const url = aboutLink\(response\);\s*if \(url\) shell\.openExternal\(url\);/.test(main), "the answer of the box decides");
  assert.equal((main.match(/click\(\) \{ showAbout\(\); \}/g) || []).length, 2, "the macOS app menu and the Windows Help menu");
  assert.ok(!/role: "about"/.test(main), "the macOS About item shows the same box");
  assert.ok(!/ko-fi|github\.com|mailto:/i.test(main), "main.js holds none of the addresses itself");
});

test("the donation link is in About only: nothing on the control or output screens names it", () => {
  const files = [...filesUnder("electron"), ...filesUnder("src"), ...filesUnder("shared")].filter((f) => /\.(js|ts|tsx|html|css)$/.test(f));
  assert.ok(files.length > 20, "the app's files were found");
  assert.deepEqual(files.filter((f) => /ko-fi/i.test(read(f))), ["electron/about.js"]);
});

test("the Hebrew support line keeps its full stop at its end: a right-to-left mark follows it in the left-to-right box", () => {
  const he = about.aboutBox("1.4.3", "he");
  assert.ok(he.detail.includes(`${about.TEXT.he.line}\u200F\n`), "the mark is after the line");
  assert.ok(!about.aboutBox("1.4.3", "en").detail.includes("\u200F"), "no mark in a left-to-right language");
  assert.ok(!about.TEXT.he.line.includes("\u200F"), "the wording itself is unchanged");
});
