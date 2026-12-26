/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { SpokenPhraseCounter } from "../src/content/spoken-phrase-counter.js";
import { parseCaptions } from "../src/parser/captions.js";
import { segmentCues } from "../src/parser/segmenter.js";
import { formatSourceCueCount, splitSubtitleFilename } from "../src/popup/subtitle-source-label.js";

test("source selector shows only the active loaded source's original count", () => {
  const youtube = { source: "youtube", trackFound: true, sourceCueCount: 2450, speechPhraseCount: 2500 };
  const file = { source: "file", trackFound: true, sourceCueCount: 3120, speechPhraseCount: 3000 };
  assert.equal(formatSourceCueCount(youtube), `${(2450).toLocaleString("ru-RU")} реплик`);
  assert.equal(formatSourceCueCount(file), `${(3120).toLocaleString("ru-RU")} реплик`);
  assert.equal(formatSourceCueCount({ ...file, trackFound: false }), "");
  assert.equal(formatSourceCueCount({ ...youtube, trackPending: true }), "");
  for (const sourceCueCount of [null, undefined, 0, NaN]) {
    assert.equal(formatSourceCueCount({ ...youtube, sourceCueCount }), "");
  }
  assert.equal(formatSourceCueCount({ ...file, sourceCueCount: 21 }), "21 реплика");
  assert.equal(formatSourceCueCount({ ...file, sourceCueCount: 22 }), "22 реплики");
  assert.deepEqual(splitSubtitleFilename("длинное имя.VTT"), { name: "длинное имя", extension: ".VTT" });
});

test("source caption blocks and prepared speech phrases are distinct measures", () => {
  const raw = parseCaptions("WEBVTT\n\n00:00:00.000 --> 00:00:08.000\nFirst sentence. Second sentence. Third sentence.\n\n00:00:09.000 --> 00:00:12.000\nA second caption block.", "vtt");
  const phrases = segmentCues(raw);
  assert.equal(raw.length, 2);
  assert.ok(phrases.length > raw.length);
});

test("completed phrases are unique within a video source and track", () => {
  const count = new SpokenPhraseCounter();
  count.select("video-1:youtube:track-a");
  count.complete("phrase-1");
  count.complete("phrase-1");
  count.complete("phrase-2");
  assert.equal(count.count, 2);
  count.select("video-1:file:file-a");
  assert.equal(count.count, 0);
  count.complete("phrase-1");
  count.select("video-2:youtube:track-a");
  assert.equal(count.count, 0);
});

test("statistics consume live page state, natural speech completion and playback rate", async () => {
  const [content, popup, html] = await Promise.all([
    readFile(new URL("../src/content/youtube-content.js", import.meta.url), "utf8"),
    readFile(new URL("../popup/popup.js", import.meta.url), "utf8"),
    readFile(new URL("../popup/popup.html", import.meta.url), "utf8")
  ]);
  assert.match(content, /if \(payload\.natural === true\) \{\s*this\.spokenPhraseCounter\.complete\(payload\.cueId\)/);
  assert.match(content, /sourceCueCount:[\s\S]*this\.fileTrack\?\.sourceCues\?\.length[\s\S]*this\.sourceCuesByKey\.size/);
  assert.match(content, /const speechPhraseCount = trackAvailable \? this\.playbackPhrases\.length : null/);
  assert.match(content, /cueCount: speechPhraseCount \?\? 0/);
  assert.match(content, /speechPhraseCount,/);
  assert.match(content, /playbackRate: hasVideo[\s\S]*this\.video\.playbackRate/);
  assert.match(popup, /function renderStatistics\(page, hasVideo\)/);
  for (const id of ["stats-source-cues", "stats-phrase-count", "stats-completed-count", "stats-playback-rate", "stats-speech-speed", "stats-voice", "stats-subtitle-status"]) {
    assert.ok(html.includes(`id="${id}"`), `${id} is displayed`);
  }
  assert.match(html, /1,00× — обычный темп; значение ниже 1,00× означает ускоренную речь/);
  assert.match(popup, /page\.speaking === true \? Number\(page\.speakingLengthScale\) : Number\.NaN/);
  assert.match(popup, /ui\.statsSpeechSpeed\.textContent = Number\.isFinite\(speechScale\)[\s\S]*?Нет активной реплики/);
});
