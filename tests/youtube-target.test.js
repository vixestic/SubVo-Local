/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { isSupportedYouTubeUrl, youtubeVideoId } from "../src/shared/youtube-target.js";

test("YouTube targeting supports www and bare desktop hosts only over HTTPS", () => {
  assert.equal(isSupportedYouTubeUrl("https://youtube.com/watch?v=abc"), true);
  assert.equal(isSupportedYouTubeUrl("https://www.youtube.com/watch?v=abc"), true);
  assert.equal(isSupportedYouTubeUrl("http://www.youtube.com/watch?v=abc"), false);
  assert.equal(isSupportedYouTubeUrl("https://youtube.com.attacker.invalid/watch?v=abc"), false);
  assert.equal(isSupportedYouTubeUrl("https://m.youtube.com/watch?v=abc"), false);
});

test("video identity is read only from a supported /watch URL", () => {
  assert.equal(youtubeVideoId("https://youtube.com/watch?v=video-1"), "video-1");
  assert.equal(youtubeVideoId("https://www.youtube.com/watch?v=video-2"), "video-2");
  assert.equal(youtubeVideoId("https://www.youtube.com/shorts/video-3"), "");
});
