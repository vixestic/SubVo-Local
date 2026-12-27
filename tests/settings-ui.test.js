/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const [html, css, script, icons, build] = await Promise.all([
  readFile(new URL("../popup/popup.html", import.meta.url), "utf8").then(html => html.replace(/<span data-i18n="[^"]+">([^<]*)<\/span>/g, "$1").replace(/ data-i18n(?:-[a-z-]+)?="[^"]+"/g, "")),
  readFile(new URL("../popup/popup.css", import.meta.url), "utf8"),
  readFile(new URL("../popup/popup.js", import.meta.url), "utf8"),
  readFile(new URL("../assets/icons/settings.svg", import.meta.url), "utf8"),
  readFile(new URL("../scripts/build.mjs", import.meta.url), "utf8")
]);
test("settings retain every existing control and their event handlers", () => {
  for (const id of ["buffer-size", "duck-enabled", "minimum-video-rate", "omit-square", "omit-round", "show-notifications", "lag-warning-threshold", "accent-color", "reset-settings"]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  for (const behavior of ["minimumVideoRate", "omitSquareBrackets", "omitRoundBrackets", "showNotifications", "lagWarningThresholdSeconds", "accentColor"]) assert.ok(script.includes(behavior));
  assert.doesNotMatch(html, /Максимальное ускорение голоса|maximum-voice-speed/);
  assert.doesNotMatch(script, /maximumVoiceSpeed|minimumPiperLengthScale/);
  assert.match(script, /el\("reset-settings"\)\.addEventListener\("click"/);
});
test("subtitle normalization is an unchecked speech switch wired to persisted settings", () => {
  const section = html.slice(html.indexOf('id="settings-text-title"'), html.indexOf('id="settings-notifications-title"'));
  assert.match(section, /Нормализация субтитров/);
  assert.match(section, /Восстанавливает разорванные предложения и перераспределяет время между их частями\./);
  assert.match(section, /id="normalize-subtitles" class="switch-input" type="checkbox"\/>/);
  assert.match(script, /normalizeSubtitles: el\("normalize-subtitles"\)/);
  assert.match(script, /normalizeSubtitles: ui\.normalizeSubtitles\.checked/);
  assert.match(script, /ui\.normalizeSubtitles\.checked = settings\.normalizeSubtitles/);
  assert.match(script, /ui\.normalizeSubtitles, ui\.rememberSubtitles\]\) \{\s*control\.addEventListener\("change", \(\) => void persistSettings/);
  assert.match(script, /chrome\.storage\.local\.get\(\["settings"/);
  assert.match(script, /chrome\.storage\.local\.set\(\{ settings \}\)/);
});
test("tabs keep equal content height, while hidden notices release their footer space", () => {
  assert.match(css, /html \{ width: 390px/);
  assert.doesNotMatch(css, /html \{[^}]*height:\s*\d+px/s);
  assert.match(css, /\.popup-shell \{[^}]*grid-template-rows:\s*auto auto 294px auto/);
  assert.match(css, /\.panel \{[^}]*height:\s*294px[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/s);
  assert.match(css, /\.settings-panel[^}]*max-height:\s*none/);
  assert.match(css, /overflow-x:\s*hidden/);
  assert.match(css, /\.settings-reset \.text-action[^}]*min-height:\s*30px[^}]*border:\s*0/s);
  assert.ok(html.indexOf('class="settings-reset"') > html.indexOf('aria-labelledby="settings-appearance-title"'));
  assert.match(html, /id="data-consent-revoke"[^>]*>Отозвать согласие на обработку данных/);
  assert.ok(html.indexOf('id="reset-settings"') < html.indexOf('class="privacy-note"'));
  assert.match(css, /\.settings-reset \{[^}]*justify-content:\s*center/);
  assert.match(css, /\.settings-group\[aria-labelledby="settings-appearance-title"\] \{[^}]*margin-bottom:\s*5px/);
});
test("section and setting icons use the local accessible SVG sprite", () => {
  const refs = [...html.matchAll(/href="\.\.\/assets\/icons\/settings\.svg#([a-z-]+)"/g)].map(m => m[1]);
  assert.equal(refs.length, 15);
  for (const id of refs) assert.match(icons, new RegExp(`<symbol id="${id}"`));
  assert.match(html, /class="setting-icon" aria-hidden="true"/);
  assert.match(css, /\.setting-icon[^}]*color:\s*var\(--accent-bright\)/s);
  assert.match(css, /\.panel \{[^}]*scrollbar-width:\s*thin/s);
  assert.match(css, /:focus-visible/);
  assert.match(build, /assets\/icons\/settings\.svg/);
});
test("accent palette uses named keyboard-operable radio swatches", () => {
  assert.match(html, /<fieldset id="accent-color" class="accent-palette" aria-label="Акцентный цвет"><\/fieldset>/);
  assert.match(html, /id="accent-color-name" class="accent-current"/);
  assert.match(script, /input\.type = "radio"/);
  assert.match(script, /input\.setAttribute\("aria-label", t\(`accent\.\$\{id\}`\)\)/);
  assert.match(script, /swatch\.title = t\(`accent\.\$\{id\}`\)/);
  assert.match(script, /radio\.checked = radio\.value === settings\.accentColor/);
  assert.match(script, /accent-color-name"\)\.textContent = t\(`accent\.\$\{settings\.accentColor\}`\)/);
  assert.match(css, /\.accent-radio:checked \+ \.accent-dot \+ \.accent-check/);
  assert.match(css, /\.accent-radio:focus-visible \+ \.accent-dot/);
  assert.match(css, /\.state-good \{ background: var\(--success\); \}/);
  assert.match(css, /\.model-badge\.ready::before \{ background: var\(--success\); \}/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /grid-template-columns: repeat\(9, 24px\)/);
  assert.match(css, /\.accent-dot \{[^}]*width: 16px; height: 16px;/);
});
test("theme surfaces are shared by cards, fields, menus and neutral semantic states", () => {
  assert.match(css, /\.card \{[^}]*background: linear-gradient\(120deg, var\(--card-top\), var\(--card-bottom\)\)/s);
  assert.match(css, /select \{[^}]*background: var\(--field\)/s);
  assert.match(css, /option \{ background: var\(--menu\);/);
  assert.match(css, /button:not\(:disabled\):hover \{ background-color: var\(--hover\)/);
  assert.match(css, /\.state-good \{ background: var\(--success\); \}/);
  assert.match(css, /\.status-message\[data-kind="error"\] \{ border-left-color: var\(--danger\); color: var\(--danger\); \}/);
  assert.match(css, /\.status-message\[data-kind="warning"\] \{ border-left-color: #c39d55; color: #efce8f; \}/);
});
