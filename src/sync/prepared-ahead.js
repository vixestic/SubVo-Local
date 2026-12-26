/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export function preparedPrefixEnd(phrases, currentTime, activeCue, readyCues, duration) {
  const total = Number(duration);
  const time = Number(currentTime);
  if (!Array.isArray(phrases) || !Number.isFinite(total) || total <= 0 || !Number.isFinite(time)) {
    return null;
  }
  const position = Math.max(0, Math.min(total, time));
  if (position >= total) return null;

  const readyIds = new Set((Array.isArray(readyCues) ? readyCues : [])
    .map((cue) => cue?.id)
    .filter((id) => typeof id === "string"));
  if (typeof activeCue?.id === "string") readyIds.add(activeCue.id);

  let index = phrases.findIndex((cue) =>
    Number.isFinite(cue?.start) && Number.isFinite(cue?.end) && cue.end > position
  );
  if (index < 0) return null;

  let end = position;
  let found = false;
  for (; index < phrases.length; index += 1) {
    const cue = phrases[index];
    if (!cue || !Number.isFinite(cue.start) || !Number.isFinite(cue.end) || cue.end <= cue.start) break;
    if (!readyIds.has(cue.id)) break;
    const cueEnd = Math.min(total, Math.max(0, cue.end));
    if (cueEnd <= position) continue;
    found = true;
    end = Math.max(end, cueEnd);
  }
  return found && end > position ? end : null;
}

export function shouldResumePreparedPause({
  enabled,
  pauseOwner,
  userPaused,
  seeking,
  currentTime,
  preparedEnd
}) {
  return Boolean(
    enabled &&
    pauseOwner &&
    pauseOwner !== "error" &&
    !userPaused &&
    !seeking &&
    Number.isFinite(Number(currentTime)) &&
    Number.isFinite(Number(preparedEnd)) &&
    Number(preparedEnd) > Number(currentTime)
  );
}
