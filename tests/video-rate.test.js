/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateRequiredVideoRate,
  PlaybackRateController,
  VIDEO_RATE_MINIMUM
} from "../src/sync/video-rate.js";

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("phrase-specific rate stays at the user's speed when the real PCM fits", () => {
  assert.equal(calculateRequiredVideoRate({
    currentTime: 20,
    nextStart: 24,
    remainingAudioSeconds: 3,
    userRate: 1.25
  }), 1.25);
});

test("phrase-specific rate calculates only the small slowdown required by remaining time", () => {
  assert.equal(calculateRequiredVideoRate({
    currentTime: 20,
    nextStart: 24,
    remainingAudioSeconds: 5,
    userRate: 1.25
  }), 0.8);
  assert.equal(calculateRequiredVideoRate({
    currentTime: 22,
    nextStart: 24,
    remainingAudioSeconds: 3,
    userRate: 1.25
  }), 2 / 3);
});

test("video slowdown uses 0.6 only when needed and never crosses the user's lower speed", () => {
  const neededFloor = calculateRequiredVideoRate({
    currentTime: 20,
    nextStart: 24,
    remainingAudioSeconds: 8,
    userRate: 1.5
  });
  assert.equal(neededFloor, VIDEO_RATE_MINIMUM);

  const belowFloor = calculateRequiredVideoRate({
    currentTime: 20,
    nextStart: 22,
    remainingAudioSeconds: 8,
    userRate: 0.5
  });
  assert.equal(belowFloor, 0.5, "the extension never speeds up a user-selected rate below 0.6x");

  const cannotAccelerate = calculateRequiredVideoRate({
    currentTime: 20,
    nextStart: 28,
    remainingAudioSeconds: 4,
    userRate: 1.1
  });
  assert.equal(cannotAccelerate, 1.1);
});

test("controller changes rate gradually, honors recovery hysteresis, and restores the baseline", async () => {
  const video = { playbackRate: 1.25 };
  const rate = new PlaybackRateController({ rampMs: 45, recoveryHoldMs: 30, frameMs: 4 });
  rate.start(video);
  rate.update(video, { speechActive: true, requiredRate: 0.8 });
  assert.equal(video.playbackRate, 1.25, "the start of the transition is not a jump");
  await wait(60);
  assert.ok(Math.abs(video.playbackRate - 0.8) < 0.01);

  rate.update(video, { speechActive: true, requiredRate: 1.22 });
  await wait(20);
  assert.ok(video.playbackRate < 1.25, "hysteresis avoids a tiny upward/downward toggle");

  rate.update(video, { speechActive: true, requiredRate: 1.24 });
  await wait(65);
  assert.ok(Math.abs(video.playbackRate - 1.25) < 0.01, "the user's speed returns when the real interval fits");
});

test("a soon queued phrase keeps a reduced rate briefly without an active source", async () => {
  const video = { playbackRate: 1 };
  const rate = new PlaybackRateController({ rampMs: 35, recoveryHoldMs: 20, frameMs: 4 });
  rate.start(video);
  rate.update(video, { speechActive: true, requiredRate: 0.6 });
  await wait(50);
  assert.ok(Math.abs(video.playbackRate - 0.6) < 0.01);

  rate.update(video, { speechQueued: true });
  await wait(50);
  assert.ok(Math.abs(video.playbackRate - 0.6) < 0.01, "nearby queued speech prevents rate flapping");

  rate.update(video, { speechQueued: false });
  await wait(100);
  assert.ok(Math.abs(video.playbackRate - 1) < 0.01);
});

test("manual playback-rate changes replace the baseline during synchronization", async () => {
  const video = { playbackRate: 1 };
  const rate = new PlaybackRateController({ rampMs: 40, recoveryHoldMs: 20, frameMs: 4 });
  rate.start(video);
  rate.update(video, { speechActive: true, requiredRate: 0.7 });
  await wait(55);
  assert.ok(Math.abs(video.playbackRate - 0.7) < 0.01);

  video.playbackRate = 1.5;
  rate.onRateChange(video);
  rate.update(video, { speechActive: true, requiredRate: 1.0 });
  await wait(55);
  assert.ok(Math.abs(video.playbackRate - 1.0) < 0.02);

  rate.restore({ durationMs: 35 });
  await wait(55);
  assert.ok(Math.abs(video.playbackRate - 1.5) < 0.01);
});

test("raising the minimum during playback immediately prevents further slowdown below it", () => {
  const video = { playbackRate: 1 };
  const controller = new PlaybackRateController({ rampMs: 0 });
  controller.update(video, { speechActive: true, requiredRate: 0.6 });
  assert.equal(video.playbackRate, 0.6);
  controller.setMinimumRate(0.9);
  assert.equal(video.playbackRate, 0.9);
  controller.update(video, { speechActive: true, requiredRate: 0.4 });
  assert.equal(video.playbackRate, 0.9);
  controller.restore({ durationMs: 0 });
});
