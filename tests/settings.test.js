/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_VOICE_ID, getVoiceModel, isBufferSize, normalizePiperLengthScale, normalizeSettings, VOICE_MODELS } from "../src/shared/protocol.js";
import {
  choosePiperLengthScaleForMeasuredPcm,
  choosePiperLengthScale,
  choosePiperLengthScaleForCue,
  estimateNaturalSpeechDuration,
  missesSpeechWindow,
  updateSpeechDurationCalibration
} from "../src/sync/speech-speed.js";

test("Piper length scale always stays in the allowed fast range", () => {
  assert.equal(normalizePiperLengthScale(0.3), 0.4);
  assert.equal(normalizePiperLengthScale(0.4), 0.4);
  assert.equal(normalizePiperLengthScale(0.65), 0.65);
  assert.equal(normalizePiperLengthScale(0.83), 0.83);
  assert.equal(normalizePiperLengthScale(1.4), 1);
  assert.equal(normalizePiperLengthScale(Number.NaN), 1);
});

test("removed manual speed and pitch settings cannot disable automatic Piper tempo", () => {
  assert.deepEqual(
    (({ autoSpeedEnabled, speechSpeed, pitchSemitones }) => ({ autoSpeedEnabled, speechSpeed, pitchSemitones }))(normalizeSettings()),
    { autoSpeedEnabled: true, speechSpeed: undefined, pitchSemitones: undefined }
  );
  assert.deepEqual(
    (({ autoSpeedEnabled, speechSpeed, pitchSemitones }) => ({ autoSpeedEnabled, speechSpeed, pitchSemitones }))(
      normalizeSettings({ autoSpeedEnabled: false, speechSpeed: 200, pitchSemitones: 2 })
    ),
    { autoSpeedEnabled: true, speechSpeed: undefined, pitchSemitones: undefined }
  );
});

test("new installs keep automatic tempo and ducking on at 15 percent", () => {
  assert.deepEqual(
    (({ autoSpeedEnabled, duckingEnabled, duckLevel }) => ({ autoSpeedEnabled, duckingEnabled, duckLevel }))(normalizeSettings()),
    { autoSpeedEnabled: true, duckingEnabled: true, duckLevel: 15 }
  );
  assert.deepEqual(
    (({ autoSpeedEnabled, duckingEnabled, duckLevel }) => ({ autoSpeedEnabled, duckingEnabled, duckLevel }))(
      normalizeSettings({ autoSpeedEnabled: false, duckingEnabled: false, duckLevel: 42 })
    ),
    { autoSpeedEnabled: true, duckingEnabled: false, duckLevel: 42 }
  );
  assert.deepEqual(
    (({ autoSpeedEnabled, duckingEnabled, duckLevel }) => ({ autoSpeedEnabled, duckingEnabled, duckLevel }))(
      normalizeSettings({ duckingEnabled: true, duckLevel: 0 })
    ),
    { autoSpeedEnabled: true, duckingEnabled: true, duckLevel: 0 }
  );
});

test("notifications default to visible and the lag threshold accepts only 1–5 seconds", () => {
  assert.equal(normalizeSettings().showNotifications, true);
  assert.equal(normalizeSettings().lagWarningThresholdSeconds, 1);
  assert.equal(normalizeSettings({ showNotifications: false }).showNotifications, false);
  for (const seconds of [1, 2, 3, 4, 5]) {
    assert.equal(normalizeSettings({ lagWarningThresholdSeconds: seconds }).lagWarningThresholdSeconds, seconds);
  }
  for (const invalid of [0, 6, 1.5, Number.NaN]) {
    assert.equal(normalizeSettings({ lagWarningThresholdSeconds: invalid }).lagWarningThresholdSeconds, 1);
  }
});

test("selected Piper voice persists and unknown voice ids fall back safely", () => {
  const april = "ru_RU-april420-medium";
  assert.equal(normalizeSettings().voiceId, DEFAULT_VOICE_ID);
  assert.equal(normalizeSettings({ voiceId: april }).voiceId, april);
  assert.equal(normalizeSettings({ voiceId: "untrusted-model-id" }).voiceId, DEFAULT_VOICE_ID);
  assert.equal(getVoiceModel(april).fileName, "ru_RU-april420-medium.onnx");
  assert.equal(getVoiceModel(april).sizeBytes, 63516201);
});

test("Piper speed uses text and the remaining caption window and clamps at 0.4", () => {
  const text = "Можно ли здесь судить о товарах?";
  const naturalDuration = estimateNaturalSpeechDuration(text);
  assert.equal(choosePiperLengthScale(text, naturalDuration * 1.5), 1);
  assert.equal(choosePiperLengthScale(text, naturalDuration * 0.8), 0.8);
  assert.equal(choosePiperLengthScale(text, naturalDuration * 0.2), 0.4);
  assert.equal(choosePiperLengthScale(text, 0), 0.4);
  assert.equal(choosePiperLengthScale(text, Number.NaN), 1);
});

