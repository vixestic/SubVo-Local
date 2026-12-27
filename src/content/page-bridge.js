/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { isSupportedYouTubeUrl, youtubeVideoId } from "../shared/youtube-target.js";
import { LIMITS } from "../shared/protocol.js";
import { SUBTITLE_DATA_CONSENT_VERSION } from "../shared/data-consent.js";
import { normalizeTrackLanguages } from "../shared/subtitle-language.js";
import {
  TimedTextRequestGate,
  isTimedTextPayloadWithinLimit,
  makeTimedTextTrackKey,
  normalizeXhrTimedTextBody,
  timedTextResponseFailure
} from "./timed-text.js";

(() => {
  const CHANNEL = "subvo-local.caption-bridge.v1";
  const MAX_BYTES = LIMITS.captionPayloadBytes;
  const requestGate = new TimedTextRequestGate();
  let consentEnabled = false;

  function pageVideoId() {
    return youtubeVideoId(location.href);
  }

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (
      event.source !== window || event.origin !== location.origin ||
      !data || typeof data !== "object" ||
      data.channel !== CHANNEL || data.marker !== "subvo-local" ||
      data.type !== "BRIDGE_CONSENT" ||
      data.consentVersion !== SUBTITLE_DATA_CONSENT_VERSION
    ) return;
    consentEnabled = true;
    window.postMessage({
      channel: CHANNEL,
      marker: "subvo-local",
      type: "BRIDGE_READY",
      consentVersion: SUBTITLE_DATA_CONSENT_VERSION
    }, location.origin);
  });

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (event.source !== window || event.origin !== location.origin ||
      data?.channel !== CHANNEL || data.marker !== "subvo-local" || data.type !== "BRIDGE_REVOKE") return;
    consentEnabled = false;
    requestGate.begin({ videoId: "", trackKey: "", label: "", languages: null, format: "" });
  });

  function timedTextInfo(requestUrl) {
    try {
      const url = new URL(requestUrl, location.href);
      if (!isSupportedYouTubeUrl(url) || !url.pathname.endsWith("/api/timedtext")) {
        return null;
      }
      const params = url.searchParams;
      const videoId = params.get("v") ?? "";
      if (!videoId || videoId !== pageVideoId()) return null;
      const label = (params.get("name") || params.get("tlang") || params.get("lang") || "дорожка YouTube").slice(0, 160);
      return {
        videoId,
        trackKey: makeTimedTextTrackKey(params),
        languages: normalizeTrackLanguages(params.get("lang"), params.get("tlang") ?? ""),
        label,
        format: (params.get("fmt") ?? "").slice(0, 24)
      };
    } catch {
      return null;
    }
  }

  function beginRequest(info) {
    const request = requestGate.begin(info);
    window.postMessage({
      channel: CHANNEL,
      type: "TRACK_REQUESTED",
      marker: "subvo-local",
      videoId: request.videoId,
      requestId: request.requestId,
      trackKey: request.trackKey,
      trackLabel: request.label,
      trackLanguages: request.languages,
      format: request.format
    }, location.origin);
    return request;
  }

  function postFailure(info, failure) {
    if (!consentEnabled || !requestGate.isCurrent(info)) return;
    window.postMessage({
      channel: CHANNEL,
      type: "TIMED_TEXT_ERROR",
      marker: "subvo-local",
      videoId: info.videoId,
      requestId: info.requestId,
      trackKey: info.trackKey,
      trackLabel: info.label,
      code: failure?.code ?? "network",
      status: Number(failure?.status) || 0
    }, location.origin);
  }

  function postPayload(info, text, status, contentType) {
    if (!consentEnabled || !requestGate.isCurrent(info)) return;
    const failure = timedTextResponseFailure({ status, contentType, payload: text });
    if (failure) {
      postFailure(info, failure);
      return;
    }
    if (typeof text !== "string" || !text.trim()) {
      postFailure(info, { code: "empty", status });
      return;
    }
    if (!isTimedTextPayloadWithinLimit(text)) {
      postFailure(info, { code: "too_large", status });
      return;
    }
    window.postMessage({
      channel: CHANNEL,
      type: "TIMED_TEXT",
      marker: "subvo-local",
      videoId: info.videoId,
      requestId: info.requestId,
      trackKey: info.trackKey,
      trackLabel: info.label,
      format: info.format,
      contentType: String(contentType ?? "").slice(0, 120),
      status: Number(status) || 0,
      payload: text
    }, location.origin);
  }

  async function readBoundedClone(response, info) {
    const status = Number(response?.status) || 0;
    const contentType = response?.headers?.get("Content-Type") ?? "";
    const responseFailure = timedTextResponseFailure({ status, contentType });
    if (responseFailure) {
      postFailure(info, responseFailure);
      return;
    }
    const length = Number(response.headers.get("Content-Length"));
    if (Number.isFinite(length) && length > MAX_BYTES) {
      postFailure(info, { code: "too_large", status });
      return;
    }
    if (!response.body) {
      postFailure(info, { code: "empty", status });
      return;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = "";
    try {
      while (true) {
        if (!consentEnabled) {
          await reader.cancel();
          return;
        }
        const part = await reader.read();
        if (!consentEnabled) {
          await reader.cancel();
          return;
        }
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > MAX_BYTES) {
          await reader.cancel();
          postFailure(info, { code: "too_large", status });
          return;
        }
        text += decoder.decode(part.value, { stream: true });
      }
      text += decoder.decode();
      postPayload(info, text, status, contentType);
    } catch {
      postFailure(info, { code: "network", status: 0 });
    }
  }

  const originalFetch = window.fetch;
  if (typeof originalFetch === "function") {
    window.fetch = function subvoFetch(input, init) {
      if (!consentEnabled) return Reflect.apply(originalFetch, this, [input, init]);
      const requestUrl =
        typeof input === "string" || input instanceof URL
          ? String(input)
          : input?.url ?? "";
      const info = timedTextInfo(requestUrl);
      const request = info ? beginRequest(info) : null;
      let result;
      try {
        result = Reflect.apply(originalFetch, this, [input, init]);
      } catch (error) {
        if (request) postFailure(request, { code: "network", status: 0 });
        throw error;
      }
      if (request && result && typeof result.then === "function") {
        void Promise.resolve(result)
          .then((response) => {
            if (!requestGate.isCurrent(request)) return;
            if (!response) {
              postFailure(request, { code: "network", status: 0 });
              return;
            }
            if (Number(response.status) === 429) {
              postFailure(request, { code: "rate_limited", status: 429 });
              return;
            }
            if (!response.ok) {
              postFailure(request, { code: "http", status: Number(response.status) || 0 });
              return;
            }
            try {
              return readBoundedClone(response.clone(), request)
                .catch(() => postFailure(request, { code: "network", status: 0 }));
            } catch {
              postFailure(request, { code: "network", status: Number(response.status) || 0 });
            }
          })
          .catch(() => postFailure(request, { code: "network", status: 0 }));
      }
      return result;
    };
  }

  async function readXhrBody(xhr) {
    const response = xhr.response;
    if (xhr.responseType === "blob" && response && typeof response.text === "function") {
      return response.text();
    }
    if (xhr.responseType === "document" && response && typeof XMLSerializer === "function") {
      return new XMLSerializer().serializeToString(response);
    }
    let responseText;
    try {
      responseText = xhr.responseText;
    } catch {
      // Some XHR response types forbid reading responseText; use the response value below.
    }
    return normalizeXhrTimedTextBody(xhr.responseType, response, responseText);
  }

  function responseHeader(xhr, name) {
    try {
      return xhr.getResponseHeader(name) ?? "";
    } catch {
      return "";
    }
  }

  const xhrOpen = XMLHttpRequest.prototype.open;
  const xhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function subvoOpen(method, url, ...rest) {
    this.__subvoTimedText = consentEnabled ? timedTextInfo(String(url)) : null;
    return Reflect.apply(xhrOpen, this, [method, url, ...rest]);
  };

  XMLHttpRequest.prototype.send = function subvoSend(...args) {
    const info = consentEnabled ? this.__subvoTimedText : null;
    const request = info ? beginRequest(info) : null;
    if (request) {
      let reported = false;
      const failOnce = (failure) => {
        if (reported) return;
        reported = true;
        postFailure(request, failure);
      };
      this.addEventListener("load", async () => {
        if (reported || !consentEnabled) return;
        reported = true;
        const status = Number(this.status) || 0;
        const contentType = responseHeader(this, "Content-Type");
        const statusFailure = timedTextResponseFailure({ status, contentType });
        if (statusFailure) {
          postFailure(request, statusFailure);
          return;
        }
        try {
          const body = await readXhrBody(this);
          postPayload(request, body, status, contentType);
        } catch {
          postFailure(request, { code: "network", status });
        }
      }, { once: true });
      this.addEventListener("error", () => failOnce({ code: "network", status: 0 }), { once: true });
      this.addEventListener("timeout", () => failOnce({ code: "network", status: 0 }), { once: true });
      this.addEventListener("abort", () => failOnce({ code: "aborted", status: 0 }), { once: true });
    }
    try {
      return Reflect.apply(xhrSend, this, args);
    } catch (error) {
      if (request) postFailure(request, { code: "network", status: 0 });
      throw error;
    }
  };
})();
