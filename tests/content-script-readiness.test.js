/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { CONTENT_SCRIPT_STATE_VERSION } from "../src/shared/protocol.js";
import { getContentScriptReadiness } from "../src/shared/content-script-readiness.js";

test("reload guidance is limited to YouTube tabs with a missing or old content script", () => {
  assert.equal(getContentScriptReadiness("https://www.youtube.com/watch?v=abc", {
    state: { contentScriptStateVersion: CONTENT_SCRIPT_STATE_VERSION }
  }), "current");
  assert.equal(getContentScriptReadiness("https://www.youtube.com/watch?v=abc", {
    state: { contentScriptStateVersion: CONTENT_SCRIPT_STATE_VERSION - 1 }
  }), "outdated");
  assert.equal(getContentScriptReadiness("https://www.youtube.com/watch?v=abc", {}), "unavailable");
  assert.equal(getContentScriptReadiness("https://example.com/", {}), "not-youtube");
});
