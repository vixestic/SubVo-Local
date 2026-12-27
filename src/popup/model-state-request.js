/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { t, message as uiMessage, displayMessage, formatNumber, countLabel, getLocale, voiceDisplayName } from "../shared/i18n.js";
export function withUiTimeout(promise, milliseconds, message = uiMessage("m148")) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = globalThis.setTimeout(() => reject(new Error(message)), milliseconds);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => {
    if (timer !== null) globalThis.clearTimeout(timer);
  });
}
