/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { AudioContextGate } from "../src/audio/audio-context-gate.js";

function makeContext() {
  const calls = [];
  const context = {
    state: "running",
    calls,
    async suspend() {
      calls.push("suspend");
      await new Promise((resolve) => setTimeout(resolve, 2));
      this.state = "suspended";
    },
    async resume() {
      calls.push("resume");
      await new Promise((resolve) => setTimeout(resolve, 2));
      this.state = "running";
    }
  };
  return context;
}

test("pause and resume transitions serialize and continue the same source once", async () => {
  const context = makeContext();
  const gate = new AudioContextGate(context);
  let userPaused = true;
  let startCount = 0;
  const source = { start() { startCount += 1; } };

  const pause = gate.setPaused(true);
  const blockedStart = gate.startSource(source, () => !userPaused);
  await Promise.all([pause, blockedStart]);
  assert.equal(startCount, 0, "user pause does not start pending audio");
  assert.equal(context.state, "suspended");

  userPaused = false;
  const firstResume = gate.startSource(source, () => !userPaused);
  const duplicateResume = gate.startSource(source, () => !userPaused);
  assert.deepEqual(await Promise.all([firstResume, duplicateResume]), [true, false]);
  assert.equal(startCount, 1, "the original source starts once without a duplicate");
  assert.equal(context.state, "running");
  assert.deepEqual(context.calls, ["suspend", "resume"]);
});

test("a pause queued during resume leaves the context suspended until the next play", async () => {
  const context = makeContext();
  const gate = new AudioContextGate(context);
  const resume = gate.setPaused(false);
  const pause = gate.setPaused(true);
  await Promise.all([resume, pause]);
  assert.equal(context.state, "suspended");
  await gate.setPaused(false);
  assert.equal(context.state, "running");
});

test("a resumed source can begin at a bounded seek offset", async () => {
  const context = makeContext();
  const gate = new AudioContextGate(context);
  const starts = [];
  const source = { start(...args) { starts.push(args); } };
  assert.equal(await gate.startSource(source, () => true, 1.25), true);
  assert.deepEqual(starts, [[0, 1.25]]);
});
