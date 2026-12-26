/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeExportFormat, updateExportTimestampState } from "../src/popup/export-dialog-state.js";

test("export format defaults safely and retains supported saved formats", () => {
  assert.equal(normalizeExportFormat(undefined), "srt");
  assert.equal(normalizeExportFormat("VTT"), "vtt");
  assert.equal(normalizeExportFormat("txt"), "txt");
  assert.equal(normalizeExportFormat("unsupported"), "srt");
});

test("SRT and VTT require timestamps, then restore the optional TXT/JSON choice", () => {
  const required = updateExportTimestampState({
    previousFormat: "txt", format: "srt", optionalTimestamps: false, checkboxChecked: false
  });
  assert.equal(required.timestampsChecked, true);
  assert.equal(required.timestampsDisabled, true);
  assert.equal(required.optionalTimestamps, false);

  const optional = updateExportTimestampState({
    previousFormat: "srt", format: "json", optionalTimestamps: required.optionalTimestamps,
    checkboxChecked: required.timestampsChecked
  });
  assert.equal(optional.timestampsChecked, false);
  assert.equal(optional.timestampsDisabled, false);

  const optionalAcrossTimeFormats = updateExportTimestampState({
    previousFormat: "json", format: "vtt", optionalTimestamps: true, checkboxChecked: true
  });
  const restored = updateExportTimestampState({
    previousFormat: "vtt", format: "txt", optionalTimestamps: optionalAcrossTimeFormats.optionalTimestamps,
    checkboxChecked: optionalAcrossTimeFormats.timestampsChecked
  });
  assert.equal(optionalAcrossTimeFormats.timestampsChecked, true);
  assert.equal(optionalAcrossTimeFormats.timestampsDisabled, true);
  assert.equal(restored.timestampsChecked, true);
  assert.equal(restored.timestampsDisabled, false);
});

test("the optional timestamp choice can remain off through either required format", () => {
  let state = updateExportTimestampState({
    previousFormat: "txt", format: "vtt", optionalTimestamps: false, checkboxChecked: false
  });
  state = updateExportTimestampState({
    previousFormat: "vtt", format: "srt", optionalTimestamps: state.optionalTimestamps,
    checkboxChecked: state.timestampsChecked
  });
  const restored = updateExportTimestampState({
    previousFormat: "srt", format: "json", optionalTimestamps: state.optionalTimestamps,
    checkboxChecked: state.timestampsChecked
  });
  assert.equal(restored.timestampsChecked, false);
  assert.equal(restored.timestampsDisabled, false);
});
