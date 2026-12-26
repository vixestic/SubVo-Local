/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { LIMITS } from "../shared/protocol.js";

export const MIN_VALID_TRACK_PHRASES = 3;

export function isTimedTextPayloadWithinLimit(payload) {
  if (typeof payload !== "string" || payload.length > LIMITS.captionPayloadChars) return false;
  return new TextEncoder().encode(payload).byteLength <= LIMITS.captionPayloadBytes;
}

export function makeTimedTextTrackKey(params) {
  return ["lang", "kind", "name", "vssId", "tlang"]
    .map((name) => params.get(name) ?? "")
    .join("|")
    .slice(0, 240);
}

export class TimedTextRequestGate {
  constructor() {
    this.sequence = 0;
    this.latest = null;
  }

  begin(info) {
    this.latest = { ...info, requestId: ++this.sequence };
    return this.latest;
  }

  isCurrent(info) {
    return Boolean(
      this.latest && info &&
      Number(info.requestId) === this.latest.requestId &&
      info.trackKey === this.latest.trackKey
    );
  }
}

export function isHtmlTimedText(contentType, payload = "") {
  return /(?:text\/html\b|application\/xhtml\+xml\b)/i.test(String(contentType ?? "")) ||
    /^\uFEFF?\s*(?:<!doctype\s+html\b|<html\b)/i.test(String(payload ?? ""));
}

export function timedTextResponseFailure({ status, contentType, payload = "" } = {}) {
  const code = Number(status) || 0;
  if (code === 429) return { code: "rate_limited", status: code };
  if (code < 200 || code >= 300) {
    return code === 0
      ? { code: "network", status: 0 }
      : { code: "http", status: code };
  }
  if (isHtmlTimedText(contentType, payload)) return { code: "html", status: code };
  return null;
}

export function normalizeXhrTimedTextBody(responseType, response, responseText) {
  if (responseType === "arraybuffer" && response instanceof ArrayBuffer) {
    return new TextDecoder().decode(response);
  }
  if (responseType === "json" && response !== null && response !== undefined) {
    return typeof response === "string" ? response : JSON.stringify(response);
  }
  if (typeof responseText === "string") return responseText;
  if (typeof response === "string") return response;
  if (response instanceof ArrayBuffer) return new TextDecoder().decode(response);
  if (response && typeof response === "object") return JSON.stringify(response);
  return "";
}

export function timedTextFailureMessage(failure = {}) {
  switch (failure.code) {
    case "rate_limited":
      return "YouTube временно ограничил запрос субтитров (HTTP 429). Повторите позже.";
    case "http":
      return `YouTube вернул ошибку HTTP ${Number(failure.status) || "?"} при загрузке субтитров.`;
    case "html":
      return "YouTube вернул страницу ошибки вместо данных субтитров.";
    case "too_large":
      return "Ответ субтитров YouTube слишком большой для обработки.";
    case "unsupported":
      return "Формат ответа YouTube с субтитрами не поддерживается.";
    case "too_few":
      return "В ответе выбранной дорожки пока недостаточно корректных фраз.";
    case "empty":
      return "Ответ YouTube получен, но в нём не найдено корректных фраз субтитров.";
    case "aborted":
      return "Загрузка выбранной дорожки была прервана. Выберите её ещё раз.";
    case "network":
    default:
      return "Не удалось загрузить субтитры от YouTube. Проверьте соединение и повторите.";
  }
}
