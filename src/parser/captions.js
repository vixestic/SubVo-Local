/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
const ENTITY_RE = /&(?:amp|lt|gt|quot|apos|nbsp|#39|#x[0-9a-f]{1,6}|#[0-9]{1,7});/gi;
const TIME_RE = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})$/;
const MAX_LINE = 8_000;
const SUPPORTED_FORMATS = new Set(["json3", "vtt", "srt", "srv1", "srv2", "srv3", "ttml", "xml"]);

function decodeEntity(entity) {
  const named = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&apos;": "'",
    "&#39;": "'",
    "&nbsp;": " "
  };
  const direct = named[entity.toLowerCase()];
  if (direct !== undefined) return direct;
  const numeric = /^&#(?:x([\da-f]+)|(\d+));$/i.exec(entity);
  if (!numeric) return entity;
  const code = Number.parseInt(numeric[1] ?? numeric[2], numeric[1] ? 16 : 10);
  try {
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  } catch {
    return "";
  }
}

export function cleanCaptionText(value, { preserveTrailing = false } = {}) {
  const text = String(value ?? "")
    .slice(0, MAX_LINE)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(ENTITY_RE, decodeEntity)
    .replace(/\u200b|\u200e|\u200f|\ufeff/g, "")
    .replace(/[♪♫♬♩]/gu, "")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\s+([,.;:!?])/gu, "$1");
  if (preserveTrailing) return text.trim();
  return text
    .replace(/[,;:]+(?=\s*(?:[.!?…]|$))/gu, "")
    .replace(/([.!?…])(?:\s*[,;:])+/gu, "$1")
    .trim();
}

