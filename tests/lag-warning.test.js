/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  LAG_WARNING_HIDE_DELAY_MS,
  LAG_WARNING_SHOW_DELAY_MS,
  LagWarningController,
  predictLagAtMinimumRate
} from "../src/sync/lag-warning.js";

function fakeClock() {
  let now = 0;
  let sequence = 0;
  const timers = new Map();
  return {
    schedule(callback, delay) {
      const id = ++sequence;
      timers.set(id, { at: now + delay, callback });
      return id;
    },
    cancel(id) { timers.delete(id); },
    advance(milliseconds) {
      const target = now + milliseconds;
      while (true) {
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > target) break;
        now = next[1].at;
        timers.delete(next[0]);
        next[1].callback();
      }
      now = target;
    }
  };
}

function createWarning(clock, onChange = () => {}) {
  return new LagWarningController({
    onChange,
    schedule: clock.schedule,
    cancel: clock.cancel
  });
}

test("predicted delay uses remaining speech and the slowest allowed video rate", () => {
  assert.equal(predictLagAtMinimumRate({ currentTime: 8, nextStart: 10, remainingAudioSeconds: 5, minimumPlaybackRate: 0.6 }), 5 - 2 / 0.6);
  assert.equal(predictLagAtMinimumRate({ currentTime: 8, nextStart: 10, remainingAudioSeconds: 3, minimumPlaybackRate: 0.6 }), 3 - 2 / 0.6);
  assert.equal(predictLagAtMinimumRate({ currentTime: 10, nextStart: 8, remainingAudioSeconds: 2, minimumPlaybackRate: 0.5 }), 2);
  assert.equal(predictLagAtMinimumRate({ currentTime: 1, nextStart: 2, remainingAudioSeconds: 3, minimumPlaybackRate: 0 }), null);
});

test("default browser timer callbacks can be scheduled and cancelled safely", () => {
  const warning = new LagWarningController();
  assert.doesNotThrow(() => {
    warning.update({ lagSeconds: 2, thresholdSeconds: 1 });
    warning.reset();
  });
  assert.equal(warning.visible, false);
});

test("warning appears only after the selected 1–5 second threshold is exceeded", () => {
  assert.equal(LAG_WARNING_SHOW_DELAY_MS, 500);
  for (const thresholdSeconds of [1, 2, 3, 4, 5]) {
    const clock = fakeClock();
    const warning = createWarning(clock);
    warning.update({ lagSeconds: thresholdSeconds, thresholdSeconds });
    clock.advance(LAG_WARNING_SHOW_DELAY_MS + 1);
    assert.equal(warning.visible, false, `exactly ${thresholdSeconds} seconds does not warn`);
    warning.update({ lagSeconds: thresholdSeconds + 0.01, thresholdSeconds });
    clock.advance(LAG_WARNING_SHOW_DELAY_MS - 1);
    assert.equal(warning.visible, false, "brief crossing waits for confirmation");
    clock.advance(1);
    assert.equal(warning.visible, true, `${thresholdSeconds} second threshold activates`);
  }
});

test("short threshold excursions are discarded without showing a warning", () => {
  const clock = fakeClock();
  const warning = createWarning(clock);
  warning.update({ lagSeconds: 1.4, thresholdSeconds: 1 });
  clock.advance(200);
  warning.update({ lagSeconds: 0.2, thresholdSeconds: 1 });
  clock.advance(LAG_WARNING_SHOW_DELAY_MS);
  assert.equal(warning.visible, false);
});

test("hysteresis and a 4.5 second hold prevent flicker and duplicate notifications", () => {
  const clock = fakeClock();
  const changes = [];
  const warning = createWarning(clock, (value) => changes.push(value));
  warning.update({ lagSeconds: 1.2, thresholdSeconds: 1 });
  clock.advance(LAG_WARNING_SHOW_DELAY_MS);
  assert.equal(warning.visible, true);

  warning.update({ lagSeconds: 0.8, thresholdSeconds: 1 });
  clock.advance(LAG_WARNING_HIDE_DELAY_MS + 1000);
  assert.equal(warning.visible, true, "remaining close to the threshold keeps the warning steady");

  warning.update({ lagSeconds: 0.4, thresholdSeconds: 1 });
  clock.advance(2000);
  warning.update({ lagSeconds: 0.7, thresholdSeconds: 1 });
  clock.advance(LAG_WARNING_HIDE_DELAY_MS + 1);
  assert.equal(warning.visible, true, "a rebound cancels the hide timer");

  warning.update({ lagSeconds: 0.4, thresholdSeconds: 1 });
  clock.advance(LAG_WARNING_HIDE_DELAY_MS - 1);
  assert.equal(warning.visible, true, "recovery is held for 4.5 seconds");
  clock.advance(1);
  assert.equal(warning.visible, false);
  assert.deepEqual(changes, [true, false], "only state changes produce notifications");
});

test("missing lag data starts the recovery hold, and reset clears it for a new session", () => {
  const clock = fakeClock();
  const warning = createWarning(clock);
  warning.update({ lagSeconds: 2, thresholdSeconds: 1 });
  clock.advance(LAG_WARNING_SHOW_DELAY_MS);
  warning.update({ eligible: false, thresholdSeconds: 1 });
  clock.advance(LAG_WARNING_HIDE_DELAY_MS - 1);
  assert.equal(warning.visible, true);
  warning.reset();
  assert.equal(warning.visible, false);
  clock.advance(LAG_WARNING_HIDE_DELAY_MS);
  assert.equal(warning.visible, false);
});
