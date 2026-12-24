import { test } from "node:test";
import assert from "node:assert/strict";
import { translations } from "../shared/i18n.ts";

test("every language has exactly the English keys", () => {
  const en = Object.keys(translations.en).sort();
  for (const lang of ["de", "fr", "he", "it", "nl", "pt", "es"] as const) {
    assert.deepEqual(Object.keys(translations[lang]).sort(), en, lang);
  }
});
