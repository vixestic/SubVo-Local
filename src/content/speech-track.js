/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { normalizeSpeechCues } from "../parser/subtitle-normalization.js";
import { maskSpeechOmissions, prepareSpeechText } from "../sync/speech-text.js";
import { indexAtTime } from "../sync/timeline.js";

// Keep playback separate from both versions of the export (source and segmented).
export function prepareTrackSpeech(cues, phrases, settings, duration) {
  if (settings.normalizeSubtitles) return normalizeSpeechCues(cues, settings, duration);
  return phrases.map(cue => ({ ...cue, text: prepareSpeechText(cue, settings) }))
    .filter(cue => /[\p{L}\p{N}]/u.test(cue.text));
}

const compare = (a, b) => a.block - b.block || a.offset - b.offset;

// A rebuilt phrase can straddle the last completed source span. Count the
// already spoken letters in this prefix only, using the NEW omission rules.
// Ignore differences in whitespace and punctuation between the two layouts.
function unspokenSuffix(phrase, completed, cues, settings) {
  let skip = 0;
  for (let i = phrase.sourceStart.block; i <= completed.block; i++) {
    const cue = cues[i];
    if (!cue) return phrase.text;
    const text = settings.normalizeSubtitles ? cue.normalizationText ?? cue.text : cue.text;
    const masked = maskSpeechOmissions({ text }, settings);
    const from = i === phrase.sourceStart.block ? phrase.sourceStart.offset : 0;
    const to = i === completed.block ? completed.offset : masked.length;
    skip += masked.slice(from, to).match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  }
  if (!skip) return phrase.text;
  for (const match of phrase.text.matchAll(/[\p{L}\p{N}]/gu)) {
    if (skip-- === 0) return phrase.text.slice(match.index);
  }
  return "";
}

export function resumeSpeech(phrases, currentTime, completed, cues, settings) {
  let index = indexAtTime(phrases, currentTime);
  while (completed && phrases[index]?.sourceEnd) {
    const phrase = phrases[index];
    if (compare(phrase.sourceStart, completed) >= 0) break;
    if (compare(phrase.sourceEnd, completed) > 0) {
      const text = unspokenSuffix(phrase, completed, cues, settings);
      if (text) return { index, partial: { ...phrase, text, start: Math.max(phrase.start, currentTime) } };
    }
    index++;
  }
  return { index, partial: null };
}
