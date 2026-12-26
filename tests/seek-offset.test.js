/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { audioOffsetForCue } from "../src/audio/seek-offset.js";

const cue = { start: 10, end: 14 };

test("seek offset estimates a proportional position inside the prepared phrase", () => {
  assert.equal(audioOffsetForCue(cue, 12, 6, 22050), 3);
  assert.equal(audioOffsetForCue(cue, 11, 6, 22050), 1.5);
});

test("seek offset is bounded before and after the phrase and never points past PCM", () => {
  assert.equal(audioOffsetForCue(cue, 9, 6, 4), 0);
  assert.equal(audioOffsetForCue(cue, 15, 6, 4), 5.75);
  assert.equal(audioOffsetForCue(cue, 12, 0, 22050), 0);
  assert.equal(audioOffsetForCue({ start: 3, end: 3 }, 3, 5, 10), 0);
});
