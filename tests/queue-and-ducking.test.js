/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { PcmQueue, pcmCacheKey } from "../src/audio/pcm-queue.js";
import { DuckingController } from "../src/audio/ducking.js";
import { cueNeedsPreparationPause, earliestScheduledCue, shouldPauseForBuffer } from "../src/sync/timeline.js";

function pcm(id, start = 0) {
  const samples = new Float32Array([0.25, -0.25]);
  return {
    id,
    start,
    end: start + 1,
    sampleRate: 22050,
    pcm: samples,
    basePcm: samples,
    timingEstimated: true
  };
}

test("a phrase being synthesized remains visible to scheduling and triggers a wait when due", () => {
  const synthesizing = { id: "next", start: 8, end: 10 };
  const next = earliestScheduledCue([], [], synthesizing);
  assert.equal(next, synthesizing);
  assert.equal(cueNeedsPreparationPause(next, 8), true);
  assert.equal(cueNeedsPreparationPause(next, 7), false);
});

test("the scheduler chooses the earliest phrase across ready, pending, and synthesizing work", () => {
  const ready = { id: "ready", start: 12, end: 13 };
  const pending = { id: "pending", start: 10, end: 11 };
  const synthesizing = { id: "synth", start: 11, end: 12 };
  assert.equal(earliestScheduledCue([ready], [pending], synthesizing), pending);
});

test("buffer wait pauses only when current speech is absent and no due PCM is ready", () => {
  const state = {
    playing: true,
    userPaused: false,
    speechActive: false,
    nextCue: { id: "next", start: 8, end: 9 },
    currentTime: 8,
    readyDue: false
  };
  assert.equal(shouldPauseForBuffer(state), true);
  assert.equal(shouldPauseForBuffer({ ...state, speechActive: true }), false);
  assert.equal(shouldPauseForBuffer({ ...state, readyDue: true }), false);
  assert.equal(shouldPauseForBuffer({ ...state, userPaused: true }), false);
  assert.equal(shouldPauseForBuffer({ ...state, nextCue: { start: 10, end: 11 } }), false);
});

test("queue plays due items in time order and frees PCM after use", () => {
  const queue = new PcmQueue({ limit: 3, maxBytes: 1024 });
  queue.begin("session-a", 1);
  assert.equal(queue.enqueue(pcm("later", 2), "session-a", 1), true);
  assert.equal(queue.enqueue(pcm("now", 1), "session-a", 1), true);
  const first = queue.takeDue(1);
  assert.equal(first.id, "now");
  assert.equal(queue.finish("now"), true);
  assert.equal(first.pcm, null);
  assert.equal(queue.takeDue(1.5), null);
  assert.equal(queue.takeDue(2).id, "later");
  assert.equal(queue.readyCount, 0);
});

test("seek generation resets the queue and rejects old worker callbacks", () => {
  const queue = new PcmQueue({ limit: 4, maxBytes: 1024 });
  queue.begin("session-a", 8);
  const stale = pcm("old", 20);
  assert.equal(queue.enqueue(stale, "session-a", 8), true);
  queue.begin("session-a", 9);
  assert.equal(stale.pcm[0], 0, "seek zeroes discarded PCM");
  const late = pcm("late", 21);
  assert.equal(queue.enqueue(late, "session-a", 8), false);
  assert.equal(late.pcm[0], 0, "stale response is zeroed immediately");
  assert.equal(queue.count, 0);
});

test("seek rebases generation while preserving reusable AudioBuffer and dropping passed phrases", () => {
  const queue = new PcmQueue({ limit: 4, maxBytes: 1024 });
  queue.begin("session-seek", 4);
  const passed = pcm("passed", 10);
  const current = pcm("current", 11);
  current.end = 13;
  assert.equal(queue.enqueue(passed, "session-seek", 4), true);
  assert.equal(queue.enqueue(current, "session-seek", 4), true);

  const active = queue.takeDue(10);
  const audioData = new Float32Array([0.4, -0.4, 0.2, -0.2]);
  const audioBuffer = {
    duration: 2,
    sampleRate: 2,
    numberOfChannels: 1,
    getChannelData() { return audioData; }
  };
  active.pcm.fill(0);
  active.pcm = null;
  assert.equal(queue.requeueActiveBuffer(audioBuffer).id, "passed");
  assert.ok(Math.abs(audioData[0] - 0.4) < 1e-6, "requeue keeps the active audio intact");

  const removed = queue.rebase("session-seek", 5, (item) => item.end > 11);
  assert.deepEqual(removed, ["passed"]);
  assert.equal(audioData[0], 0, "a cue fully before the target is released");
  assert.equal(queue.readyCount, 1);
  assert.equal(queue.bytes, current.pcm.byteLength);
  assert.equal(queue.generation, 5);

  const reusable = queue.items[0];
  assert.equal(reusable.id, "current");
  const stale = pcm("stale", 20);
  assert.equal(queue.enqueue(stale, "session-seek", 4), false);
  assert.equal(stale.pcm[0], 0);
});

