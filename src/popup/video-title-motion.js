/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export const VIDEO_TITLE_START_DELAY_MS = 500;
export const VIDEO_TITLE_END_PAUSE_MS = 1200;
const SCROLL_PIXELS_PER_SECOND = 38;

export function getVideoTitleMotion(distance) {
  const pixels = Math.max(0, Number(distance) || 0);
  const scrollDurationMs = Math.max(1800, pixels / SCROLL_PIXELS_PER_SECOND * 1000);
  const cycleDurationMs = scrollDurationMs + VIDEO_TITLE_END_PAUSE_MS;
  return {
    scrollDurationMs,
    cycleDurationMs,
    endOffset: scrollDurationMs / cycleDurationMs
  };
}
