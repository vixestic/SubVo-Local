/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export function readCaptionVisibility(button) {
  const value = button?.getAttribute?.("aria-pressed");
  if (value !== "true" && value !== "false") return null;
  return value === "true";
}

export function hasPlayableSubtitles({
  source,
  videoId,
  trackVideoId,
  trackKey,
  trackPending,
  cuesByKey,
  phrases,
  minimumPhraseCount,
  fileTrack
}) {
  if (source === "file") {
    return Boolean(fileTrack?.videoId === videoId && fileTrack.phrases?.length);
  }
  return Boolean(
    videoId && trackVideoId === videoId && trackKey && !trackPending &&
    cuesByKey?.size > 0 && phrases?.length >= minimumPhraseCount
  );
}

// Player CC visibility is deliberately not part of this decision.
export function canDispatchSubtitleQueue({
  sessionActive,
  sessionReady,
  cueDispatchPending,
  seeking,
  seekCompletePending,
  enabled,
  hasVideo,
  userPaused,
  prepareWhilePaused = false,
  trackAvailable,
  phraseCount
}) {
  return Boolean(
    sessionActive && sessionReady && !cueDispatchPending && !seeking &&
    !seekCompletePending && enabled && hasVideo && (!userPaused || prepareWhilePaused) &&
    trackAvailable && phraseCount > 0
  );
}
