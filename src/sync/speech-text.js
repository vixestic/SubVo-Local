/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
// Ranges are recorded before segmentation so brackets can span several phrases.
export function bracketRanges(text, open, close) {
  const ranges = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === open) { if (depth++ === 0) start = i; }
    else if (text[i] === close && depth > 0 && --depth === 0) ranges.push([start, i + 1]);
  }
  return ranges;
}
export function speechOmissions(text, span, phrase) {
  const offset = span.start + text.slice(span.start, span.end).indexOf(phrase);
  const intersect = (ranges) => ranges.map(([a, b]) => [Math.max(0, a - offset), Math.min(phrase.length, b - offset)]).filter(([a, b]) => b > a);
  return { square: intersect(bracketRanges(text, "[", "]")), round: intersect(bracketRanges(text, "(", ")")) };
}
// Preserve character positions until source offsets and omission ranges have been applied.
export function maskSpeechOmissions(cue, settings = {}) {
  const text = String(cue.text ?? "");
  const ranges = cue.speechOmissions ?? { square: bracketRanges(text, "[", "]"), round: bracketRanges(text, "(", ")") };
  const removed = [...(settings.omitSquareBrackets !== false ? ranges.square : []), ...(settings.omitRoundBrackets !== false ? ranges.round : [])];
  if (!removed.length) return text;
  const chars = text.split("");
  for (const [start, end] of removed) chars.fill(" ", start, end);
  return chars.join("");
}

export function finishSpeechText(text) {
  return text.replace(/\s+/gu, " ").replace(/\s+([,.;:!?])/gu, "$1").trim();
}

export function prepareSpeechText(cue, settings = {}) {
  return finishSpeechText(maskSpeechOmissions(cue, settings));
}
