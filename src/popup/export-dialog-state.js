/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
const FORMATS = new Set(["srt", "vtt", "txt", "json"]);

export function normalizeExportFormat(value) {
  const format = String(value ?? "").toLowerCase();
  return FORMATS.has(format) ? format : "srt";
}

export function updateExportTimestampState({ previousFormat, format, optionalTimestamps, checkboxChecked } = {}) {
  const previous = normalizeExportFormat(previousFormat);
  const selected = normalizeExportFormat(format);
  let optional = optionalTimestamps === true;
  if (previous !== selected && previous !== "srt" && previous !== "vtt") {
    optional = checkboxChecked === true;
  }
  const required = selected === "srt" || selected === "vtt";
  return {
    format: selected,
    optionalTimestamps: optional,
    timestampsDisabled: required,
    timestampsChecked: required || optional
  };
}
