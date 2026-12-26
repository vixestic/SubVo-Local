/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { cleanCaptionText } from "./captions.js";
import { rawSentenceSpans } from "./segmenter.js";
import { distributeTime, segmentOffsets, speechWeight, timeParts } from "./normalization-timing.js";
import { finishSpeechText, maskSpeechOmissions } from "../sync/speech-text.js";
import { LIMITS } from "../shared/protocol.js";

const terminal = /[.!?…]["'»”’)}\]]*$/u;
const wordPattern = /[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu;
const ordinaryGap = 0.30;
const overlapLimit = 0.12;
const epsilon = 1e-8;
const roundSeconds = value => Math.round(value * 1e9) / 1e9;

function splitBlock(cue, block, settings, limit) {
  const start = Math.max(0, cue.start);
  const end = Math.min(limit, cue.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
  const text = cue.normalizationText ?? cleanCaptionText(cue.text, { preserveTrailing: true });
  const masked = maskSpeechOmissions({ text }, settings);
  const offsets = segmentOffsets(cue, text);
  const parts = [];
  let marks = "";
  let opener = "";
  // Punctuation before the first word has no share of the block's time.
  for (const span of rawSentenceSpans(masked, true)) {
    let raw = masked.slice(span.start, span.end);
    if (!parts.length) {
      const prefix = raw.match(/^[\s\p{S}]*([.!?…]+["'»”’)}\]]*)/u);
      if (prefix) {
        marks += prefix[1];
        raw = raw.slice(prefix[0].length);
      }
    }
    const value = raw.trim();
    if (!/[\p{L}\p{Nd}]/u.test(value)) {
      if (/^[«“‘"'(\[{*]+$/u.test(value)) {
        opener += value;
        continue;
      }
      const punctuation = value.replace(/[^.,;:!?…»”’)\]}]/gu, "");
      if (parts.length) parts.at(-1).text += punctuation;
      else marks += punctuation;
      continue;
    }
    const from = span.end - raw.trimStart().length;
    // Masking a long aside leaves spaces at its original character positions.
    // Compress those before the length check, retaining a map for timing cuts.
    const spoken = finishSpeechText(value);
    let positions;
    if (spoken !== value) {
      positions = [];
      let offset = 0;
      for (let i = 0; i < spoken.length; i++) {
        if (spoken[i] !== " ") while (offset < value.length && /\s/u.test(value[offset])) offset++;
        positions.push(from + offset++);
      }
      positions.push(from + value.length);
    }
    // A separator belongs to the following part, including at a length cut.
    const spaceBefore = parts.length > 0 && /^\s/u.test(raw);
    parts.push({
      block, from, to: from + value.length, text: spoken, positions,
      spaceBefore, weight: speechWeight(value, spaceBefore), offsets
    });
  }
  timeParts(parts, start, end, offsets);
  for (const part of parts) {
    part.baseStart = part.start;
    part.baseEnd = part.end;
  }
  if (marks) parts.unshift({ marks, block });
  if (cue.normalizationMarks) parts.push({ marks: cue.normalizationMarks, block });
  if (opener) parts.push({ opener, block });
  return parts;
}

function attachMarks(fragments) {
  const parts = [];
  let prefix = "";
  for (const part of fragments) {
    if (part.opener) {
      prefix += part.opener;
      continue;
    }
    if (!part.marks) {
      if (prefix) {
        part.prefix = prefix;
        prefix = "";
      }
      parts.push(part);
      continue;
    }
    const previous = parts.at(-1);
    if (!previous) continue;
    const marks = part.marks;
    const ending = previous.text.match(/([.!?…]+)["'»”’)}\]]*$/u);
    if (ending) {
      // Keep an entire run together, before any closing quotation mark.
      if (/^[.!?…]/u.test(marks) && !ending[1].endsWith(marks)) {
        const cut = ending.index + ending[1].length;
        previous.text = previous.text.slice(0, cut) + marks + previous.text.slice(cut);
      } else if (/^[,;:]+$/u.test(marks)) {
        prefix += marks + " ";
      }
    } else if (!previous.text.endsWith(marks)) {
      previous.text += marks;
    }
  }
  return parts;
}

function singleWord(text) {
  const words = text.match(wordPattern);
  return words?.length === 1 ? words[0] : "";
}

// Short replies and commands can stand on their own even in captions without
// capitals. A linking comma ("Он ответил / , да.") changes that reading.
const independent = /^(?:да|нет|стой|стоп|хватит|ладно|привет|пока|спасибо)$/iu;
// A preposition followed by a fresh clause is weak evidence across a pause.
const preposition = /^(?:у|в|на|от|до|по|с|к|для|без|из|около|после)$/iu;
const clauseStart = /^(?:я|мы|ты|вы|он|она|оно|они|просто|ведь|если|когда|почему|зачем)(?=\P{L}|$)/iu;

function boundaryAction(before, left, right, after, gap) {
  if (terminal.test(left.text) || /^[–—-]\s+/u.test(right.text) ||
      !/^[\s,;:–—«“"(\[-]*\p{Ll}/u.test(right.text)) return null;

  // A word already joined to its left is not an isolated opening word.
  const opening = before?.joinNext ? "" : singleWord(left.text);
  const closing = terminal.test(right.text) ? singleWord(right.text) : "";
  const punctuation = /[,;:]$/u.test(left.text) || /^[,;:]/u.test(right.text);
  if (!punctuation && (independent.test(opening) || independent.test(closing))) return null;
  const tail = before?.block === left.block && terminal.test(before.text);
  const head = after?.block === right.block;
  const close = gap <= ordinaryGap + epsilon;
  if (!close && preposition.test(opening) && clauseStart.test(right.text)) return null;

  // When both halves have their own cut, keep both cuts for a short bridge.
  // A longer silence than the two spoken parts is left before the new phrase.
  if (opening && tail && closing && head) {
    const duration = left.baseEnd - left.baseStart + right.baseEnd - right.baseStart;
    return gap <= duration + epsilon ? "join" : "forward";
  }
  const startsSentence = punctuation || /^[\p{Lu}\p{Nd}]/u.test(opening) || /\?$/u.test(right.text);
  if (opening && (tail || (!close && startsSentence))) return "forward";
  if (closing && (!close || head || /^,/u.test(right.text))) return "backward";
  return close ? "join" : null;
}

function safeOverlap(left, right, gap) {
  if (gap < -overlapLimit - epsilon || right.start <= left.start || right.end <= left.end) return false;
  const before = left.text.toLowerCase().match(wordPattern) ?? [];
  const after = right.text.toLowerCase().match(wordPattern) ?? [];
  return !before.includes(after[0]) && !after.includes(before.at(-1));
}

// Decide once per original boundary. Each link points forward, even when
// its first word in the right block is moved back in time.
function linkBoundary(parts, index, limit) {
  const left = parts[index], right = parts[index + 1];
  if (right.block !== left.block + 1) return;
  // The original cuts include reliable segment offsets, never a prior move.
  const gap = right.baseStart - left.baseEnd;
  const before = parts[index - 1], after = parts[index + 2];
  const action = boundaryAction(before, left, right, after, gap);
  if (!action) return;
  if (gap < -epsilon) {
    if (!safeOverlap(left, right, gap)) return;
    if (right.start < left.end) {
      right.start = left.end;
      right.timingEstimated = true;
      right.offsets = null;
    }
    left.joinNext = true;
    return;
  }
  // Preserve the source pause when taking a timed slice out of a block.
  // The neighbouring slice already ends/starts at the shared cut.
  if (action === "forward") {
    const start = roundSeconds(right.start - (left.baseEnd - left.baseStart));
    if (start < 0 || (before && start + epsilon < before.end) || start >= right.start || right.start > limit) return;
    left.start = start;
    left.end = right.start;
    if (gap > epsilon) {
      left.offsets = null;
      left.timingEstimated = true;
    }
  } else if (action === "backward") {
    const end = roundSeconds(left.end + (right.baseEnd - right.baseStart));
    if (end > limit || (after && end > after.start + epsilon) || end <= left.end) return;
    right.start = left.end;
    right.end = end;
    if (gap > epsilon) {
      right.offsets = null;
      right.timingEstimated = true;
    }
  }
  left.joinNext = true;
}

function groupParts(parts) {
  const groups = [];
  let group;
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i - 1]?.joinNext) {
      group = [];
      groups.push(group);
    }
    group.push(parts[i]);
  }
  return groups;
}

// Scan a bounded window, not the entire remaining track at every cut.
function lengthSpans(text) {
  const result = [];
  let start = 0;
  while (start < text.length) {
    const window = text.slice(start, start + LIMITS.phraseChars + 1);
    const words = [...window.matchAll(wordPattern)];
    const max = Math.min(LIMITS.phraseChars, words[LIMITS.phraseWords]?.index ?? window.length);
    if (start + max >= text.length) {
      result.push({ start, end: text.length });
      break;
    }
    const prefix = window.slice(0, max + 1);
    const natural = [...prefix.matchAll(/[,;:—–](?=\s)/gu)].at(-1);
    let cut = natural && natural.index >= max * 0.58 ? natural.index + 1 : prefix.search(/\s\S*$/u);
    if (cut <= 0) {
      const mark = [...window.slice(0, max).matchAll(/[,;:—–]/gu)].at(-1);
      if (mark) cut = mark.index + 1;
      else {
        const next = text.indexOf(" ", start + max);
        cut = next < 0 ? text.length - start : next - start;
      }
    }
    const end = start + cut;
    result.push({ start, end });
    start = end;
    while (/\s/u.test(text[start] ?? "")) start++;
  }
  return result;
}

function joinGroup(group) {
  const chunks = [];
  let length = 0;
  for (const part of group) {
    let value = part.text;
    const last = chunks.at(-1)?.at(-1);
    if (last && /[,;:]/u.test(last) && last === value[0]) {
      value = value.slice(1).trimStart();
      part.trimmed = part.text.length - value.length;
    }
    if (last && !/^[,;:.!?…»”’)\]}]/u.test(value) && !/[«“‘(\[{]/u.test(last)) {
      chunks.push(" ");
      length++;
    }
    // Untimed opening punctuation belongs to the next word, but is outside
    // its source character range (used for segment timing and resuming).
    if (part.prefix) {
      chunks.push(part.prefix);
      length += part.prefix.length;
    }
    part.at = length;
    chunks.push(value);
    length += value.length;
    part.until = length;
  }
  return chunks.join("");
}

// Intersect length cuts with original timed slices in a single forward pass.
// Only a slice actually crossed by a cut needs its duration divided again.
function assignSliceTimes(group, text, spans) {
  let cursor = 0;
  for (const part of group) {
    while (cursor + 1 < spans.length && spans[cursor].end <= part.at) cursor++;
    const slices = [];
    for (let i = cursor; i < spans.length && spans[i].start < part.until; i++) {
      const span = spans[i];
      const start = Math.max(part.at, span.start);
      const end = Math.min(part.until, span.end);
      const raw = text.slice(start, end);
      const weight = speechWeight(raw, start === part.at ? part.spaceBefore : /\s/u.test(text[start - 1]));
      if (!weight) continue;
      const first = start - part.at + (part.trimmed ?? 0);
      const last = end - part.at + (part.trimmed ?? 0);
      const from = part.positions?.[first] ?? part.from + first;
      const to = Math.min(part.to, part.positions?.[last] ?? part.from + last);
      slices.push({ span, from, to, weight });
    }
    if (slices.length > 1) timeParts(slices, part.start, part.end, part.offsets ?? new Map());
    for (const piece of slices) {
      const span = piece.span;
      span.startTime ??= piece.start ?? part.start;
      span.endTime = piece.end ?? part.end;
      span.estimated ||= part.timingEstimated || piece.timingEstimated === true;
      span.sourceStart ??= { block: part.block, offset: piece.from };
      span.sourceEnd = { block: part.block, offset: piece.to };
    }
  }
}

function splitGroup(group) {
  const text = joinGroup(group);
  const spans = lengthSpans(text);
  assignSliceTimes(group, text, spans);
  const phrases = [];
  for (const span of spans) {
    const value = finishSpeechText(text.slice(span.start, span.end));
    if (!span.sourceStart) {
      if (phrases.length) phrases.at(-1).text += value;
      continue;
    }
    const { sourceStart, sourceEnd } = span;
    phrases.push({
      id: "n:" + sourceStart.block + ":" + sourceStart.offset + ":" + sourceEnd.block + ":" + sourceEnd.offset,
      text: value, start: span.startTime, end: span.endTime,
      sourceStart, sourceEnd, timingEstimated: Boolean(span.estimated)
    });
  }
  return phrases;
}

// A move may only consume time within its original group. If a source
// offset makes a chain invalid, keep the independent timed sentences.
function validatedGroup(group) {
  const result = splitGroup(group);
  const start = group[0].baseStart, end = group.at(-1).baseEnd;
  if (result.length && result.every((cue, index) =>
    cue.start >= start - epsilon && cue.end <= end + epsilon && cue.end > cue.start &&
    (!index || cue.start >= result[index - 1].end))) return result;
  return group.flatMap(part => splitGroup([{
    ...part, trimmed: 0, start: part.baseStart, end: part.baseEnd
  }]));
}

// Sorting contradictory timestamps can swap words. Pool only nested or
// out-of-order intervals. Small successive overlaps keep their own starts.
function resolveOverlaps(phrases) {
  if (!phrases.some((part, i) => i && part.start < phrases[i - 1].end - epsilon)) return;
  const runs = [];
  for (const [index, part] of phrases.entries()) {
    let { start, end } = part;
    let first = index;
    while (runs.length && (start <= runs.at(-1).start || end <= runs.at(-1).end)) {
      const previous = runs.pop();
      first = previous.first;
      start = Math.min(start, previous.start);
      end = Math.max(end, previous.end);
    }
    runs.push({ first, last: index, start, end });
  }
  for (const [i, run] of runs.entries()) {
    const { first, last, start } = run;
    const end = Math.min(run.end, runs[i + 1]?.start ?? Infinity);
    if (first === last) {
      if (end < run.end) {
        phrases[first].end = end;
        phrases[first].timingEstimated = true;
      }
      continue;
    }
    const weights = phrases.slice(first, last + 1).map(part => speechWeight(part.text));
    const times = distributeTime(start, end, weights);
    for (let j = first; j <= last; j++) {
      phrases[j].start = times[j - first];
      phrases[j].end = times[j - first + 1];
      phrases[j].timingEstimated = true;
    }
  }
}

export function normalizeSpeechCues(cues, settings = {}, videoDuration = Infinity) {
  const limit = Number.isFinite(videoDuration) && videoDuration > 0 ? videoDuration : Infinity;
  const fragments = cues.flatMap((cue, index) => splitBlock(cue, index, settings, limit));
  const parts = attachMarks(fragments);
  for (let i = 0; i + 1 < parts.length; i++) linkBoundary(parts, i, limit);
  const phrases = groupParts(parts).flatMap(validatedGroup);
  resolveOverlaps(phrases);
  return phrases;
}
