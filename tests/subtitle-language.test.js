/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTrackLanguages, subtitleLanguageBadge } from "../src/shared/subtitle-language.js";

const page = (source, target = "") => ({
  source: "youtube", trackFound: true, trackPending: false,
  trackLanguages: normalizeTrackLanguages(source, target)
});

test("YouTube language badges show original and translated language codes", () => {
  assert.equal(subtitleLanguageBadge(page("en")).text, "EN");
  assert.equal(subtitleLanguageBadge(page("ru")).text, "RU");
  assert.equal(subtitleLanguageBadge(page("en", "ru")).text, "EN > RU");
  assert.equal(subtitleLanguageBadge(page("uk")).text, "UK");
  assert.match(subtitleLanguageBadge(page("en", "ru")).title, /Английский → Русский/);
});

test("badges are hidden for files, missing tracks, pending tracks and unknown languages", () => {
  const ready = page("en", "ru");
  for (const state of [null, { ...ready, source: "file" }, { ...ready, trackFound: false },
    { ...ready, trackPending: true }, { ...ready, trackLanguages: null }, page("invalid_code"), page("en", "bad_code")]) {
    assert.equal(subtitleLanguageBadge(state), null);
  }
});

test("language tags are validated and script variants remain distinguishable", () => {
  assert.deepEqual(normalizeTrackLanguages("en-US", "ru"), { source: "en-US", target: "ru" });
  assert.equal(subtitleLanguageBadge(page("zh-Hans", "zh-Hant")).text, "ZH-HANS > ZH-HANT");
  assert.equal(normalizeTrackLanguages("und"), null);
  assert.equal(normalizeTrackLanguages("en", "???"), null);
});
