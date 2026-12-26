/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
const FORMATS = Object.freeze({
  txt: { extension: "txt", mime: "text/plain;charset=utf-8" },
  json: { extension: "json", mime: "application/json;charset=utf-8" },
  srt: { extension: "srt", mime: "application/x-subrip;charset=utf-8" },
  vtt: { extension: "vtt", mime: "text/vtt;charset=utf-8" }
});

function safeCue(cue) {
  const start = Number(cue?.start);
  const end = Number(cue?.end);
  const text = typeof cue?.text === "string" ? cue.text.trim() : "";
  if (!Number.isFinite(start) || !Number.isFinite(end) || !text) return null;
  return { start: Math.max(0, start), end: Math.max(Math.max(0, start), end), text };
}

function timestamp(seconds, decimalSeparator) {
  const millis = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(millis / 3_600_000);
  const minutes = Math.floor((millis % 3_600_000) / 60_000);
  const wholeSeconds = Math.floor((millis % 60_000) / 1000);
  const fraction = millis % 1000;
  const pad = (value, length = 2) => String(value).padStart(length, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(wholeSeconds)}${decimalSeparator}${pad(fraction, 3)}`;
}

export function getSubtitleFormat(format) {
  return FORMATS[String(format ?? "").toLowerCase()] ?? null;
}

export function makeSubtitleFilename(videoTitle, trackLabel, format) {
  const descriptor = getSubtitleFormat(format);
  if (!descriptor) throw new Error("Выберите формат TXT, JSON, SRT или WebVTT.");
  const clean = (value) => String(value ?? "")
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 90);
  const parts = [clean(videoTitle), clean(trackLabel)].filter(Boolean);
  return `${parts.length ? parts.join(" - ") : "subtitles"}.${descriptor.extension}`;
}

export function serializeSubtitles({ format, videoTitle = "", trackLabel = "", cues = [], includeTimestamps } = {}) {
  const selectedFormat = String(format ?? "").toLowerCase();
  const descriptor = getSubtitleFormat(selectedFormat);
  if (!descriptor) throw new Error("Выберите формат TXT, JSON, SRT или WebVTT.");
  const cleanCues = Array.isArray(cues) ? cues.map(safeCue).filter(Boolean) : [];
  if (!cleanCues.length) throw new Error("В выбранной дорожке пока нет фраз для скачивания.");
  const requiredTimestamps = selectedFormat === "srt" || selectedFormat === "vtt";
  const withTimestamps = requiredTimestamps || (includeTimestamps === undefined
    ? selectedFormat === "json"
    : includeTimestamps === true);

  if (selectedFormat === "txt") {
    const entries = cleanCues.map((cue) => withTimestamps
      ? `${timestamp(cue.start, ".")} --> ${timestamp(cue.end, ".")}\n${cue.text}`
      : cue.text);
    return { mime: descriptor.mime, content: entries.join("\n") + "\n" };
  }
  if (selectedFormat === "json") {
    return {
      mime: descriptor.mime,
      content: JSON.stringify({
        version: 1,
        videoTitle,
        track: trackLabel,
        cues: withTimestamps ? cleanCues : cleanCues.map(({ text }) => ({ text }))
      }, null, 2) + "\n"
    };
  }

  const decimalSeparator = selectedFormat === "srt" ? "," : ".";
  const entries = cleanCues.map((cue, index) => {
    const range = `${timestamp(cue.start, decimalSeparator)} --> ${timestamp(cue.end, decimalSeparator)}`;
    return selectedFormat === "srt"
      ? `${index + 1}\n${range}\n${cue.text.replace(/\r\n?/g, "\n")}`
      : `${range}\n${cue.text.replace(/\r\n?/g, "\n")}`;
  });
  const header = selectedFormat === "vtt" ? "WEBVTT\n\n" : "";
  return { mime: descriptor.mime, content: header + entries.join("\n\n") + "\n" };
}