test("an active AudioBuffer can be returned to the ready queue without copying PCM", () => {
  const queue = new PcmQueue({ limit: 3, maxBytes: 1024 });
  queue.begin("session-replay", 1);
  const cue = pcm("repeat", 3);
  cue.pcm = new Float32Array([0.1, 0.2, 0.3]);
  cue.basePcm = cue.pcm.slice();
  const expectedBytes = cue.pcm.byteLength;
  queue.enqueue(cue, "session-replay", 1);
  const active = queue.takeDue(3);
  active.pcm.fill(0);
  active.pcm = null;
  const channel = new Float32Array([0.1, 0.2, 0.3]);
  const buffer = { duration: 3, sampleRate: 1, numberOfChannels: 1, getChannelData: () => channel };
  queue.requeueActiveBuffer(buffer);

  assert.equal(queue.count, 1);
  assert.equal(queue.bytes, expectedBytes + cue.basePcm.byteLength);
  assert.equal(queue.hasDue(4), true);
  assert.equal(queue.takeDue(4).audioBuffer, buffer);
  queue.finish("repeat");
  assert.deepEqual([...channel], [0, 0, 0]);
  assert.equal(queue.bytes, 0);
});

test("completed Piper PCM is cached by voice and generated length scale", () => {
  const channel = new Float32Array([0.1, 0.2, 0.3, 0.4]);
  const queuedPcm = channel.slice();
  const audioBuffer = {
    duration: 4 / 22050,
    sampleRate: 22050,
    numberOfChannels: 1,
    getChannelData: () => channel
  };
  const queue = new PcmQueue({ limit: 3, maxBytes: 16, cacheMaxBytes: 16, cacheTtlMs: 60_000 });
  queue.begin("session-cache", 1);
  const phrase = {
    ...pcm("cached", 2),
    end: 3,
    text: "Пример фразы.",
    cacheText: "Пример фразы.",
    voiceId: "ru_RU-april420-medium",
    lengthScale: 0.8,
    cacheKey: pcmCacheKey("Пример фразы.", "ru_RU-april420-medium", 0.8)
  };
  phrase.pcm = queuedPcm;
  phrase.basePcm = queuedPcm;
  phrase.byteLength = phrase.pcm.byteLength;
  assert.equal(queue.enqueue(phrase, "session-cache", 1), true);
  queue.takeDue(2);
  assert.equal(queue.cacheActive("cached", audioBuffer), true);
  assert.equal(queue.bytes, 0);
  assert.equal(queue.cacheBytes, 16);
  assert.equal(queue.totalBytes, 16);

  const restored = queue.reuseCached({ ...phrase, start: 4, end: 5 }, {
    voiceId: "ru_RU-april420-medium",
    lengthScale: 0.8
  }, "session-cache", 1);
  assert.equal(restored.item.audioBuffer, audioBuffer);
  assert.equal(restored.item.basePcm, null);
  assert.equal(restored.item.lengthScale, 0.8);
  assert.equal(restored.item.start, 4);
  assert.equal(queue.cacheBytes, 0);
  assert.equal(queue.bytes, 16);
  queue.takeDue(4);
  queue.finish("cached");
  assert.equal(queue.totalBytes, 0);
  assert.deepEqual([...channel], [0, 0, 0, 0]);
});

test("ready Piper PCM occupies one array for playback and rewind caching", () => {
  const queue = new PcmQueue({ limit: 3, maxBytes: 128 });
  queue.begin("session-pcm", 1);
  const natural = new Float32Array([0.1, 0.2, 0.3, 0.4]);
  const item = {
    ...pcm("single-pcm", 0),
    pcm: natural,
    basePcm: natural,
    byteLength: natural.byteLength
  };
  assert.equal(queue.enqueue(item, "session-pcm", 1), true);
  assert.equal(queue.items[0].basePcm, natural);
  assert.equal(queue.items[0].pcm, natural);
  assert.equal(queue.bytes, natural.byteLength);
});