test("all Piper voices recalculate queued phrase speed against the current video deadline", () => {
  const cue = {
    text: "Можно ли здесь судить о товарах?",
    start: 30,
    end: 36,
    nextStart: 36
  };
  const normal = [];
  const late = [];
  for (const voiceId of Object.keys(VOICE_MODELS)) {
    // The voice ID is deliberately kept in the loop: every selectable model
    // follows the same Piper inference path and must get the same timing rule.
    assert.ok(VOICE_MODELS[voiceId]);
    normal.push(choosePiperLengthScaleForCue(cue, 20, 0.13));
    late.push(choosePiperLengthScaleForCue(cue, 35.8, 0.13));
    assert.equal(choosePiperLengthScaleForCue(cue, 36, 0.13), 0.4);
  }
  assert.ok(normal.every((scale) => scale === normal[0]));
  assert.ok(late.every((scale) => scale === 0.4));
  assert.ok(late[0] <= normal[0]);
});

test("speech acceleration is selected against the user's video rate before minimum-rate fallback", () => {
  const text = "Можно ли здесь судить о товарах?";
  const naturalDuration = estimateNaturalSpeechDuration(text);
  const cue = { text, start: 10, end: 10 + naturalDuration / 5, nextStart: 10 + naturalDuration / 5 };
  assert.equal(choosePiperLengthScaleForCue(cue, 10, 0.13, 1), 0.4);
  assert.equal(choosePiperLengthScaleForCue(cue, 10, 0.13, 0.4), 0.5);
});

test("video slowdown is only needed when actual PCM still misses after speech acceleration", async () => {
  const { calculateRequiredVideoRate } = await import("../src/sync/video-rate.js");
  const text = "Это длинная проверочная фраза для синхронизации.";
  const naturalDuration = estimateNaturalSpeechDuration(text, 0.2);
  const cue = { text, start: 0, end: 4, nextStart: 4 };
  const scale = choosePiperLengthScaleForCue(cue, 0, 0.2, 1);
  assert.ok(scale < 1, "Piper accelerates first against the normal video rate");
  const acceleratedDuration = naturalDuration * scale;
  assert.ok(acceleratedDuration <= 4);
  assert.equal(calculateRequiredVideoRate({
    currentTime: 0, nextStart: 4, remainingAudioSeconds: acceleratedDuration,
    userRate: 1, minimumRate: 0.4
  }), 1, "video stays at the user's speed when accelerated speech fits");

  const longCue = { ...cue, nextStart: 1 };
  const cappedScale = choosePiperLengthScaleForCue(longCue, 0, 0.2, 1);
  assert.equal(cappedScale, 0.4);
  const tooLongDuration = naturalDuration * cappedScale;
  assert.ok(tooLongDuration > 1, "the capped Piper scale can still leave an overrun");
  const videoRate = calculateRequiredVideoRate({
    currentTime: 0, nextStart: 1, remainingAudioSeconds: tooLongDuration,
    userRate: 1, minimumRate: 0.4
  });
  assert.ok(videoRate < 1 && videoRate >= 0.4, "only then may video slow, without crossing its floor");
});

test("actual Piper PCM duration corrects model-specific underestimation before playback", () => {
  assert.equal(choosePiperLengthScaleForMeasuredPcm(1, 4, 2), 0.5);
  assert.equal(choosePiperLengthScaleForMeasuredPcm(0.5, 2.3, 2), 0.43);
  assert.equal(choosePiperLengthScaleForMeasuredPcm(0.4, 4, 2), null);
  assert.equal(choosePiperLengthScaleForMeasuredPcm(0.7, 1.9, 2), null);
});

test("fresh Piper duration calibration affects the next queued phrase", () => {
  const cue = { text: "Это проверочная короткая фраза.", start: 0, end: 4, nextStart: 4 };
  const before = choosePiperLengthScaleForCue(cue, 2.5, 0.13);
  const after = choosePiperLengthScaleForCue(cue, 2.5, 0.3);
  assert.ok(after <= before);
  assert.equal(choosePiperLengthScaleForCue(cue, 0, 0.13), 1);
});

test("speech duration calibration learns from the actual Piper PCM at its generated length scale", () => {
  const text = "Можно ли здесь судить о товарах?";
  const units = estimateNaturalSpeechDuration(text) / 0.13;
  const calibrated = updateSpeechDurationCalibration(0.13, text, units * 0.8 * 0.2, 0.8);
  assert.ok(calibrated > 0.13 && calibrated < 0.2);
  assert.equal(updateSpeechDurationCalibration(calibrated, "", 3, 0.8), calibrated);
});

test("buffer choices are 3, 5, 8, 10, and 15; legacy 4 migrates to 5", () => {
  assert.equal(normalizeSettings().bufferSize, 5);
  for (const value of [3, 5, 8, 10, 15]) assert.equal(isBufferSize(value), true);
  assert.equal(isBufferSize(4), false);
  assert.equal(normalizeSettings({ bufferSize: 4 }).bufferSize, 5);
  assert.equal(normalizeSettings({ bufferSize: 8 }).bufferSize, 8);
  assert.equal(normalizeSettings({ bufferSize: 6 }).bufferSize, 5);
});

test("auto speed reports a schedule overrun without truncating the phrase", () => {
  assert.equal(missesSpeechWindow(4.98, 5), false);
  assert.equal(missesSpeechWindow(5.2, 5), true);
  assert.equal(missesSpeechWindow(1, 0), true);
  assert.equal(normalizeSettings({ autoSpeedEnabled: false }).autoSpeedEnabled, true);
});

