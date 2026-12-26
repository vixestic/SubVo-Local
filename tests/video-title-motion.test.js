/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { getVideoTitleMotion, VIDEO_TITLE_END_PAUSE_MS, VIDEO_TITLE_START_DELAY_MS } from "../src/popup/video-title-motion.js";

test("video title starts after a short delay and holds at the end for about one second", () => {
  assert.equal(VIDEO_TITLE_START_DELAY_MS, 500);
  assert.equal(VIDEO_TITLE_END_PAUSE_MS, 1200);
  const motion = getVideoTitleMotion(600);
  assert.ok(motion.scrollDurationMs < 16000, "600px title scroll should not crawl");
  assert.ok(Math.abs(motion.cycleDurationMs * (1 - motion.endOffset) - 1200) < 1);
});

test("longer titles take proportionally longer to scroll without extending the end pause", () => {
  const short = getVideoTitleMotion(300);
  const long = getVideoTitleMotion(900);
  assert.ok(long.scrollDurationMs > short.scrollDurationMs);
  assert.ok(Math.abs(long.cycleDurationMs * (1 - long.endOffset) - VIDEO_TITLE_END_PAUSE_MS) < 1);
});
