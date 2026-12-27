/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, css, script] = await Promise.all([
  readFile(new URL("../popup/popup.html", import.meta.url), "utf8").then(html => html.replace(/<span data-i18n="[^"]+">([^<]*)<\/span>/g, "$1").replace(/ data-i18n(?:-[a-z-]+)?="[^"]+"/g, "")),
  readFile(new URL("../popup/popup.css", import.meta.url), "utf8"),
  readFile(new URL("../popup/popup.js", import.meta.url), "utf8")
]);

test("notification block starts visible, stays compact, and can reveal full details", () => {
  assert.match(html, /id="status-message"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html, /id="status-text"/);
  assert.match(html, /id="status-action"[^>]*hidden>перезагрузка/);
  assert.match(html, /id="status-details-toggle"[^>]*hidden/);
  assert.match(html, /id="status-details"[^>]*hidden/);
  assert.match(css, /\.status-message\s*\{[^}]*max-height:\s*128px[^}]*transition:[^}]*max-height[^}]*opacity[^}]*transform/s);
  assert.match(css, /\.status-message\.is-collapsed\s*\{[^}]*max-height:\s*0/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[^{]*\{[^}]*\.status-message\s*\{\s*transition:\s*none/s);
  assert.match(script, /ui\.statusDetailsToggle\.hidden = !message\.details/);
  assert.match(script, /ui\.status\.inert = !isVisible/);
  assert.match(script, /ui\.statusAction\.addEventListener\("click"[\s\S]*send\("RELOAD_YOUTUBE_PAGE"\)/);
  assert.match(css, /\.status-inline-action:not\(:disabled\):hover/);
});

test("notification visibility and warning threshold controls are wired to saved settings", () => {
  assert.match(html, /id="show-notifications"[^>]*type="checkbox" checked/);
  for (const seconds of [1, 2, 3, 4, 5]) assert.match(html, new RegExp(`<option value="${seconds}"`));
  assert.match(script, /showNotifications:\s*ui\.showNotifications\.checked/);
  assert.match(script, /lagWarningThresholdSeconds:\s*Number\(ui\.lagWarningThreshold\.value\)/);
  assert.match(script, /chrome\.storage\.local\.set\(\{\s*settings\s*\}\)/);
  assert.match(script, /ui\.status\.classList\.toggle\("is-collapsed", !isVisible\)/);
});
