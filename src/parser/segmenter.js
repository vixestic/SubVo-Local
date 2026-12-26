/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { speechOmissions } from "../sync/speech-text.js";
import { LIMITS } from "../shared/protocol.js";
import { cleanCaptionText } from "./captions.js";

const ABBREVIATIONS = new Set([
  "т.д.", "т.п.", "т.е.", "т.к.", "и т.д.", "и т.п.", "др.", "г.", "гг.",
  "ул.", "д.", "им.", "стр.", "рис.", "см.", "проф.", "акад.", "руб.",
  "коп.", "тыс.", "млн.", "млрд.", "обл.", "пос.", "пер.", "кв."
]);
const CLOSERS = new Set(['"', "'", "»", "”", "’", ")", "]", "}"]);

export function countWords(text) {
  return (String(text).match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu) ?? []).length;
}

function isInitialBefore(text, dot) {
  const before = text.slice(0, dot + 1);
  const initialGroup = /(?:^|[\s«(])(?:[А-ЯЁ]\.){1,3}$/u.test(before);
  const after = text.slice(dot + 1);
  return initialGroup && (/^\s+[А-ЯЁ][а-яё]/u.test(after) || /^\s*[А-ЯЁ]\.(?:\s|$)/u.test(after));
}

function isAbbreviationBefore(text, dot) {
  const prefix = text.slice(0, dot + 1).toLocaleLowerCase("ru-RU");
  const token = prefix.match(/(?:^|\s)([а-яё]+(?:\.[а-яё]+)*\.)$/u)?.[1];
  if (!token || !ABBREVIATIONS.has(token)) return false;
  if (token === "г." && /\d\s+г\.$/iu.test(text.slice(0, dot + 1))) return false;
  return true;
}

function protectedDot(text, index) {
  const before = text.slice(Math.max(0, index - 25), index + 1);
  const after = text.slice(index + 1, index + 32);
  if (/(?:^|[\s«(])(?:[А-ЯЁ]\.){1,3}$/u.test(before) && /^[А-ЯЁ](?:\.|[а-яё])/u.test(after)) return true;
  if (/(?:^|\s)т\.$/iu.test(before) && /^\s*[дпек]\./iu.test(after)) return true;
  const common = /(?:^|\s)(?:т\.\s*[дпек]|др|тыс|млн|млрд|руб|коп|гг?)\.$/iu.test(before);
  if (common) return !/^\s+["«(]*\p{Lu}/u.test(after);
  return isInitialBefore(before + after, before.length - 1) || isAbbreviationBefore(before, before.length - 1);
}

export function rawSentenceSpans(text, normalize = false) {
  const spans = [];
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char !== "." && char !== "!" && char !== "?" && char !== "…") continue;
    if (char === "." && /\d/.test(text[index - 1] ?? "") && /\d/.test(text[index + 1] ?? "")) {
      continue;
    }
    if (char === "." && (normalize ? protectedDot(text, index) :
      isInitialBefore(text, index) || isAbbreviationBefore(text, index))) continue;
    if (char === "." && text[index + 1] === ".") {
      while (text[index + 1] === ".") index += 1;
    }
    if (normalize) while (/[.!?…]/u.test(text[index + 1] ?? "")) index += 1;
    while (CLOSERS.has(text[index + 1])) index += 1;
    // A caption can omit the space after a whole run of stops ("?!ю").
    // Decimal points, initials and abbreviations were protected above.
    const next = text[index + 1];
    if (next && !/\s/u.test(next) && !(normalize && /\p{L}/u.test(next))) continue;
    const end = index + 1;
    if (normalize || cleanCaptionText(text.slice(start, end))) spans.push({ start, end });
    start = end;
  }
  if (normalize ? text.slice(start).trim() : cleanCaptionText(text.slice(start))) spans.push({ start, end: text.length });
  return spans;
}

function splitLongSpan(text, span) {
  const raw = text.slice(span.start, span.end);
  if (raw.length <= LIMITS.phraseChars && countWords(raw) <= LIMITS.phraseWords) return [span];
  const pieces = [];
  let from = 0;
  while (from < raw.length) {
    const remaining = raw.slice(from);
    const maxLength = Math.min(LIMITS.phraseChars, remaining.length);
    const words = [...remaining.matchAll(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu)];
    const wordLimited = words.length > LIMITS.phraseWords
      ? words[LIMITS.phraseWords].index
      : remaining.length;
    const maxAt = Math.min(maxLength, wordLimited);
    if (maxAt === remaining.length) {
      pieces.push({ start: span.start + from, end: span.end });
      break;
    }
    const minAt = Math.min(maxAt, Math.round(maxAt * 0.58));
    const separators = /[,;:—–](?=\s|$)/gu;
    const breaks = [...remaining.matchAll(separators)].map((item) => item.index + 1);
    let cut = breaks.filter((point) => point >= minAt && point <= maxAt).at(-1);
    if (!cut) {
      const prefix = remaining.slice(0, maxAt + 1);
      const wordBoundary = prefix.lastIndexOf(" ");
      cut = wordBoundary > 0 ? wordBoundary : maxAt;
    }
    while (/\s/u.test(remaining[cut] ?? "")) cut += 1;
    if (cut <= 0) cut = Math.min(remaining.length, maxAt);
    const absoluteCut = from + cut;
    pieces.push({ start: span.start + from, end: span.start + absoluteCut });
    from = absoluteCut;
  }
  return pieces.filter((part) => cleanCaptionText(text.slice(part.start, part.end)));
}

function nearestSourceOffset(cue, charIndex, fullText) {
  if (!cue.sourceSegments?.length) return null;
  let offset = 0;
  for (const segment of cue.sourceSegments) {
    const segmentText = cleanCaptionText(segment.text);
    const position = fullText.indexOf(segmentText, offset);
    const actualPosition = position < 0 ? offset : position;
    const end = actualPosition + segmentText.length;
    if (
      charIndex >= actualPosition &&
      charIndex < end &&
      Number.isFinite(segment.offset) &&
      segment.offset >= 0
    ) {
      return { offset: segment.offset, speaker: segment.speaker };
    }
    offset = Math.max(offset, end);
  }
  return null;
}

function sourceTimedPhraseSpans(cue, text, spans) {
  if (!cue.sourceSegments?.some((segment) => Number.isFinite(segment.offset))) return null;
  const starts = spans.map((span) => {
    const leadingSpace = text.slice(span.start, span.end).search(/\S/u);
    return nearestSourceOffset(cue, span.start + Math.max(0, leadingSpace), text);
  });
  if (starts.some((value) => !value)) return null;
  const offsets = starts.map((value) => value.offset);
  if (offsets.some((value, index) => index && value <= offsets[index - 1])) return null;
  return spans.map((span, index) => ({
    span,
    start: cue.start + offsets[index],
    end: cue.start + (offsets[index + 1] ?? cue.end - cue.start),
    speaker: starts[index].speaker || cue.speaker || ""
  }));
}

function splitAtSpeakerChanges(cue, text, spans) {
  const entries = [];
  let cursor = 0;
  for (const segment of cue.sourceSegments ?? []) {
    const segmentText = cleanCaptionText(segment.text);
    if (!segmentText) continue;
    const found = text.indexOf(segmentText, cursor);
    const start = found < 0 ? cursor : found;
    const end = start + segmentText.length;
    entries.push({ start, end, speaker: cleanCaptionText(segment.speaker) });
    cursor = Math.max(cursor, end);
  }
  const boundaries = new Set();
  let previousSpeaker = "";
  for (const entry of entries) {
    if (entry.speaker && previousSpeaker && entry.speaker !== previousSpeaker) {
      boundaries.add(entry.start);
    }
    if (entry.speaker) previousSpeaker = entry.speaker;
  }
  if (!boundaries.size) return spans;
  return spans.flatMap((span) => {
    const inside = [...boundaries].filter((point) => point > span.start && point < span.end).sort((a, b) => a - b);
    const points = [span.start, ...inside, span.end];
    return points.slice(0, -1).map((start, index) => ({ start, end: points[index + 1] }));
  });
}

function speakerForSpan(cue, text, span) {
  let cursor = 0;
  for (const segment of cue.sourceSegments ?? []) {
    const segmentText = cleanCaptionText(segment.text);
    if (!segmentText) continue;
    const found = text.indexOf(segmentText, cursor);
    const start = found < 0 ? cursor : found;
    const end = start + segmentText.length;
    cursor = Math.max(cursor, end);
    if (span.start >= start && span.start < end && segment.speaker) {
      return cleanCaptionText(segment.speaker);
    }
  }
  return cue.speaker || "";
}

function estimatedPhraseWeight(text, span) {
  const phrase = cleanCaptionText(text.slice(span.start, span.end));
  const words = countWords(phrase);
  const letters = (phrase.match(/[\p{L}\p{N}]/gu) ?? []).length;
  const commas = (phrase.match(/[,;]/gu) ?? []).length;
  const clauses = (phrase.match(/[:—–]/gu) ?? []).length;
  const sentenceEnds = (phrase.match(/[.!?…]+["'»”’)}\]]*$/u) ?? []).length;
  return Math.max(1, words * 0.72 + letters / 18 + commas * 0.32 + clauses * 0.5 + sentenceEnds * 0.8);
}

function distributeEstimatedDurations(text, spans, duration) {
  const weights = spans.map((span) => estimatedPhraseWeight(text, span));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const minimum = Math.min(0.32, duration / spans.length);
  const canUseMinimum = duration >= 0.32 * spans.length;
  const remaining = Math.max(0, duration - minimum * spans.length);
  return weights.map((weight) =>
    canUseMinimum
      ? minimum + remaining * (weight / totalWeight)
      : duration * (weight / totalWeight)
  );
}

export function segmentCue(cue, block) {
  const text = cleanCaptionText(cue?.text);
  const start = Number(cue?.start);
  const end = Number(cue?.end);
  if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
  const sentenceSpans = rawSentenceSpans(text);
  const initialSpans = sentenceSpans.flatMap((span) => splitLongSpan(text, span));
  const spans = splitAtSpeakerChanges(cue, text, initialSpans);
  if (!spans.length) return [];

  const sourceTimed = sourceTimedPhraseSpans(cue, text, spans);
  if (sourceTimed) {
    return sourceTimed
      .map(({ span, start: partStart, end: partEnd, speaker }, index) => ({
        ...sourceRange(block, span),
        id: start.toFixed(3) + ":" + index + ":" + span.start,
        start: Math.max(start, Math.min(end, partStart)),
        end: Math.min(end, Math.max(partEnd, partStart + 0.02)),
        text: cleanCaptionText(text.slice(span.start, span.end)),
        speechOmissions: speechOmissions(text, span, cleanCaptionText(text.slice(span.start, span.end))),
        speaker,
        timingEstimated: false
      }))
      .filter((part) => part.end > part.start);
  }

  const durations = distributeEstimatedDurations(text, spans, end - start);
  let offset = 0;
  return spans.map((span, index) => {
    const duration = index === spans.length - 1
      ? end - start - offset
      : durations[index];
    const part = {
      ...sourceRange(block, span),
      id: start.toFixed(3) + ":" + index + ":" + span.start,
      start: start + offset,
      end: start + offset + duration,
      text: cleanCaptionText(text.slice(span.start, span.end)),
      speechOmissions: speechOmissions(text, span, cleanCaptionText(text.slice(span.start, span.end))),
      speaker: speakerForSpan(cue, text, span),
      timingEstimated: true
    };
    offset += duration;
    return part;
  });
}

function sourceRange(block, span) {
  if (!Number.isInteger(block)) return {};
  return { sourceStart: { block, offset: span.start }, sourceEnd: { block, offset: span.end } };
}

export function segmentCues(cues) {
  return cues.flatMap((cue, block) => segmentCue(cue, block)).sort((a, b) => a.start - b.start || a.end - b.end);
}