test("creating the AudioBuffer replaces the queued PCM copy without growing the accounted memory", () => {
  const queue = new PcmQueue({ limit: 3, maxBytes: 16 });
  queue.begin("session-audio-buffer", 1);
  const samples = new Float32Array([0.2, -0.2]);
  queue.enqueue({ ...pcm("active", 0), pcm: samples, basePcm: samples }, "session-audio-buffer", 1);
  const item = queue.takeDue(0);
  const channel = new Float32Array([0.2, -0.2]);
  const audioBuffer = {
    duration: 0.1,
    sampleRate: 20,
    numberOfChannels: 1,
    getChannelData: () => channel
  };

  assert.equal(queue.attachActiveAudioBuffer(audioBuffer), true);
  assert.equal(item.pcm, null);
  assert.equal(item.basePcm, null);
  assert.equal(item.audioBuffer, audioBuffer);
  assert.equal(queue.bytes, channel.byteLength);
  assert.deepEqual([...samples], [0, 0]);
  queue.finish("active");
  assert.equal(queue.bytes, 0);
  assert.deepEqual([...channel], [0, 0]);
});

test("PCM cache key separates different Piper length scales", () => {
  assert.equal(pcmCacheKey("Пример", "voice", 0.8), pcmCacheKey("Пример", "voice", 0.8));
  assert.notEqual(pcmCacheKey("Пример", "voice", 0.8), pcmCacheKey("Пример", "voice", 0.65));
});

test("queue PCM evicts cached speech first to keep the shared 24 MiB memory bound", () => {
  const queue = new PcmQueue({ limit: 3, maxBytes: 16, cacheMaxBytes: 16 });
  queue.begin("session-eviction", 1);
  const original = pcm("old", 0);
  original.pcm = new Float32Array([0.1, 0.2]);
  original.basePcm = original.pcm;
  original.cacheText = "old";
  original.voiceId = "voice";
  original.lengthScale = 1;
  original.cacheKey = pcmCacheKey("old", "voice", 1);
  original.byteLength = original.pcm.byteLength;
  queue.enqueue(original, "session-eviction", 1);
  const data = new Float32Array([0.1, 0.2]);
  queue.takeDue(0);
  assert.equal(queue.cacheActive("old", {
    duration: 0.1,
    sampleRate: 20,
    numberOfChannels: 1,
    getChannelData: () => data
  }), true);
  const next = pcm("next", 1);
  next.pcm = new Float32Array([0.3, 0.4, 0.5]);
  next.basePcm = next.pcm;
  assert.equal(queue.enqueue(next, "session-eviction", 1), true);
  assert.equal(queue.cacheBytes, 0);
  assert.equal(queue.totalBytes, 12);
  assert.deepEqual([...data], [0, 0]);
});

test("queue enforces count and RAM byte limits", () => {
  const queue = new PcmQueue({ limit: 3, maxBytes: 16 });
  queue.begin("s", 1);
  assert.equal(queue.enqueue(pcm("a"), "s", 1), true);
  assert.equal(queue.enqueue(pcm("b"), "s", 1), true);
  assert.equal(queue.enqueue(pcm("c"), "s", 1), false);
  queue.clear();
  assert.equal(queue.bytes, 0);
});

test("queue accounts distinct PCM arrays against the memory cap", () => {
  const queue = new PcmQueue({ limit: 5, maxBytes: 32 });
  queue.begin("base-and-processed", 1);
  const base = new Float32Array(3);
  const processed = new Float32Array(3);
  assert.equal(queue.enqueue({
    ...pcm("pair", 0),
    basePcm: base,
    pcm: processed
  }, "base-and-processed", 1), true);
  assert.equal(queue.bytes, 24);
  assert.equal(queue.totalBytes, 24);
  const overflowBase = new Float32Array(2);
  const overflowProcessed = new Float32Array(2);
  assert.equal(queue.enqueue({
    ...pcm("overflow", 2),
    basePcm: overflowBase,
    pcm: overflowProcessed
  }, "base-and-processed", 1), false);
  assert.deepEqual([...overflowBase], [0, 0], "rejected base PCM is released");
});

