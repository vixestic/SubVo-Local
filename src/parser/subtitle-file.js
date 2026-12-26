/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { parseCaptions } from "./captions.js";

export const MAX_SUBTITLE_FILE_BYTES = 5_000_000;

export function parseSubtitleFile({ filename, text, byteSize } = {}) {
  const name = String(filename ?? "").trim();
  const extension = name.match(/\.([^.]+)$/)?.[1]?.toLowerCase();
  if (extension !== "srt" && extension !== "vtt") {
    throw new Error("Поддерживаются только файлы SRT и VTT.");
  }
  const size = Number(byteSize);
  if (Number.isFinite(size) && size > MAX_SUBTITLE_FILE_BYTES) {
    throw new Error("Файл слишком большой. Максимальный размер — 5 МБ.");
  }
  if (typeof text !== "string") {
    throw new Error("Не удалось прочитать файл субтитров.");
  }
  if (new TextEncoder().encode(text).byteLength > MAX_SUBTITLE_FILE_BYTES) {
    throw new Error("Файл слишком большой. Максимальный размер — 5 МБ.");
  }
  const content = text.replace(/^\uFEFF/, "").trim();
  if (!content) throw new Error("Файл субтитров пуст.");

  const isWebVtt = /^WEBVTT(?:\s|$)/i.test(content);
  const hasTiming = /\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s+-->\s+\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}/m.test(content);
  if (extension === "vtt" && !isWebVtt) {
    if (hasTiming) throw new Error("Расширение и содержимое файла не совпадают. Переименуйте файл в SRT или выберите VTT.");
    throw new Error("Файл повреждён или его содержимое не соответствует формату WebVTT.");
  }
  if (extension === "srt" && (isWebVtt || !hasTiming)) {
    if (isWebVtt) throw new Error("Расширение и содержимое файла не совпадают. Переименуйте файл в VTT или выберите SRT.");
    throw new Error("Файл повреждён или его содержимое не соответствует формату SRT.");
  }

  let cues;
  let sourceCues;
  try {
    cues = parseCaptions(content, extension);
    sourceCues = parseCaptions(content, extension, { retainSourceText: true, preserveDuplicates: true });
  } catch {
    throw new Error("Файл повреждён или его формат не поддерживается.");
  }
  if (!cues.length) {
    if (!hasTiming && !isWebVtt) throw new Error("Файл повреждён: не найдены корректные субтитры с таймкодами.");
    if (isWebVtt && !hasTiming) {
      const body = content.replace(/^WEBVTT[^\n]*(?:\n|$)/i, "").trim();
      if (body && !/^(?:NOTE|STYLE|REGION)\b/i.test(body)) {
        throw new Error("Файл повреждён: не найдены корректные субтитры с таймкодами.");
      }
    }
    throw new Error("В файле не найдено ни одной непустой реплики.");
  }
  return { format: extension, cues, sourceCues };
}

export function validateSubtitleDuration(phrases, durationSeconds) {
  const allowedOverrunSeconds = 3;
  const duration = Number(durationSeconds);
  if (!Number.isFinite(duration) || duration <= 0) return { checked: false, maxEnd: null };
  const maxEnd = phrases.reduce((max, phrase) => Math.max(max, Number(phrase.end) || 0), 0);
  if (maxEnd > duration + allowedOverrunSeconds) {
    throw new Error("Таймкоды файла выходят за длительность текущего видео.");
  }
  return { checked: true, maxEnd };
}
