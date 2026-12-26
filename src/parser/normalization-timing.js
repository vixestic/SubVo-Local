/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { cleanCaptionText } from "./captions.js";

const letterOrDigit = /[\p{L}\p{Nd}]/u;

// A removed tag, aside or run of whitespace separates words at most once.
// Keep the space following leading punctuation (", молодой господин.").
export function speechWeight(text, spaceBefore = false) {
  let weight = 0;
  let space = spaceBefore;
  for (const char of text) {
    if (/\s/u.test(char)) space = true;
    else if (letterOrDigit.test(char)) {
      weight += space ? 1.5 : 1;
      space = false;
    }
  }
  return weight;
}

const roundTime = seconds => Math.round(seconds * 1000) / 1000;

// Use shared cumulative boundaries. Reserve a millisecond per remaining
// part where possible. For shorter inputs fall back to unrounded fractions.
export function distributeTime(start, end, weights) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (!total) return [];
  const boundaries = [start];
  const duration = end - start;
  const canRound = Math.round(duration * 1e6) >= weights.length * 1000;
  let sum = 0;
  for (let i = 0; i < weights.length - 1; i++) {
    sum += weights[i];
    const point = start + duration * sum / total;
    const minimum = roundTime(boundaries.at(-1) + 0.001);
    const maximum = roundTime(end - (weights.length - i - 1) * 0.001);
    boundaries.push(canRound ? Math.max(minimum, Math.min(maximum, roundTime(point))) : point);
  }
  boundaries.push(end);
  return boundaries;
}

// A timestamp belongs to the start of a matching segment only. A sentence
// inside a segment has no separate offset. Keep valid partial anchors too.
export function segmentOffsets(cue, text) {
  const offsets = new Map();
  let cursor = 0;
  let previous = -1;
  for (const segment of cue.sourceSegments ?? []) {
    const token = cleanCaptionText(segment.text, { preserveTrailing: true });
    if (!token) continue;
    const position = text.indexOf(token, cursor);
    if (position < 0) continue;
    cursor = position + token.length;
    const offset = segment.offset;
    if (!Number.isFinite(offset) || offset < 0 || offset <= previous || cue.start + offset >= cue.end) continue;
    offsets.set(position, cue.start + offset);
    previous = offset;
  }
  return offsets;
}

export function timeParts(parts, start, end, offsets) {
  if (!parts.length) return;
  const first = offsets.get(parts[0].from);
  const anchors = [{ index: 0, time: first >= start && first < end ? first : start }];
  for (let i = 1; i < parts.length; i++) {
    const time = offsets.get(parts[i].from);
    if (time > anchors.at(-1).time && time < end) anchors.push({ index: i, time });
  }
  anchors.push({ index: parts.length, time: end });
  for (let i = 1; i < anchors.length; i++) {
    const left = anchors[i - 1], right = anchors[i];
    const group = parts.slice(left.index, right.index);
    const times = distributeTime(left.time, right.time, group.map(part => part.weight));
    for (const [index, part] of group.entries()) {
      part.start = times[index];
      part.end = times[index + 1];
      part.timingEstimated = group.length > 1 || offsets.get(part.from) !== part.start;
    }
  }
}