function parseTime(value) {
  const match = TIME_RE.exec(String(value).trim());
  if (!match) return NaN;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number((match[4] + "00").slice(0, 3));
  if (minutes > 59 || seconds > 59) return NaN;
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

function makeCue(start, end, text, extra = {}, { retainSourceText = false } = {}) {
  const original = String(extra.rawText ?? text ?? "");
  const clean = cleanCaptionText(text);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  if (!clean) {
    // The ordinary cleaner drops a stand-alone comma. Keep it available to
    // speech recovery without inserting a new row in either export.
    const mark = cleanCaptionText(original, { preserveTrailing: true });
    return !retainSourceText && /^[,;:]+$/u.test(mark) ? { start, end, text: "", mark } : null;
  }
  const cue = {
    start,
    end,
    text: clean,
    speaker: typeof extra.speaker === "string" ? cleanCaptionText(extra.speaker) : "",
    sourceSegments: Array.isArray(extra.sourceSegments)
      ? extra.sourceSegments
          .map((item) => ({
            text: cleanCaptionText(item.text),
            offset: Number(item.offset),
            speaker: typeof item.speaker === "string" ? cleanCaptionText(item.speaker) : ""
          }))
          .filter((item) => item.text)
      : []
  };
  if (retainSourceText) cue.rawText = original;
  // A line break may separate words, and a trailing comma can belong inside a
  // restored sentence. Keep the legacy display/export text exactly as before.
  if (!retainSourceText && (extra.normalizationText != null || original.includes("\n") || /[,;:]\s*(?:<[^>]+>\s*)*$/u.test(original))) {
    const normalized = cleanCaptionText(extra.normalizationText ?? original, { preserveTrailing: true });
    if (normalized !== clean) cue.normalizationText = normalized;
  }
  return cue;
}

function parseJson3(payload, options) {
  const data = typeof payload === "string" ? JSON.parse(payload) : payload;
  if (!data || !Array.isArray(data.events)) throw new Error("JSON3 captions do not contain events");
  const cues = [];
  for (const event of data.events.slice(0, 30_000)) {
    const start = Number(event?.tStartMs) / 1000;
    const duration = Number(event?.dDurationMs) / 1000;
    if (!Number.isFinite(start) || !Number.isFinite(duration) || duration <= 0) continue;
    if (!Array.isArray(event.segs)) continue;
    const sourceSegments = event.segs
      .map((segment) => ({
        text: String(segment?.utf8 ?? ""),
        offset: Number(segment?.tOffsetMs) / 1000,
        speaker: segment?.speaker_id ?? segment?.speakerId ?? segment?.speaker ?? ""
      }))
      .filter((segment) => cleanCaptionText(segment.text));
    const text = sourceSegments.map((segment) => segment.text).join("");
    const full = sourceSegments.length === event.segs.length ? text : event.segs.map(segment => segment?.utf8 ?? "").join("");
    const cue = makeCue(start, start + duration, text, {
      speaker: event?.speaker_id ?? event?.speakerId ?? event?.speaker ?? "",
      normalizationText: full === text ? undefined : full,
      rawText: text || full,
      sourceSegments
    }, options);
    if (cue) cues.push(cue);
  }
  return cues;
}

function parseVttRuns(lines) {
  const runs = [];
  for (const line of lines) {
    const re = /<v(?:\.[^ >]+)*\s+([^>]*)>([\s\S]*?)<\/v>/gi;
    let last = 0;
    let match;
    while ((match = re.exec(line))) {
      const prefix = line.slice(last, match.index);
      if (cleanCaptionText(prefix)) runs.push({ text: prefix, speaker: "" });
      runs.push({ text: match[2], speaker: cleanCaptionText(match[1]) });
      last = re.lastIndex;
    }
    const suffix = line.slice(last);
    if (cleanCaptionText(suffix)) runs.push({ text: suffix, speaker: "" });
  }
  return runs;
}

function parseVtt(text, options) {
  const lines = String(text).replace(/^\uFEFF/, "").replace(/\r/g, "").split("\n");
  const cues = [];
  let index = 0;
  while (index < lines.length) {
    let timingIndex = index;
    if (!lines[timingIndex].includes("-->") && lines[timingIndex + 1]?.includes("-->")) timingIndex += 1;
    const match =
      /^\s*((?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3})\s+-->\s+((?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3})/.exec(
        lines[timingIndex] ?? ""
      );
    if (!match) {
      index += 1;
      continue;
    }
    const start = parseTime(match[1]);
    const end = parseTime(match[2]);
    index = timingIndex + 1;
    const cueLines = [];
    while (index < lines.length && lines[index].trim()) cueLines.push(lines[index++]);
    const runs = parseVttRuns(cueLines);
    const textValue = runs.length ? runs.map((run) => run.text).join("") : cueLines.join("\n");
    const speakerNames = [...new Set(runs.map((run) => run.speaker).filter(Boolean))];
    const cue = makeCue(start, end, textValue, {
      speaker: speakerNames.length === 1 ? speakerNames[0] : "",
      rawText: cueLines.join("\n")
    }, options);
    if (cue) {
      cue.sourceSegments = runs
        .filter((run) => cleanCaptionText(run.text))
        .map((run) => ({ text: run.text, offset: NaN, speaker: run.speaker }));
      cues.push(cue);
    }
    index += 1;
  }
  return cues;
}

function parseSrt(text, options) {
  const blocks = String(text).replace(/^\uFEFF/, "").replace(/\r/g, "").split(/\n\s*\n/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex < 0) continue;
    const match =
      /^\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})\s+-->\s+(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})/.exec(
        lines[timingIndex]
      );
    if (!match) continue;
    const cueText = lines.slice(timingIndex + 1).join("\n");
    const cue = makeCue(
      parseTime(match[1]),
      parseTime(match[2]),
      cueText,
      { rawText: cueText },
      options
    );
    if (cue) cues.push(cue);
  }
  return cues;
}

function parseAttributes(source) {
  const result = {};
  const re = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = re.exec(source))) {
    result[match[1].toLowerCase()] = decodeEntity(match[2] ?? match[3] ?? "");
  }
  return result;
}

