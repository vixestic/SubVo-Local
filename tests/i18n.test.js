/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { catalogs, t, initialLocale, loadUiLanguage, setLocale, countLabel, formatNumber, privacyDocument, displayMessage, message, localizeDom, getLocale, validLocale } from "../src/shared/i18n.js";
import { installLanguageSwitcher } from "../src/popup/language-switcher.js";
import { chooseStatusMessage } from "../src/popup/status-message.js";
import { timedTextFailureMessage } from "../src/content/timed-text.js";
import { readFile, readdir } from "node:fs/promises";
import { serializeSubtitles } from "../src/export/subtitles.js";
import { VOICE_MODELS, getVoicePreviewText } from "../src/shared/protocol.js";
test("locale catalogs have identical nonempty keys and parameters", () => {
  const keys = Object.keys(catalogs.ru).sort();
  const params = s => [...s.matchAll(/\{(\w+)\}/g)].map(x => x[1]).sort();
  for (const language of ["ru", "uk", "en"]) {
    assert.deepEqual(Object.keys(catalogs[language]).sort(), keys);
    for (const key of keys) {
      assert.ok(catalogs[language][key].trim(), `${language}:${key}`);
      assert.deepEqual(params(catalogs[language][key]), params(catalogs.ru[key]), `${language}:${key}`);
    }
  }
});
test("initial language is saved separately and a valid saved choice is never overwritten", async () => {
  for (const [browser, expected] of [["ru-RU","ru"],["uk-UA","uk"],["en-US","en"],["de-DE","ru"]]) assert.equal(initialLocale(browser), expected);
  const data = { settings: { voiceId: "existing" }, subtitleDataConsent: { version: 1, acceptedAt: 1 } };
  const original = structuredClone(data);
  const storage = { get: async key => ({ [key]: data[key] }), set: async value => Object.assign(data, value) };
  assert.equal(await loadUiLanguage(storage, "uk-UA"), "uk");
  assert.equal(await loadUiLanguage(storage, "en-US"), "uk");
  assert.deepEqual(data, { ...original, uiLanguage: "uk" });
  setLocale("ru");
});
test("translation has safe fallback, interpolation and locale-independent wire messages", () => {
  for (const damaged of [null, undefined, ["en"], { toString: () => "en" }, 1, "EN", "__proto__"]) {
    assert.equal(validLocale(damaged), null);
    assert.equal(privacyDocument(damaged), "PRIVACY.md");
  }
  assert.doesNotThrow(() => t("m238", null));
  const saved = catalogs.en.m014;
  catalogs.en.m014 = "";
  assert.equal(t("m014", {}, "en"), catalogs.ru.m014);
  catalogs.en.m014 = saved;
  assert.equal(t("missing-key"), catalogs.ru["error.unexpected"]);
  const wire = message("m238", { p0: 429 });
  setLocale("en"); assert.match(displayMessage(wire), /HTTP 429/);
  assert.equal(displayMessage("TypeError: raw library failure"), catalogs.en["error.unexpected"]);
  setLocale("uk"); assert.match(displayMessage(wire), /повернув/);
  assert.equal(privacyDocument(), "PRIVACY.uk.md");
  setLocale("ru");
});
test("counts and decimal formatting follow the chosen language", () => {
  setLocale("ru"); assert.equal(countLabel("cue", 21), "21 реплика"); assert.equal(countLabel("cue", 12), "12 реплик");
  setLocale("uk"); assert.equal(countLabel("cue", 2), "2 репліки");
  setLocale("en"); assert.equal(countLabel("cue", 1), "1 utterance"); assert.equal(countLabel("cue", 21), "21 utterances");
  assert.equal(formatNumber(63.5), "63.5");
  setLocale("ru"); assert.equal(formatNumber(63.5), "63,5");
});

test("static DOM texts and attributes translate without replacing child controls", () => {
  const text = { dataset: { i18n: "h030" }, textContent: "" };
  const attributes = { "data-i18n-title": "h007", "data-i18n-aria-label": "h018" };
  const button = { getAttribute: key => attributes[key], setAttribute: (key, value) => { attributes[key] = value; } };
  const root = { documentElement: {}, querySelectorAll: selector => selector === "[data-i18n]" ? [text]
    : selector === "[data-i18n-placeholder]" ? [] : [button] };
  setLocale("en"); localizeDom(root);
  assert.equal(text.textContent, "Home");
  assert.equal(attributes.title, "Preview selected voice");
  assert.equal(attributes["aria-label"], "Accent color");
  assert.equal(root.documentElement.lang, "en");
  setLocale("uk"); localizeDom(root); assert.equal(text.textContent, "Головна");
  assert.equal(root.documentElement.dir, "ltr");
  setLocale("ru");
});

