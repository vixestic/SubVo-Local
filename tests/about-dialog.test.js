/*
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, css, script, build] = await Promise.all([
  readFile(new URL("../popup/popup.html", import.meta.url), "utf8").then(html => html.replace(/<span data-i18n="[^"]+">([^<]*)<\/span>/g, "$1").replace(/ data-i18n(?:-[a-z-]+)?="[^"]+"/g, "")),
  readFile(new URL("../popup/popup.css", import.meta.url), "utf8"),
  readFile(new URL("../popup/popup.js", import.meta.url), "utf8"),
  readFile(new URL("../scripts/build.mjs", import.meta.url), "utf8")
]);

test("about dialog is accessible, compact, and separate from export", () => {
  assert.match(html, /class="masthead-actions"[\s\S]*?<button class="about-open" id="about-open"[^>]*aria-label="О проекте"[^>]*>О проекте<\/button>[\s\S]*?id="telegram"/);
  assert.match(html, /<dialog id="about-dialog"[^>]*aria-labelledby="about-title"/);
  assert.match(html, /id="about-dialog-close"[^>]*aria-label="Закрыть окно «О проекте»"/);
  assert.match(html, /id="about-version"/);
  assert.match(html, /Локальная озвучка видео YouTube/);
  assert.match(html, /Автор:\s*<strong>Vixestic<\/strong>/);
  assert.match(html, /GPL-3\.0-only/);

  const tabs = [...html.matchAll(/<button id="tab-(home|settings|stats)"/g)].map((match) => match[1]);
  assert.deepEqual(tabs, ["home", "settings", "stats"]);
  assert.match(html, /<dialog id="export-dialog"/);

  assert.match(script, /chrome\.runtime\.getManifest\(\)\.version/);
  assert.match(script, /chrome\.runtime\.getURL\(path\)/);
  for (const path of [
    "PRIVACY.md",
    "LICENSE",
    "LICENSES/SUBVO-LICENSING.md",
    "LICENSES/SUBVO-ADDITIONAL-TERMS.md",
    "LICENSES/THIRD_PARTY_NOTICES.md"
  ]) assert.ok(script.includes(path), `missing local document URL: ${path}`);
  assert.match(script, /ui\.aboutDialog\.showModal\(\)/);
  assert.match(script, /ui\.aboutDialogClose\.addEventListener\("click", closeAboutDialog\)/);
  assert.match(script, /ui\.aboutDialog\.addEventListener\("cancel", \(event\) => \{\s*event\.preventDefault\(\);\s*closeAboutDialog\(\);/);
  assert.match(script, /const openTelegram = \(\) => void chrome\.tabs\.create\(\{ url: TELEGRAM_URL \}\)/);
  assert.match(script, /ui\.aboutTelegram\.addEventListener\("click", openTelegram\)/);
  assert.match(script, /ui\.exportDialog\.showModal\(\)/);
  assert.match(css, /\.about-dialog::backdrop/);
  assert.match(css, /\.about-dialog a:focus-visible/);
  assert.match(css, /\.about-open \{[^}]*border: 0;[^}]*white-space: nowrap;/);
  assert.match(css, /\.about-open:focus-visible/);
});

test("about dialog links point to documents included by the extension build", async () => {
  assert.match(build, /for \(const entry of await readdir\(resolve\(root, "LICENSES"\)/);
  assert.match(build, /await copy\("PRIVACY\.md"/);
  assert.match(build, /await copy\("LICENSE"/);
  for (const path of [
    "PRIVACY.md",
    "LICENSE",
    "LICENSES/SUBVO-LICENSING.md",
    "LICENSES/SUBVO-ADDITIONAL-TERMS.md",
    "LICENSES/THIRD_PARTY_NOTICES.md"
  ]) {
    const contents = await readFile(new URL(`../${path}`, import.meta.url), "utf8");
    assert.ok(contents.length > 0, `missing local document: ${path}`);
  }
});
