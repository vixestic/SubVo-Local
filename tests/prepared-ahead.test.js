/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { preparedPrefixEnd, shouldResumePreparedPause } from "../src/sync/prepared-ahead.js";

const phrases = [
  { id: "a", start: 10, end: 12 },
  { id: "b", start: 12, end: 14 },
  { id: "c", start: 14, end: 16 },
  { id: "d", start: 16, end: 18 }
];

test("prepared range begins at playhead and ends at the last consecutive PCM-ready phrase", () => {
  assert.equal(preparedPrefixEnd(
    phrases, 11, { id: "a", start: 10, end: 12 },
    [{ id: "b" }, { id: "c" }], 30
  ), 16);
});

test("pending or synthesizing phrases stop the prepared prefix even if later PCM is ready", () => {
  assert.equal(preparedPrefixEnd(
    phrases, 11, { id: "a" }, [{ id: "c" }], 30
  ), 12);
  assert.equal(preparedPrefixEnd(phrases, 11, null, [{ id: "b" }, { id: "c" }], 30), null);
});

test("seek uses the new playhead and bounds the endpoint to known video duration", () => {
  assert.equal(preparedPrefixEnd(phrases, 15, null, [{ id: "c" }, { id: "d" }], 17), 17);
  assert.equal(preparedPrefixEnd(phrases, 18, null, [{ id: "d" }], 30), null);
  assert.equal(preparedPrefixEnd(phrases, 10, null, [{ id: "a" }], Number.NaN), null);
});

test("an extension-owned pause resumes when prepared PCM is available ahead", () => {
  assert.equal(shouldResumePreparedPause({
    enabled: true,
    pauseOwner: "buffer",
    userPaused: false,
    seeking: false,
    currentTime: 11,
    preparedEnd: 14
  }), true);
});

test("prepared PCM never overrides a user pause or resumes while seeking", () => {
  const state = {
    enabled: true,
    pauseOwner: "buffer",
    userPaused: false,
    seeking: false,
    currentTime: 11,
    preparedEnd: 14
  };
  assert.equal(shouldResumePreparedPause({ ...state, userPaused: true }), false);
  assert.equal(shouldResumePreparedPause({ ...state, seeking: true }), false);
  assert.equal(shouldResumePreparedPause({ ...state, pauseOwner: "error" }), false);
});
