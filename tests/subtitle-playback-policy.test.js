/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  canDispatchSubtitleQueue,
  hasPlayableSubtitles,
  readCaptionVisibility
} from "../src/content/subtitle-playback-policy.js";

const phrases = [
  { id: "1", start: 0, end: 1, text: "Первая фраза." },
  { id: "2", start: 1, end: 2, text: "Вторая фраза." },
  { id: "3", start: 2, end: 3, text: "Третья фраза." }
];

const readyQueue = {
  sessionActive: true,
  sessionReady: true,
  cueDispatchPending: false,
  seeking: false,
  seekCompletePending: false,
  enabled: true,
  hasVideo: true,
  userPaused: false,
  trackAvailable: true,
  phraseCount: phrases.length
};

test("caption CC state reads separately from available YouTube phrases", () => {
  const hiddenButton = { getAttribute: () => "false" };
  const visibleButton = { getAttribute: () => "true" };
  assert.equal(readCaptionVisibility(hiddenButton), false);
  assert.equal(readCaptionVisibility(visibleButton), true);
  assert.equal(readCaptionVisibility({ getAttribute: () => "mixed" }), null);

  for (const captionsVisible of [false, true]) {
    assert.equal(hasPlayableSubtitles({
      source: "youtube",
      videoId: "video-1",
      trackVideoId: "video-1",
      trackKey: "lang=en|kind||vssId.en|",
      trackPending: false,
      cuesByKey: new Map([["cue", { text: "cached" }]]),
      phrases,
      minimumPhraseCount: 3,
      captionsVisible
    }), true);
  }
});

test("unreceived, pending, stale-video, and changed-track data are unavailable", () => {
  const base = {
    source: "youtube",
    videoId: "video-2",
    trackVideoId: "video-2",
    trackKey: "lang=en",
    trackPending: false,
    cuesByKey: new Map([["cue", { text: "old" }]]),
    phrases,
    minimumPhraseCount: 3
  };
  assert.equal(hasPlayableSubtitles(base), true);
  assert.equal(hasPlayableSubtitles({ ...base, videoId: "video-3" }), false);
  assert.equal(hasPlayableSubtitles({ ...base, trackPending: true }), false);
  assert.equal(hasPlayableSubtitles({ ...base, trackKey: "" }), false);
  assert.equal(hasPlayableSubtitles({ ...base, trackVideoId: "" }), false);
  assert.equal(hasPlayableSubtitles({ ...base, phrases: [] }), false);
});

test("a selected file remains playable while YouTube CC is off", () => {
  const fileTrack = { videoId: "video-1", phrases };
  assert.equal(hasPlayableSubtitles({
    source: "file",
    videoId: "video-1",
    fileTrack,
    captionsVisible: false
  }), true);
  assert.equal(hasPlayableSubtitles({
    source: "file",
    videoId: "video-2",
    fileTrack,
    captionsVisible: false
  }), false);
});

test("queue dispatch continues independently of CC, but respects SubVo and video pauses", () => {
  assert.equal(canDispatchSubtitleQueue({ ...readyQueue, captionsVisible: false }), true);
  assert.equal(canDispatchSubtitleQueue({ ...readyQueue, captionsVisible: true }), true);
  assert.equal(canDispatchSubtitleQueue({ ...readyQueue, userPaused: true }), false);
  assert.equal(canDispatchSubtitleQueue({ ...readyQueue, enabled: false }), false);
  assert.equal(canDispatchSubtitleQueue({ ...readyQueue, trackAvailable: false }), false);
});

test("paused preparation is opt-in and still requires an active ready session and track", () => {
  const paused = { ...readyQueue, userPaused: true, prepareWhilePaused: true };
  assert.equal(canDispatchSubtitleQueue(paused), true);
  for (const key of ["enabled", "sessionActive", "sessionReady", "hasVideo", "trackAvailable"]) {
    assert.equal(canDispatchSubtitleQueue({ ...paused, [key]: false }), false, key);
  }
  assert.equal(canDispatchSubtitleQueue({ ...paused, seeking: true }), false);
  assert.equal(canDispatchSubtitleQueue({ ...paused, prepareWhilePaused: false }), false);
});

test("the CC observer only updates visibility and never changes the active voice session", async () => {
  const source = await readFile(new URL("../src/content/youtube-content.js", import.meta.url), "utf8");
  const checkCaptionButton = source.match(/  checkCaptionButton\(\) \{([\s\S]*?)\n  \}/)?.[1];
  assert.ok(checkCaptionButton, "caption button handler exists");
  assert.match(checkCaptionButton, /youtubeCaptionsVisible = visible/);
  assert.match(checkCaptionButton, /pushState\(\)/);
  assert.doesNotMatch(checkCaptionButton, /startFreshSession|stopVoiceForMissingTrack|clearVoiceWork|resetForCurrentTime|queueCursor|sessionId|generation/);
  assert.doesNotMatch(source, /stopVoiceForMissingTrack/);

  const queueMore = source.match(/  queueMore\(\) \{([\s\S]*?)\n  \}/)?.[1];
  assert.ok(queueMore, "subtitle queue handler exists");
  assert.match(queueMore, /canDispatchSubtitleQueue/);
  assert.doesNotMatch(queueMore, /captionsVisible|youtubeCaptionsVisible|activeTrackVisible|trackVisible/);
});

test("source and video changes invalidate old work before dispatching new phrases", async () => {
  const source = await readFile(new URL("../src/content/youtube-content.js", import.meta.url), "utf8");
  const selectSource = source.match(/  async selectSubtitleSource\(source,.*?\) \{([\s\S]*?)\n  \}/)?.[1];
  assert.ok(selectSource, "source switching handler exists");
  assert.ok(selectSource.indexOf("await this.stopForSubtitleChange(") >= 0);
  assert.ok(selectSource.indexOf("await this.stopForSubtitleChange(") < selectSource.indexOf("this.subtitleSources.select"));
  assert.ok(selectSource.indexOf("this.subtitleSources.select") < selectSource.indexOf("this.startFreshSession()"));

  const resetPage = source.match(/  resetPage\(id, video\) \{([\s\S]*?)\n  \}/)?.[1];
  assert.ok(resetPage, "video reset handler exists");
  for (const invalidated of ["this.trackKey = \"\"", "this.trackVideoId = \"\"", "this.phrases = []", "this.generation += 1"]) {
    assert.ok(resetPage.includes(invalidated), `video change invalidates ${invalidated}`);
  }

  const speechGuard = source.match(/  isCurrentSpeechPayload\(payload\) \{([\s\S]*?)\n  \}/)?.[1];
  assert.ok(speechGuard, "Piper callback guard exists");
  for (const identity of ["payload.sessionId === this.sessionId", "payload.generation === this.generation", "payload.videoId === this.videoId", "payload.trackKey === this.activeTrackKey"]) {
    assert.ok(speechGuard.includes(identity), `Piper callback checks ${identity}`);
  }
});
