/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { LIMITS } from "../shared/protocol.js";

export function indexAtTime(cues, currentTime) {
  if (!Array.isArray(cues) || cues.length === 0) return 0;
  const time = Math.max(0, Number(currentTime) || 0);
  let last = -1;
  for (let index = 0; index < cues.length; index += 1) {
    const cue = cues[index];
    if (cue.start <= time && cue.end > time) return index;
    if (cue.start > time) return index;
    last = index;
  }
  return last >= 0 ? cues.length : 0;
}

export function nextWindow(cues, currentTime, size) {
  const index = indexAtTime(cues, currentTime);
  return cues.slice(index, index + Math.max(1, Math.min(LIMITS.audioBufferMax, size)));
}

export function nearestCue(cues, currentTime) {
  return cues[indexAtTime(cues, currentTime)] ?? null;
}

export function earliestScheduledCue(readyItems, pendingItems, synthesizingCue) {
  return [readyItems?.[0], pendingItems?.[0], synthesizingCue]
    .filter((cue) => cue && Number.isFinite(cue.start))
    .sort((left, right) => left.start - right.start || (left.end ?? 0) - (right.end ?? 0))[0] ?? null;
}

export function cueNeedsPreparationPause(cue, currentTime, tolerance = 0.08) {
  return Boolean(cue && Number.isFinite(currentTime) && cue.start <= currentTime + tolerance);
}

export function shouldPauseForBuffer({
  playing,
  userPaused,
  speechActive,
  nextCue,
  currentTime,
  readyDue
}) {
  return Boolean(
    playing &&
    !userPaused &&
    !speechActive &&
    !readyDue &&
    cueNeedsPreparationPause(nextCue, currentTime)
  );
}

export function isJump(previousTime, currentTime, threshold = 1.25) {
  return (
    Number.isFinite(previousTime) &&
    Number.isFinite(currentTime) &&
    Math.abs(currentTime - previousTime) > threshold
  );
}