test("all static localization keys exist and every local privacy document has a BOM", async () => {
  const html = await readFile("popup/popup.html", "utf8");
  const keys = [...html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)].map(x => x[1]);
  assert.ok(keys.includes("language.choose"));
  for (const key of keys) assert.ok(catalogs.ru[key], key);
  const sourceFolders = ["popup", "src/popup", "src/content", "src/background", "src/offscreen", "src/parser", "src/export", "src/audio", "src/shared"];
  for (const folder of sourceFolders) for (const name of await readdir(folder)) {
    if (!name.endsWith(".js")) continue;
    const source = await readFile(`${folder}/${name}`, "utf8");
    for (const match of source.matchAll(/\b(?:t|uiMessage)\("([a-zA-Z][\w.-]+)"/g)) assert.ok(catalogs.ru[match[1]], `${folder}/${name}: ${match[1]}`);
  }
  for (const lang of ["ru", "uk", "en"]) {
    const bytes = await readFile(privacyDocument(lang));
    assert.deepEqual([...bytes.subarray(0, 3)], [239, 187, 191]);
  }
});

test("language selection before consent changes only uiLanguage and supports menu keyboard focus", async () => {
  const data = { settings: { voiceId: "test-voice" }, subtitleDataConsent: undefined, session: { enabled: false }, models: ["installed"] };
  const original = structuredClone(data);
  const nodes = new Map();
  let focused;
  const node = () => ({ dataset: {}, hidden: true, children: [], listeners: {}, attrs: {}, value: "",
    append(value) { this.children.push(value); }, focus() { focused = this; },
    addEventListener(type, listener) { this.listeners[type] = listener; },
    setAttribute(key, value) { this.attrs[key] = value; }, contains(target) { return this.children.includes(target); } });
  const document = { getElementById(id) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); }, createElement: node, addEventListener() {} };
  let changed;
  const writes = [];
  const chrome = { i18n: { getUILanguage: () => "uk-UA" }, storage: {
    local: { get: async key => ({ [key]: data[key] }), set: async values => { writes.push(values); Object.assign(data, values); } },
    onChanged: { addListener(fn) { changed = fn; } }
  } };
  let renderCount = 0;
  await installLanguageSwitcher({ document, chrome, onChange() {
    renderCount++;
    // Static DOM translation runs in this callback and must not erase the current language name.
    nodes.get("ui-language-toggle").setAttribute("aria-label", "Interface language");
  }, onError() { assert.fail("unexpected storage failure"); } });
  const button = nodes.get("ui-language-toggle"), menu = nodes.get("ui-language-menu");
  assert.equal(button.textContent, "UK");
  button.listeners.click();
  assert.equal(focused, menu.children[1]);
  menu.children[1].listeners.keydown({ key: "ArrowDown", preventDefault() {} });
  assert.equal(focused, menu.children[2]);
  await menu.children[2].listeners.click();
  assert.equal(getLocale(), "en");
  assert.equal(button.attrs["aria-label"], "Interface language: English");
  assert.equal(focused, button);
  assert.equal(menu.hidden, true);
  assert.equal(menu.children[2].attrs["aria-checked"], "true");
  button.listeners.click(); menu.children[2].listeners.keydown({ key: "Escape", preventDefault() {} });
  assert.equal(menu.hidden, true); assert.equal(focused, button);
  const consentSelect = nodes.get("consent-language"); consentSelect.value = "ru";
  await consentSelect.listeners.change(); assert.equal(getLocale(), "ru");
  changed({ uiLanguage: { newValue: "uk" } }, "local"); assert.equal(button.textContent, "UK");
  assert.ok(renderCount >= 4);
  assert.ok(writes.every(value => Object.keys(value).join() === "uiLanguage"));
  assert.deepEqual(data, { ...original, uiLanguage: "ru" });
  setLocale("ru");
});

test("messages from content and background are rendered in the selected locale without modifying session state", () => {
  const state = { videoId: "unchanged", enabled: true, error: timedTextFailureMessage({ code: "http", status: 503 }) };
  const before = structuredClone(state);
  for (const [locale, fragment] of [["ru", "вернул"], ["uk", "повернув"], ["en", "returned"]]) {
    setLocale(locale);
    const shown = chooseStatusMessage({ page: state });
    assert.ok(shown.text.includes(fragment)); assert.match(shown.text, /503/);
    assert.deepEqual(state, before);
  }
  setLocale("ru");
});

test("user text, exported data and voice preview language do not follow the UI locale", () => {
  const userText = message("m014");
  const voices = JSON.stringify(VOICE_MODELS);
  const previews = Object.keys(VOICE_MODELS).map(getVoicePreviewText);
  const payload = { format: "json", videoTitle: "User title", cues: [{ start: 1, end: 2, text: "Оригінальний текст — original text" }], includeTimestamps: true };
  const exported = serializeSubtitles(payload);
  for (const language of ["uk", "en", "ru"]) {
    setLocale(language);
    assert.ok(t("m064", { p0: userText }).includes(userText), "a filename is not a nested translation instruction");
    assert.deepEqual(serializeSubtitles(payload), exported);
    assert.equal(JSON.stringify(VOICE_MODELS), voices);
    assert.deepEqual(Object.keys(VOICE_MODELS).map(getVoicePreviewText), previews);
  }
});
