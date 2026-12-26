/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { VoiceResumeGate } from "../src/content/voice-resume-gate.js";
import { VoiceIntentStore } from "../src/background/voice-intent-store.js";

const flush = () => new Promise(resolve => setImmediate(resolve));

test("voice intent is isolated per tab and video, and never persists without session storage", async () => {
  const data = {};
  const storage = {
    async get(k) { return k === null ? { ...data } : { [k]: data[k] }; },
    async set(v) { Object.assign(data, v); },
    async remove(keys) { for (const k of [].concat(keys)) delete data[k]; }
  };
  const store = new VoiceIntentStore(storage);
  await store.set(1, "A", "file");
  await store.set(2, "B", "youtube");
  const restarted = new VoiceIntentStore(storage);
  assert.equal((await restarted.get(1, "A")).source, "file");
  assert.equal(await restarted.get(1, ""), null);
  assert.ok(data["voiceIntent-1"]);
  assert.equal(await restarted.get(1, "C"), null);
  assert.equal((await restarted.get(2, "B")).enabled, true);
  await restarted.remove(2, "A");
  assert.ok(data["voiceIntent-2"]);
  await restarted.remove(2, "B");
  assert.equal(await restarted.get(2, "B"), null);
  assert.equal(await new VoiceIntentStore(null).set(1, "A", "file"), false);
});

test("delayed readiness starts once; manual cancellation and stale checks cannot start", async () => {
  const timers = new Map();
  let seq = 0, state = "wait", starts = 0, failures = 0, resolveCheck;
  const gate = new VoiceResumeGate({
    check: () => state === "blocked" ? new Promise(r => { resolveCheck = r; }) : state,
    ready: () => starts++, failed: () => failures++,
    schedule: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; },
    cancelTimer: id => timers.delete(id)
  });
  gate.start({ videoId: "A" });
  await flush();
  assert.equal(gate.pending, true);
  state = "ready";
  gate.kick();
  await flush();
  gate.kick();
  assert.equal(starts, 1);
  assert.equal(timers.size, 0);
  state = "blocked";
  gate.start({ videoId: "B" });
  await flush();
  gate.cancel();
  resolveCheck("ready");
  await flush();
  assert.equal(starts, 1);
  assert.equal(failures, 0);
});

test("failure and timeout stop restoration even when a readiness check hangs", async () => {
  let deadline, failures = 0, starts = 0;
  const gate = new VoiceResumeGate({
    check: () => new Promise(() => {}), ready: () => starts++, failed: () => failures++,
    schedule: fn => { deadline = fn; return 1; }, cancelTimer() {}
  });
  gate.start({ videoId: "A" });
  await flush();
  deadline();
  assert.equal(gate.pending, false);
  assert.equal(failures, 1);
  assert.equal(starts, 0);
});
