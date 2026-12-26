/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { CONTENT_SCRIPT_STATE_VERSION } from "./protocol.js";
import { isSupportedYouTubeUrl } from "./youtube-target.js";

export function getContentScriptReadiness(url, response) {
  if (!isSupportedYouTubeUrl(url)) return "not-youtube";
  if (!response?.state) return "unavailable";
  if (response.state.contentScriptStateVersion !== CONTENT_SCRIPT_STATE_VERSION) return "outdated";
  return "current";
}
