/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export function shouldOfferSubtitleReloadHint({
  dataConsentGranted = false,
  supportedPage = false,
  videoFound = false,
  videoId = "",
  source = "youtube",
  bridgeReady = false,
  subtitlesVisible = null,
  trackFound = false,
  trackPending = false,
  error = ""
} = {}) {
  return dataConsentGranted === true && supportedPage === true && videoFound === true && Boolean(videoId) &&
    source === "youtube" && bridgeReady === true && subtitlesVisible === true &&
    trackFound !== true && trackPending !== true && !error;
}
