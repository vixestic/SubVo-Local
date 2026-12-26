/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export function audioOffsetForCue(cue, currentTime, audioDuration, sampleRate) {
  const start = Number(cue?.start);
  const end = Number(cue?.end);
  const time = Number(currentTime);
  const duration = Number(audioDuration);
  const rate = Number(sampleRate);
  if (
    !Number.isFinite(start) || !Number.isFinite(end) || end <= start ||
    !Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0
  ) return 0;

  const progress = Math.max(0, Math.min(1, (time - start) / (end - start)));
  const lastSampleOffset = Number.isFinite(rate) && rate > 0
    ? Math.max(0, duration - 1 / rate)
    : duration;
  return Math.max(0, Math.min(lastSampleOffset, progress * duration));
}
