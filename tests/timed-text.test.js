import { displayMessage } from "../src/shared/i18n.js";
/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { parseCaptions } from "../src/parser/captions.js";
import { segmentCues } from "../src/parser/segmenter.js";
import { LIMITS } from "../src/shared/protocol.js";
import { makeSubtitleFilename, serializeSubtitles } from "../src/export/subtitles.js";
import {
  isTimedTextPayloadWithinLimit,
  MIN_VALID_TRACK_PHRASES,
  TimedTextRequestGate,
  makeTimedTextTrackKey,
  normalizeXhrTimedTextBody,
  timedTextFailureMessage,
  timedTextResponseFailure
} from "../src/content/timed-text.js";

function json3(texts) {
  return JSON.stringify({
    events: texts.map((text, index) => ({
      tStartMs: index * 2000,
      dDurationMs: 1500,
      segs: [{ utf8: text }]
    }))
  });
}

test("source, Russian translation, and another translated track parse as separate identities", () => {
  const sourceParams = new URLSearchParams("lang=en&fmt=json3");
  const russianParams = new URLSearchParams("lang=en&tlang=ru&fmt=json3");
  const otherParams = new URLSearchParams("lang=en&tlang=vi&fmt=json3");
  const sourceKey = makeTimedTextTrackKey(sourceParams);
  const russianKey = makeTimedTextTrackKey(russianParams);
  const otherKey = makeTimedTextTrackKey(otherParams);

  assert.notEqual(sourceKey, russianKey);
  assert.notEqual(russianKey, otherKey);
  assert.equal(sourceParams.get("fmt"), "json3");
  assert.equal(russianParams.get("tlang"), "ru");
  assert.equal(otherParams.get("tlang"), "vi");

  for (const payload of [
    json3(["Source phrase one.", "Source phrase two.", "Source phrase three."]),
    json3(["Фраза перевода один.", "Фраза перевода два.", "Фраза перевода три."]),
    json3(["Câu dịch thứ nhất.", "Câu dịch thứ hai.", "Câu dịch thứ ba."])
  ]) {
    const cues = parseCaptions(payload, "json3");
    assert.equal(segmentCues(cues).length, MIN_VALID_TRACK_PHRASES);
  }
});

test("request gate rejects a delayed response from the previous track", () => {
  const gate = new TimedTextRequestGate();
  const source = gate.begin({ trackKey: makeTimedTextTrackKey(new URLSearchParams("lang=en")) });
  const russian = gate.begin({ trackKey: makeTimedTextTrackKey(new URLSearchParams("lang=en&tlang=ru")) });

  assert.ok(russian.requestId > source.requestId);
  assert.equal(gate.isCurrent(source), false);
  assert.equal(gate.isCurrent(russian), true);
  assert.equal(gate.isCurrent({ ...russian, trackKey: source.trackKey }), false);
});

test("failed HTTP responses, including 429, remain failures and expose only a reason", () => {
  assert.deepEqual(
    timedTextResponseFailure({ status: 429, contentType: "text/html", payload: "private body" }),
    { code: "rate_limited", status: 429 }
  );
  assert.deepEqual(
    timedTextResponseFailure({ status: 503, contentType: "application/json" }),
    { code: "http", status: 503 }
  );
  assert.match(displayMessage(timedTextFailureMessage({ code: "rate_limited", status: 429 })), /429/);
  assert.doesNotMatch(timedTextFailureMessage({ code: "rate_limited", status: 429 }), /private body/);
});

test("HTTP 200 HTML is rejected without parsing or exposing its body", () => {
  const html = "<!doctype html><html><body>private server diagnostics</body></html>";
  assert.deepEqual(
    timedTextResponseFailure({ status: 200, contentType: "text/html; charset=UTF-8", payload: html }),
    { code: "html", status: 200 }
  );
  assert.throws(() => parseCaptions(html, "json3"), error => /HTML-страницу ошибки/.test(displayMessage(error.message)));
  assert.doesNotMatch(timedTextFailureMessage({ code: "html" }), /private server diagnostics/);
});

test("XHR JSON response is serialized even when responseText is unavailable", () => {
  const response = { events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: "safe test phrase" }] }] };
  const body = normalizeXhrTimedTextBody("json", response, undefined);

  assert.deepEqual(JSON.parse(body), response);
  assert.equal(parseCaptions(body, "json3").length, 1);
});

