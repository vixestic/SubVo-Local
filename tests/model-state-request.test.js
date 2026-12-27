/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { withUiTimeout } from "../src/popup/model-state-request.js";

test("model status UI checks time out without cancelling the underlying model operation", async () => {
  let resolveUnderlying;
  let underlyingFinished = false;
  const underlying = new Promise((resolve) => { resolveUnderlying = resolve; })
    .then((value) => { underlyingFinished = true; return value; });
  await assert.rejects(withUiTimeout(underlying, 5, "UI timeout"), /UI timeout/);
  assert.equal(underlyingFinished, false);
  resolveUnderlying({ status: "ready" });
  assert.deepEqual(await underlying, { status: "ready" });
  assert.equal(underlyingFinished, true);
});

test("popup checks models concurrently and protects local results from stale refreshes", async () => {
  const popup = await readFile("popup/popup.js", "utf8");
  assert.match(popup, /await Promise\.all\(models\.map\(\(model\) => checkModelState\(model\.id\)\)\)/);
  assert.match(popup, /6500/);
  assert.match(popup, /previousState\?\.status && previousState\.status !== "checking"/);
  assert.match(popup, /modelStateRevision\(voiceId\) !== revisionsAtRequest\.get\(voiceId\)/);
  assert.match(popup, /void loadModelStates\(\{ onlyChecking: true \}\)/);
  assert.match(popup, /void loadModelStates\(\{ voiceIds: \[voiceId\], force: true \}\)/);
});