function parseXml(payload, options) {
  const source = String(payload);
  const cuesMatch = [
    ...source.matchAll(/<(p|text)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi)
  ];
  if (!cuesMatch.length && !/<(?:timedtext|transcript|tt)\b/i.test(source)) {
    throw new Error("Malformed timed-text XML");
  }
  const cues = [];
  for (const [, tag, attributeText, inner] of cuesMatch.slice(0, 30_000)) {
    const attrs = parseAttributes(attributeText);
    const legacy = tag.toLowerCase() === "text";
    const start = legacy ? Number(attrs.start) : Number(attrs.t) / 1000;
    const duration = legacy ? Number(attrs.dur) : Number(attrs.d) / 1000;
    if (!Number.isFinite(start) || !Number.isFinite(duration) || duration <= 0) continue;
    const sourceSegments = [...inner.matchAll(/<(?:s|span)\b([^>]*)>([\s\S]*?)<\/(?:s|span)\s*>/gi)]
      .map(([, segmentAttrs, segmentText]) => {
        const segment = parseAttributes(segmentAttrs);
        return {
          text: segmentText,
          offset: Number(segment.t) / 1000,
          speaker: segment.speaker_id ?? segment.speaker ?? ""
        };
      })
      .filter((segment) => cleanCaptionText(segment.text));
    const content = inner.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
    const sourceText = content.replace(/<\/?(?:s|span)\b[^>]*>/gi, "");
    const cue = makeCue(start, start + duration, content, {
      speaker: attrs.speaker_id ?? attrs.speaker ?? "",
      sourceSegments,
      rawText: sourceText
    }, options);
    if (cue) cues.push(cue);
  }
  return cues;
}

function dedupeAndSort(cues, { preserveDuplicates = false } = {}) {
  if (preserveDuplicates) {
    return cues
      .filter(cue => !cue.mark)
      .map((cue, index) => ({ cue, index }))
      .sort((a, b) => a.cue.start - b.cue.start || a.cue.end - b.cue.end || a.index - b.index)
      .slice(0, 30_000)
      .map(({ cue }) => cue);
  }
  const unique = new Map();
  cues.forEach((cue, index) => {
    const key = cue.start.toFixed(3) + "|" + cue.end.toFixed(3) + "|" + (cue.mark ?? cue.text);
    if (!unique.has(key)) unique.set(key, { cue, index });
  });
  const result = [];
  const sorted = [...unique.values()].sort((a, b) => a.cue.start - b.cue.start || a.index - b.index);
  for (const { cue } of sorted) {
    if (cue.mark) {
      const previous = result.at(-1);
      if (previous) previous.normalizationMarks = cue.mark;
    } else result.push(cue);
    if (result.length >= 30_000) break;
  }
  return result;
}

export function parseCaptions(input, format = "", options = {}) {
  const text =
    typeof input === "string"
      ? input
      : new TextDecoder().decode(input instanceof ArrayBuffer ? input : input.buffer);
  const trimmed = text.trim();
  if (/^\uFEFF?\s*(?:<!doctype\s+html\b|<html\b)/i.test(text)) {
    throw new Error("YouTube вернул HTML-страницу ошибки вместо данных субтитров.");
  }
  if (!trimmed) return [];
  const normalizedFormat = String(format ?? "").trim().toLowerCase();
  if (normalizedFormat && !SUPPORTED_FORMATS.has(normalizedFormat)) {
    throw new Error("Формат ответа YouTube с субтитрами не поддерживается.");
  }
  let cues;
  if (normalizedFormat === "json3" || trimmed.startsWith("{")) {
    cues = parseJson3(trimmed, options);
  } else if (
    /^WEBVTT(?:\s|$)/i.test(trimmed) ||
    (trimmed.includes("-->") && trimmed.includes("."))
  ) {
    cues = parseVtt(trimmed, options);
  } else if (/^\s*\d+\s*\n\d{1,2}:\d{2}:\d{2}[,.]/.test(trimmed)) {
    cues = parseSrt(trimmed, options);
  } else if (/^\s*</.test(trimmed)) {
    cues = parseXml(trimmed, options);
  } else {
    throw new Error("Формат субтитров YouTube не поддерживается");
  }
  return dedupeAndSort(cues, options);
}

export function formatCueTimestamp(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const hours = Math.floor(minutes / 60);
  return hours
    ? hours + ":" + String(minutes % 60).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0")
    : minutes + ":" + String(total % 60).padStart(2, "0");
}
