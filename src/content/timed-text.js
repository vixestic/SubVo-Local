/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { message as uiMessage, messageKey } from "../shared/ui-message.js";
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
      return uiMessage("m237");
    case "http":
      return uiMessage("m238", {p0: Number(failure.status) || "?"});
    case "html":
      return uiMessage("m239");
    case "too_large":
      return uiMessage("m240");
    case "unsupported":
      return uiMessage("m241");
    case "too_few":
      return uiMessage("m242");
    case "empty":
      return uiMessage("m243");
    case "aborted":
      return uiMessage("m244");
    case "network":
    default:
      return uiMessage("m245");
  }
}
