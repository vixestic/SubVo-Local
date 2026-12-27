import { displayMessage } from "../src/shared/i18n.js";
/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { parseSubtitleFile, validateSubtitleDuration, MAX_SUBTITLE_FILE_BYTES } from "../src/parser/subtitle-file.js";
import { SubtitleSources } from "../src/content/subtitle-sources.js";

const srt = "1\n00:00:01,000 --> 00:00:02,000\nHello there.\n\n2\n00:00:03,000 --> 00:00:04,000\nAnother sentence.\n";
const vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello there.\n\n00:00:03.000 --> 00:00:04.000\nAnother sentence.\n";

test("valid SRT and WebVTT files are read into timed caption blocks", () => {
  const parsedSrt = parseSubtitleFile({ filename: "lesson.srt", text: srt, byteSize: Buffer.byteLength(srt) });
  const parsedVtt = parseSubtitleFile({ filename: "lesson.VTT", text: vtt, byteSize: Buffer.byteLength(vtt) });
  assert.equal(parsedSrt.format, "srt");
  assert.deepEqual(parsedSrt.cues.map(({ start, end, text }) => [start, end, text]), [
    [1, 2, "Hello there."], [3, 4, "Another sentence."]
  ]);
  assert.equal(parsedVtt.format, "vtt");
  assert.deepEqual(parsedVtt.cues.map(({ start, end }) => [start, end]), [[1, 2], [3, 4]]);
});

test("uploaded files keep a separate source-text copy for original-cue export", () => {
  const tagged = "1\n00:00:01,000 --> 00:00:02,000\n<i>Привет</i> [шум]\n";
  const parsed = parseSubtitleFile({ filename: "lesson.srt", text: tagged, byteSize: Buffer.byteLength(tagged) });
  assert.equal(parsed.cues[0].text, "Привет [шум]");
  assert.equal(parsed.cues[0].rawText, undefined);
  assert.equal(parsed.sourceCues[0].rawText, "<i>Привет</i> [шум]");
});

test("source export preserves duplicate cue blocks while the playback parser keeps its existing deduplication", () => {
  const repeated = "1\n00:00:01,000 --> 00:00:02,000\n<i>Повтор</i>\n\n2\n00:00:01,000 --> 00:00:02,000\n<i>Повтор</i>\n";
  const parsed = parseSubtitleFile({ filename: "repeat.srt", text: repeated, byteSize: Buffer.byteLength(repeated) });
  assert.equal(parsed.cues.length, 1);
  assert.equal(parsed.sourceCues.length, 2);
  assert.ok(parsed.sourceCues.every((cue) => cue.rawText === "<i>Повтор</i>"));
});

test("file extension and actual content must both match SRT or WebVTT", () => {
  assert.throws(() => parseSubtitleFile({ filename: "lesson.ass", text: srt }), error => /только файлы SRT и VTT/.test(displayMessage(error.message)));
  assert.throws(() => parseSubtitleFile({ filename: "lesson.srt", text: vtt }), error => /не совпадают/.test(displayMessage(error.message)));
  assert.throws(() => parseSubtitleFile({ filename: "lesson.vtt", text: srt }), error => /не совпадают/.test(displayMessage(error.message)));
});

test("empty and damaged files get distinct safe errors", () => {
  assert.throws(() => parseSubtitleFile({ filename: "empty.srt", text: "  \n" }), error => /Файл субтитров пуст/.test(displayMessage(error.message)));
  assert.throws(() => parseSubtitleFile({ filename: "damaged.srt", text: "not a subtitle file" }), error => /повреждён/.test(displayMessage(error.message)));
  assert.throws(() => parseSubtitleFile({ filename: "empty.vtt", text: "WEBVTT\n\n" }), error => /ни одной непустой реплики/.test(displayMessage(error.message)));
  assert.throws(() => parseSubtitleFile({ filename: "damaged.vtt", text: "WEBVTT\n\nthis cue has no timing" }), error => /повреждён/.test(displayMessage(error.message)));
});

test("oversized files are rejected before caption parsing", () => {
  assert.equal(MAX_SUBTITLE_FILE_BYTES, 5_000_000);
  assert.throws(() => parseSubtitleFile({ filename: "large.srt", text: srt, byteSize: MAX_SUBTITLE_FILE_BYTES + 1 }), error => /слишком большой/.test(displayMessage(error.message)));
  assert.throws(() => parseSubtitleFile({ filename: "large.srt", text: "x".repeat(MAX_SUBTITLE_FILE_BYTES + 1) }), error => /слишком большой/.test(displayMessage(error.message)));
});

test("duration validation rejects only a known duration exceeded by a caption", () => {
  assert.deepEqual(validateSubtitleDuration([{ end: 8 }], 8), { checked: true, maxEnd: 8 });
  assert.deepEqual(validateSubtitleDuration([{ end: 11 }], 8), { checked: true, maxEnd: 11 });
  assert.throws(() => validateSubtitleDuration([{ end: 11.001 }], 8), error => /выходят за длительность/.test(displayMessage(error.message)));
  // Example: 02:10:00.317 is 2.317 seconds beyond 02:09:58.
  assert.deepEqual(validateSubtitleDuration([{ end: 7800.317 }], 7798), { checked: true, maxEnd: 7800.317 });
  assert.deepEqual(validateSubtitleDuration([{ end: 30 }], Number.NaN), { checked: false, maxEnd: null });
  assert.deepEqual(validateSubtitleDuration([{ end: 30 }], Infinity), { checked: false, maxEnd: null });
});

test("source selection keeps the uploaded cache while switching back and forth", () => {
  const sources = new SubtitleSources();
  assert.equal(sources.select("file", "video-1").ok, false);
  const youtubeCache = { trackKey: "yt-track", cues: [{ text: "YouTube" }] };
  const fileTrack = { videoId: "video-1", filename: "lesson.srt", phrases: [{ start: 1, end: 2, text: "File" }] };
  sources.replaceFile(fileTrack);
  assert.equal(sources.select("file", "video-1").ok, true);
  assert.equal(sources.active, "file");
  assert.equal(sources.file, fileTrack);
  assert.equal(sources.select("youtube", "video-1").ok, true);
  assert.equal(sources.active, "youtube");
  assert.equal(sources.file, fileTrack);
  assert.equal(youtubeCache.cues[0].text, "YouTube");
  assert.equal(sources.select("file", "another-video").ok, false);
});

test("a failed or cancelled replacement leaves the previous file intact", () => {
  const sources = new SubtitleSources();
  const existing = { videoId: "video-1", filename: "old.vtt", phrases: [{ start: 1, end: 2, text: "Old" }] };
  sources.replaceFile(existing);
  sources.select("file", "video-1");
  assert.throws(() => sources.replaceFile({ videoId: "video-1", filename: "broken.srt", phrases: [] }));
  // A cancelled file picker does not call replaceFile.
  assert.equal(sources.file, existing);
  assert.equal(sources.active, "file");
});

test("a validated replacement becomes the cache without keeping an earlier copy", () => {
  const sources = new SubtitleSources();
  const oldFile = { videoId: "video-1", filename: "old.srt", phrases: [{ start: 1, end: 2, text: "Old" }] };
  const replacement = { videoId: "video-1", filename: "new.vtt", phrases: [{ start: 3, end: 4, text: "New" }] };
  sources.replaceFile(oldFile);
  sources.replaceFile(replacement);
  assert.equal(sources.file, replacement);
  assert.notEqual(sources.file, oldFile);
});
