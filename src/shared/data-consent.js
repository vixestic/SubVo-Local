/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { message as uiMessage, messageKey } from "./ui-message.js";
export const SUBTITLE_DATA_CONSENT_KEY = "subtitleDataConsent";
export const SUBTITLE_DATA_CONSENT_VERSION = 1;
export const SUBTITLE_DATA_CONSENT_MESSAGE = uiMessage("m131");

export function hasSubtitleDataConsent(record) {
  return record?.version === SUBTITLE_DATA_CONSENT_VERSION && Number.isFinite(record.acceptedAt);
}
