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
  for (const [browser, expected] of [["ru","ru"],["ru-RU","ru"],["uk","uk"],["uk-UA","uk"],["en","en"],["en-US","en"],["en-GB","en"],["de-DE","en"],["","en"],[undefined,"en"]]) assert.equal(initialLocale(browser), expected);
  const data = { settings: { voiceId: "existing" }, subtitleDataConsent: { version: 1, acceptedAt: 1 } };
  const original = structuredClone(data);
  const storage = { get: async key => ({ [key]: data[key] }), set: async value => Object.assign(data, value) };
  assert.equal(await loadUiLanguage(storage, "uk-UA"), "uk");
  assert.equal(await loadUiLanguage(storage, "en-US"), "uk");
  assert.deepEqual(data, { ...original, uiLanguage: "uk" });
  setLocale("ru");
});
test("unsupported first-run locale is saved as English while an existing valid locale stays untouched", async () => {
  const values = {};
  const writes = [];
  const storage = { get: async key => ({ [key]: values[key] }), set: async value => { writes.push(value); Object.assign(values, value); } };
  assert.equal(await loadUiLanguage(storage, "de-DE"), "en");
  assert.deepEqual(writes, [{ uiLanguage: "en" }]);
  values.uiLanguage = "uk";
  assert.equal(await loadUiLanguage(storage, "ru-RU"), "uk");
  assert.deepEqual(writes, [{ uiLanguage: "en" }]);
  setLocale("ru");
});
test("popup applies browser locale before waiting for storage and then honors the saved locale", async () => {
  const nodes = new Map();
  const node = () => ({ dataset: {}, hidden: true, children: [], listeners: {}, attrs: {}, value: "",
    append(value) { this.children.push(value); }, focus() {}, addEventListener(type, listener) { this.listeners[type] = listener; },
    setAttribute(key, value) { this.attrs[key] = value; }, contains(target) { return this.children.includes(target); } });
  const document = { getElementById(id) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); }, createElement: node, addEventListener() {} };
  let resolveRead;
  const pendingRead = new Promise(resolve => { resolveRead = resolve; });
  const chrome = { i18n: { getUILanguage: () => "de-DE" }, storage: {
    local: { get: () => pendingRead, set: async () => {} }, onChanged: { addListener() {} }
  } };
  const rendered = [];
  const ready = installLanguageSwitcher({ document, chrome, navigator: { language: "ru-RU" }, onChange: () => rendered.push(getLocale()), onError: assert.fail });
  assert.deepEqual(rendered, ["en"]);
  assert.equal(nodes.get("ui-language-toggle").textContent, "EN");
  resolveRead({ uiLanguage: "uk" });
  await ready;
  assert.equal(getLocale(), "uk");
  assert.deepEqual(rendered, ["en", "uk"]);
  setLocale("ru");
});
test("storage read and write errors keep the browser locale and report an existing localized error", async () => {
  const createDocument = () => {
    const nodes = new Map();
    const node = () => ({ dataset: {}, hidden: true, children: [], listeners: {}, attrs: {}, value: "",
      append(value) { this.children.push(value); }, focus() {}, addEventListener(type, listener) { this.listeners[type] = listener; },
      setAttribute(key, value) { this.attrs[key] = value; }, contains(target) { return this.children.includes(target); } });
    return { getElementById(id) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); }, createElement: node, addEventListener() {} };
  };
  for (const scenario of [
    { locale: "uk-UA", get: async () => { throw new Error("storage unavailable"); }, expected: "uk", writes: 0 },
    { locale: "en-GB", get: async () => ({}), set: async () => { throw new Error("storage unavailable"); }, expected: "en", writes: 1 }
  ]) {
    let writes = 0;
    const errors = [];
    const chrome = { i18n: { getUILanguage: () => { throw new Error("i18n unavailable"); } }, storage: {
      local: { get: scenario.get, set: async value => { writes++; return scenario.set?.(value); } }, onChanged: { addListener() {} }
    } };
    const ready = installLanguageSwitcher({ document: createDocument(), chrome, navigator: { language: scenario.locale }, onChange() {}, onError: text => errors.push(text) });
    await ready;
    assert.equal(getLocale(), scenario.expected);
    assert.equal(writes, scenario.writes);
    assert.deepEqual(errors, [message("language.saveError")]);
    assert.equal(displayMessage(errors[0]), catalogs[scenario.expected]["language.saveError"]);
  }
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

test("manifest description has all three bounded translations and the build copies each locale", async () => {
  const manifest = JSON.parse(await readFile("manifest.json", "utf8"));
  const build = await readFile("scripts/build.mjs", "utf8");
  assert.equal(manifest.name, "SubVo Local");
  assert.equal(manifest.default_locale, "en");
  assert.equal(manifest.description, "__MSG_extDescription__");
  for (const [locale, expected] of Object.entries({
    en: "Reads selected YouTube subtitles and SRT/VTT files aloud locally with Russian, Ukrainian, and English Piper voices.",
    uk: "Локально озвучує вибрані субтитри YouTube та файли SRT/VTT голосами Piper російською, українською й англійською.",
    ru: "Локально озвучивает выбранные субтитры YouTube и файлы SRT/VTT голосами Piper на русском, украинском и английском."
  })) {
    const messages = JSON.parse(await readFile(`_locales/${locale}/messages.json`, "utf8"));
    assert.equal(messages.extDescription.message, expected);
    assert.ok(expected.length <= 132, `${locale} description exceeds Chrome's manifest limit`);
  }
  assert.match(build, /for \(const locale of \["en", "uk", "ru"\]\)/);
  assert.ok(build.includes('await copy(`_locales/${locale}/messages.json`, resolve(out, "_locales", locale, "messages.json"))'));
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
