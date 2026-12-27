/*!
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

test("main screen uses compact accessible model/source menus and retains all registered models", () => {
  for (const id of ["voice-menu-toggle", "voice-menu", "voice-preview", "source-menu-toggle", "source-menu", "source-youtube", "source-file", "upload-subtitles"]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /role="menuitemradio"/);
  assert.match(html, /role="menuitem"/);
  assert.match(script, /Object\.values\(VOICE_MODELS\)/);
  assert.match(script, /GET_MODEL_STATE/);
  assert.match(script, /MODEL_DOWNLOAD/);
  assert.match(script, /MODEL_DELETE/);
  assert.match(script, /aria-checked/);
  assert.match(script, /keydown/);
  assert.match(script, /document\.addEventListener\("pointerdown"/);
  assert.match(script, /positionPopupMenu/);
  assert.match(css, /\.voice-model-state/);
  assert.doesNotMatch(html, /<progress\b|download-progress/);
  assert.doesNotMatch(html, /id="voice-id"|id="model-action"/);
  assert.match(script, /action === "MODEL_DOWNLOAD" && !dataConsentGranted[\s\S]*?openDataConsent\(\)/);
  assert.match(html, /модель начинает скачиваться только после согласия[\s\S]*незавершённые загрузки отменяются/);
});

test("home controls follow the reference order and fit a compact fixed panel", () => {
  const tabs = [...html.matchAll(/<button id="tab-(home|settings|stats)"/g)].map((match) => match[1]);
  assert.deepEqual(tabs, ["home", "settings", "stats"]);
  for (const id of tabs) assert.match(html, new RegExp(`id="panel-${id}"[^>]*aria-labelledby="tab-${id}"`));
  assert.match(html, /class="card-heading voice-card-heading"[\s\S]*?id="model-badge"[\s\S]*?id="toggle-voice"/);
  assert.match(html, /id="toggle-label"[^>]*>Выключена<\/span><span class="switch-track"/);
  assert.match(html, /class="voice-field-label">Голос:<\/span>[\s\S]*?class="[^"]*leading-chevron"[\s\S]*?id="voice-inline-action"[\s\S]*?id="voice-inline-size"/);
  assert.match(script, /ui\.voiceInlineAction\.addEventListener\("click"/);
  assert.match(html, /<span>Громкость видео<\/span>/);
  assert.match(html, /id="source-menu-toggle"[^>]*><svg class="icon leading-chevron"/);
  assert.match(css, /grid-template-rows: auto auto 294px auto/);
  assert.match(css, /grid-template-columns: 124px minmax\(0, 1fr\) 38px/);
});

test("voice dropdown matches the selector width and keeps transfer progress inside the model row", () => {
  assert.match(script, /menu\.style\.width = `\$\{Math\.round\(rect\.width\)\}px`/);
  assert.match(script, /ui\.voiceMenuToggle\.closest\("\.voice-choice-control"\)/);
  assert.match(script, /nodes\.detail\.textContent = view\.kind === "ready"/);
  assert.match(script, /nodes\.action\.hidden = !view\.action/);
  assert.match(css, /\.voice-menu \{ width: auto; min-width: 0; padding: 3px 1px; \}/);
  assert.match(css, /\.voice-model-row \{ display: grid; grid-template-columns: minmax\(0,1fr\) max-content;[^}]*height: 32px/);
  assert.match(css, /\.voice-model-state[^}]*white-space: nowrap/);
  assert.doesNotMatch(script, /voice-option-id|id\.textContent = model\.id/);
  assert.match(script, /ui\.voiceInlineAction\.hidden = !inline\.actionLabel \|\| inline\.action === "delete"/);
});

test("subtitle export dialog keeps source selection, format, timestamps, raw cues and explicit cancellation", () => {
  assert.match(html, /<dialog id="export-dialog"/);
  assert.match(html, /id="export-original-cues"/);
  assert.match(html, /role="menuitemradio" aria-checked="false" disabled/);
  const formats = [...html.matchAll(/<option value="(srt|vtt|txt|json)"/g)].map((match) => match[1]);
  assert.deepEqual(formats, ["srt", "vtt", "txt", "json"]);
  assert.match(html, /<option value="srt" selected>SRT<\/option>/);
  assert.match(html, /id="export-cancel"[^>]*>Отмена<\/button>/);
  assert.match(script, /originalCues: ui\.exportOriginalCues\.checked/);
  assert.match(script, /includeTimestamps: ui\.timestamps\.checked/);
  assert.match(script, /ui\.exportDialog\.showModal\(\)/);
  assert.match(script, /ui\.exportDialog\.close\(\)/);
  assert.match(script, /ui\.exportCancel\.addEventListener\("click", cancelExportDialog\)/);
  assert.match(script, /ui\.exportDialog\.addEventListener\("cancel"/);
  assert.match(script, /attemptId !== exportAttemptId \|\| !ui\.exportDialog\.open/);
  assert.match(script, /chrome\.storage\.local\.get\(\["settings", "subtitleExportFormat", SUBTITLE_DATA_CONSENT_KEY\]\)/);
  assert.match(script, /chrome\.storage\.local\.set\(\{ subtitleExportFormat: ui\.exportFormat\.value \}\)/);
  assert.match(css, /\.export-dialog::backdrop/);
  assert.match(css, /\.export-dialog \{[^}]*width: min\(264px, calc\(100vw - 24px\)\)/);
  assert.match(css, /\.export-dialog \{[^}]*font-size: 14px/);
  assert.match(css, /\.export-source-summary \{[^}]*min-height: 30px/);
  assert.match(css, /\.dialog-format-row \{[^}]*min-height: 32px[^}]*padding-block: 3px[^}]*font-size: 12px/);
  assert.match(css, /\.export-dialog \.dialog-option \{[^}]*gap: 7px[^}]*min-height: 28px/);
  assert.match(css, /\.export-dialog \.dialog-option \+ \.dialog-option \{ margin-top: 4px; \}/);
  assert.match(css, /\.dialog-actions \{[^}]*margin-top: 6px/);
  assert.match(css, /\.dialog-option-copy small \{[^}]*font-size: 9px[^}]*white-space: normal[^}]*overflow-wrap: break-word/);
  assert.match(css, /\.dialog-actions \{ display: grid; grid-template-columns:/);
  assert.match(css, /\.export-dialog \.dialog-option input \{ appearance: none/);
  assert.match(css, /\.export-dialog \.dialog-option input:focus-visible/);
  assert.match(html, /id="export-dialog-close"[^>]*autofocus/);
  assert.match(html, /Сохранить HTML-теги, скобки и исходное деление реплик/);
  assert.match(script, /exportSourceIcon\.querySelector\("use"\)/);
});

test("new popup module is included through the existing bundled popup entry", () => {
  assert.match(build, /\["popup\/popup\.js", "popup\/popup\.js", "esm"\]/);
  assert.match(script, /from "\.\.\/src\/popup\/model-menu\.js"/);
});
