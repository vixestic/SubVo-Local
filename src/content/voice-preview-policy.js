/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export function shouldResumeVoicePreview({
  sameVideo,
  ownsPause,
  allowResume,
  userIntentChanged,
  videoPaused,
  videoEnded
}) {
  return sameVideo === true && ownsPause === true && allowResume !== false &&
    userIntentChanged !== true && videoPaused === true && videoEnded !== true;
}
