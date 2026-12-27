/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { message as uiMessage, messageKey } from "../shared/ui-message.js";
import { parseCaptions } from "./captions.js";

export const MAX_SUBTITLE_FILE_BYTES = 5_000_000;

export function parseSubtitleFile({ filename, text, byteSize } = {}) {
  const name = String(filename ?? "").trim();
  const extension = name.match(/\.([^.]+)$/)?.[1]?.toLowerCase();
  if (extension !== "srt" && extension !== "vtt") {
    throw new Error(uiMessage("m097"));
  }
  const size = Number(byteSize);
  if (Number.isFinite(size) && size > MAX_SUBTITLE_FILE_BYTES) {
    throw new Error(uiMessage("m098"));
  }
  if (typeof text !== "string") {
    throw new Error(uiMessage("m314"));
  }
  if (new TextEncoder().encode(text).byteLength > MAX_SUBTITLE_FILE_BYTES) {
    throw new Error(uiMessage("m098"));
  }
  const content = text.replace(/^\uFEFF/, "").trim();
  if (!content) throw new Error(uiMessage("m316"));

  const isWebVtt = /^WEBVTT(?:\s|$)/i.test(content);
  const hasTiming = /\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s+-->\s+\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}/m.test(content);
  if (extension === "vtt" && !isWebVtt) {
    if (hasTiming) throw new Error(uiMessage("m317"));
    throw new Error(uiMessage("m318"));
  }
  if (extension === "srt" && (isWebVtt || !hasTiming)) {
    if (isWebVtt) throw new Error(uiMessage("m319"));
    throw new Error(uiMessage("m320"));
  }

  let cues;
  let sourceCues;
  try {
    cues = parseCaptions(content, extension);
    sourceCues = parseCaptions(content, extension, { retainSourceText: true, preserveDuplicates: true });
  } catch {
    throw new Error(uiMessage("m321"));
  }
  if (!cues.length) {
    if (!hasTiming && !isWebVtt) throw new Error(uiMessage("m322"));
    if (isWebVtt && !hasTiming) {
      const body = content.replace(/^WEBVTT[^\n]*(?:\n|$)/i, "").trim();
      if (body && !/^(?:NOTE|STYLE|REGION)\b/i.test(body)) {
        throw new Error(uiMessage("m322"));
      }
    }
    throw new Error(uiMessage("m324"));
  }
  return { format: extension, cues, sourceCues };
}

export function validateSubtitleDuration(phrases, durationSeconds) {
  const allowedOverrunSeconds = 3;
  const duration = Number(durationSeconds);
  if (!Number.isFinite(duration) || duration <= 0) return { checked: false, maxEnd: null };
  const maxEnd = phrases.reduce((max, phrase) => Math.max(max, Number(phrase.end) || 0), 0);
  if (maxEnd > duration + allowedOverrunSeconds) {
    throw new Error(uiMessage("m325"));
  }
  return { checked: true, maxEnd };
}