test("unsupported response formats are reported instead of accepted as empty captions", () => {
  assert.throws(
    () => parseCaptions("unrecognized server response", "binary-v9"), error => /Формат ответа YouTube с субтитрами не поддерживается/.test(displayMessage(error.message)));
  assert.match(displayMessage(timedTextFailureMessage({ code: "unsupported" })), /не поддерживается/);
});

test("decoded translated captions up to 6 MB are accepted and larger payloads stay bounded", () => {
  const russianSizedPayload = "я".repeat(1_306_000);
  assert.equal(LIMITS.captionPayloadBytes, 6_000_000);
  assert.equal(LIMITS.captionPayloadChars, 6_000_000);
  assert.equal(isTimedTextPayloadWithinLimit(russianSizedPayload), true);
  assert.equal(isTimedTextPayloadWithinLimit("я".repeat(3_000_000)), true);
  assert.equal(isTimedTextPayloadWithinLimit("я".repeat(3_000_001)), false);
});

test("subtitle exports support TXT, JSON, SRT, and WebVTT with stable timing", () => {
  const input = {
    videoTitle: "Test: video?",
    trackLabel: "Русский",
    cues: [
      { start: 1.234, end: 2.5, text: "Первая фраза" },
      { start: 61, end: 62.125, text: "Second phrase" }
    ]
  };
  assert.equal(serializeSubtitles({ ...input, format: "txt" }).content, "Первая фраза\nSecond phrase\n");
  const json = JSON.parse(serializeSubtitles({ ...input, format: "json" }).content);
  assert.equal(json.track, "Русский");
  assert.equal(json.cues[0].start, 1.234);
  assert.match(serializeSubtitles({ ...input, format: "srt" }).content, /00:00:01,234 --> 00:00:02,500/);
  assert.match(serializeSubtitles({ ...input, format: "vtt" }).content, /^WEBVTT\n\n00:00:01\.234 --> 00:00:02\.500/);
  assert.equal(makeSubtitleFilename(input.videoTitle, input.trackLabel, "srt"), "Test video - Русский.srt");
});

test("optional timestamps are included or omitted in TXT and JSON", () => {
  const input = {
    format: "txt",
    videoTitle: "Название",
    trackLabel: "English → Russian",
    cues: [{ start: 1.25, end: 2.5, text: "Фраза" }]
  };
  assert.equal(serializeSubtitles({ ...input, includeTimestamps: false }).content, "Фраза\n");
  assert.match(serializeSubtitles({ ...input, includeTimestamps: true }).content,
    /^00:00:01\.250 --> 00:00:02\.500\nФраза/);

  const withTimes = JSON.parse(serializeSubtitles({ ...input, format: "json", includeTimestamps: true }).content);
  const withoutTimes = JSON.parse(serializeSubtitles({ ...input, format: "json", includeTimestamps: false }).content);
  assert.deepEqual(withTimes.cues[0], { start: 1.25, end: 2.5, text: "Фраза" });
  assert.deepEqual(withoutTimes.cues[0], { text: "Фраза" });
  assert.equal(withoutTimes.videoTitle, input.videoTitle);
  assert.equal(withoutTimes.track, input.trackLabel);
  assert.equal(withoutTimes.version, 1);
});

test("SRT and WebVTT always include required timestamps", () => {
  const cues = [{ start: 0.5, end: 1.75, text: "Phrase" }];
  assert.match(serializeSubtitles({ format: "srt", cues, includeTimestamps: false }).content,
    /00:00:00,500 --> 00:00:01,750/);
  assert.match(serializeSubtitles({ format: "vtt", cues, includeTimestamps: false }).content,
    /00:00:00\.500 --> 00:00:01\.750/);
});

test("subtitle exports reject unknown formats and empty tracks", () => {
  assert.throws(() => serializeSubtitles({ format: "xml", cues: [{ start: 0, end: 1, text: "x" }] }), error => /формат TXT, JSON, SRT или WebVTT/.test(displayMessage(error.message)));
  assert.throws(() => serializeSubtitles({ format: "txt", cues: [] }), error => /нет фраз/.test(displayMessage(error.message)));
});