test("PCM queue supports the largest setting while retaining the 24 MiB RAM cap", () => {
  const queue = new PcmQueue({ limit: 15 });
  assert.equal(queue.limit, 15);
  assert.equal(queue.maxBytes, 24 * 1024 * 1024);
  queue.begin("large-buffer", 1);
  for (let index = 0; index < 15; index += 1) {
    assert.equal(queue.enqueue(pcm("cue-" + index, index), "large-buffer", 1), true);
  }
  assert.equal(queue.count, 15);
  queue.setLimit(8);
  assert.equal(queue.count, 8);
});

function withFakeClock(run) {
  const originalNow = Date.now;
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  let now = 0;
  let nextId = 0;
  const timers = new Map();

  Date.now = () => now;
  globalThis.setTimeout = (callback, delay = 0) => {
    const id = ++nextId;
    timers.set(id, { at: now + Math.max(0, Number(delay) || 0), callback });
    return id;
  };
  globalThis.clearTimeout = (id) => timers.delete(id);

  const advance = (milliseconds) => {
    const target = now + milliseconds;
    let callbacks = 0;
    while (true) {
      let selectedId = null;
      let selectedTimer = null;
      for (const [id, timer] of timers) {
        if (timer.at > target) continue;
        if (!selectedTimer || timer.at < selectedTimer.at || (timer.at === selectedTimer.at && id < selectedId)) {
          selectedId = id;
          selectedTimer = timer;
        }
      }
      if (!selectedTimer) break;
      if (++callbacks > 10000) throw new Error("fake clock did not settle");
      timers.delete(selectedId);
      now = selectedTimer.at;
      selectedTimer.callback();
    }
    now = target;
  };

  try {
    run(advance);
  } finally {
    Date.now = originalNow;
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
}

test("ducking fades down and preserves a manual volume change during speech", () => {
  withFakeClock((advance) => {
    const player = { volume: 0.8 };
    const duck = new DuckingController({ transitionMs: 50, frameMs: 5 });
    duck.configure({ enabled: true, level: 0.25 });
    duck.start(player);
    assert.equal(player.volume, 0.8, "the ramp does not jump to the target immediately");
    advance(25);
    assert.ok(player.volume < 0.8 && player.volume > 0.2);
    advance(55);
    assert.ok(Math.abs(player.volume - 0.2) < 1e-10);

    player.volume = 0.6;
    duck.onVolumeChange(player);
    advance(60);
    assert.ok(Math.abs(player.volume - 0.15) < 1e-10);
    duck.restore({ durationMs: 40 });
    advance(50);
    assert.ok(Math.abs(player.volume - 0.6) < 0.01);
  });
});

test("ducking holds between nearby phrases and fades back after the final phrase", () => {
  withFakeClock((advance) => {
    const player = { volume: 0.55 };
    const duck = new DuckingController({ transitionMs: 40, frameMs: 5 });
    duck.configure({ enabled: true, level: 0.2 });
    duck.start(player);
    advance(50);
    assert.ok(Math.abs(player.volume - 0.11) < 1e-10);
    duck.restore({ delayMs: 60, durationMs: 40 });
    advance(30);
    assert.ok(Math.abs(player.volume - 0.11) < 1e-10, "the short gap avoids a volume jump");
    duck.start(player);
    advance(70);
    assert.ok(Math.abs(player.volume - 0.11) < 1e-10, "the next phrase cancels the delayed release");
    duck.restore({ durationMs: 30 });
    advance(45);
    assert.equal(player.volume, 0.55);
  });
});

test("an immediate ducking restore cancels a pending inter-phrase delay", () => {
  withFakeClock((advance) => {
    const player = { volume: 0.6 };
    const duck = new DuckingController({ transitionMs: 35, frameMs: 4 });
    duck.configure({ enabled: true, level: 0.25 });
    duck.start(player);
    advance(45);
    duck.restore({ delayMs: 200, durationMs: 30 });
    advance(20);
    duck.restore({ durationMs: 30 });
    advance(45);
    assert.equal(player.volume, 0.6, "pause/disable restores without waiting for an old phrase gap");
  });
});

test("ducking notices a manual volume change before the volumechange event arrives", () => {
  withFakeClock((advance) => {
    const player = { volume: 0.8 };
    const duck = new DuckingController({ transitionMs: 60, frameMs: 4 });
    duck.configure({ enabled: true, level: 0.25 });
    duck.start(player);
    advance(20);
    player.volume = 0.6;
    advance(80);
    assert.ok(Math.abs(player.volume - 0.15) < 0.02, "the fade uses the new manual baseline");
    duck.restore({ durationMs: 25 });
    advance(40);
    assert.equal(player.volume, 0.6);
  });
});
