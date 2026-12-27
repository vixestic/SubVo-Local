/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { shouldOfferSubtitleReloadHint } from "../src/content/subtitle-reload-policy.js";

const eligible = {
  dataConsentGranted: true,
  supportedPage: true,
  videoFound: true,
  videoId: "video-1",
  source: "youtube",
  bridgeReady: true,
  subtitlesVisible: true,
  trackFound: false,
  trackPending: false,
  error: ""
};

test("the reload hint requires consent, a supported current video, ready bridge and visibly enabled captions", () => {
  assert.equal(shouldOfferSubtitleReloadHint(eligible), true);
  for (const blocked of [
    { dataConsentGranted: false },
    { supportedPage: false },
    { videoFound: false },
    { videoId: "" },
    { source: "file" },
    { bridgeReady: false },
    { subtitlesVisible: false },
    { subtitlesVisible: null },
    { trackFound: true },
    { trackPending: true },
    { error: "Timedtext failed" }
  ]) assert.equal(shouldOfferSubtitleReloadHint({ ...eligible, ...blocked }), false);
});
