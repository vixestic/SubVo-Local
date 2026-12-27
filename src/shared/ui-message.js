/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
// A locale-independent wire format. It contains keys and parameters, never UI language state.
const prefix = "@subvo-ui:";
export function message(key, params = {}) {
  return prefix + JSON.stringify({ key, params });
}
export function readMessage(value) {
  if (typeof value !== "string" || !value.startsWith(prefix)) return null;
  try {
    const descriptor = JSON.parse(value.slice(prefix.length));
    return typeof descriptor.key === "string" && descriptor.params && typeof descriptor.params === "object"
      ? descriptor : null;
  } catch { return null; }
}
export function messageKey(value) { return readMessage(value)?.key ?? ""; }
