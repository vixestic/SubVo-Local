/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { scheduleSpeechEnvelope } from "../src/audio/speech-envelope.js";

function mockGain() {
  const calls = [];
  return {
    calls,
    gain: {
      cancelScheduledValues: (time) => calls.push(["cancel", time]),
      setValueAtTime: (value, time) => calls.push(["set", value, time]),
      linearRampToValueAtTime: (value, time) => calls.push(["ramp", value, time])
    }
  };
}

test("speech envelope has a brief fade-in and fades out at the source end", () => {
  const gain = mockGain();
  assert.equal(scheduleSpeechEnvelope({ currentTime: 7 }, gain, 2), true);
  assert.deepEqual(gain.calls, [
    ["cancel", 7],
    ["set", 0, 7],
    ["ramp", 1, 7.012],
    ["set", 1, 8.965],
    ["ramp", 0, 9]
  ]);
});

test("speech envelope scales transitions down for very short fragments", () => {
  const gain = mockGain();
  assert.equal(scheduleSpeechEnvelope({ currentTime: 0 }, gain, 0.08), true);
  const ramps = gain.calls.filter((call) => call[0] === "ramp");
  assert.ok(ramps[0][2] < 0.08);
  assert.equal(ramps.at(-1)[2], 0.08);
  assert.equal(scheduleSpeechEnvelope({ currentTime: 0 }, mockGain(), 0), false);
});
