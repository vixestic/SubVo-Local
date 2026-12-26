/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSettings } from "../src/shared/protocol.js";
import { scheduleSpeechVolume, SPEECH_VOLUME_RAMP_SECONDS } from "../src/audio/speech-volume.js";
import { shouldResumeVoicePreview } from "../src/content/voice-preview-policy.js";

function fakeGain(initial = 1, hold = true) {
  const calls = [];
  const gain = {
    value: initial,
    cancelScheduledValues: (time) => calls.push(["cancel", time]),
    setValueAtTime: (value, time) => calls.push(["set", value, time]),
    linearRampToValueAtTime: (value, time) => calls.push(["ramp", value, time])
  };
  if (hold) gain.cancelAndHoldAtTime = (time) => calls.push(["hold", time]);
  return { node: { gain }, calls };
}

test("speech volume defaults to 100 and normalizes the saved range", () => {
  assert.equal(normalizeSettings({}).speechVolume, 100);
  assert.equal(normalizeSettings({ speechVolume: 0 }).speechVolume, 0);
  assert.equal(normalizeSettings({ speechVolume: 43.6 }).speechVolume, 44);
  assert.equal(normalizeSettings({ speechVolume: 160 }).speechVolume, 100);
  assert.equal(normalizeSettings({ speechVolume: -3 }).speechVolume, 0);
});

test("speech volume smoothly applies silence, intermediate level, and full level", () => {
  const { node, calls } = fakeGain(0.5);
  assert.equal(scheduleSpeechVolume(node, { currentTime: 4 }, 0), 0);
  assert.deepEqual(calls.splice(0), [
    ["hold", 4], ["ramp", 0, 4 + SPEECH_VOLUME_RAMP_SECONDS]
  ]);
  assert.equal(scheduleSpeechVolume(node, { currentTime: 8 }, 37), 37);
  assert.deepEqual(calls.splice(0), [
    ["hold", 8], ["ramp", 0.37, 8 + SPEECH_VOLUME_RAMP_SECONDS]
  ]);
  assert.equal(scheduleSpeechVolume(node, { currentTime: 10 }, 100), 100);
  assert.deepEqual(calls, [["hold", 10], ["ramp", 1, 10 + SPEECH_VOLUME_RAMP_SECONDS]]);
});

test("speech volume fallback smoothly replaces any scheduled ramp", () => {
  const { node, calls } = fakeGain(0.2, false);
  assert.equal(scheduleSpeechVolume(node, { currentTime: 2 }, 60), 60);
  assert.deepEqual(calls, [
    ["cancel", 2], ["set", 0.2, 2], ["ramp", 0.6, 2 + SPEECH_VOLUME_RAMP_SECONDS]
  ]);
});

test("preview only resumes the same video when the test owned the pause and intent is unchanged", () => {
  const base = {
    sameVideo: true,
    ownsPause: true,
    allowResume: true,
    userIntentChanged: false,
    videoPaused: true,
    videoEnded: false
  };
  assert.equal(shouldResumeVoicePreview(base), true);
  assert.equal(shouldResumeVoicePreview({ ...base, ownsPause: false }), false);
  assert.equal(shouldResumeVoicePreview({ ...base, sameVideo: false }), false);
  assert.equal(shouldResumeVoicePreview({ ...base, userIntentChanged: true }), false);
  assert.equal(shouldResumeVoicePreview({ ...base, allowResume: false }), false);
  assert.equal(shouldResumeVoicePreview({ ...base, videoPaused: false }), false);
  assert.equal(shouldResumeVoicePreview({ ...base, videoEnded: true }), false);
});
