/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { DEFAULT_MINIMUM_VIDEO_RATE, normalizeMinimumVideoRate } from "../shared/protocol.js";
export const VIDEO_RATE_MINIMUM = DEFAULT_MINIMUM_VIDEO_RATE;
export const VIDEO_RATE_START_HYSTERESIS = 0.035;
export const VIDEO_RATE_RECOVERY_HYSTERESIS = 0.015;
export const VIDEO_RATE_QUEUED_SPEECH_WINDOW_SECONDS = 2;
export const VIDEO_RATE_RAMP_MS = 300;
export const VIDEO_RATE_RECOVERY_HOLD_MS = 200;

const FRAME_MS = 24;
const EPSILON = 0.006;

function clampRate(value) {
  const rate = Number(value);
  return Number.isFinite(rate) ? Math.max(0.0625, Math.min(16, rate)) : 1;
}

export function calculateRequiredVideoRate({
  currentTime,
  nextStart,
  remainingAudioSeconds,
  userRate,
  minimumRate = VIDEO_RATE_MINIMUM
} = {}) {
  const baseline = clampRate(userRate);
  const current = Number(currentTime);
  const next = Number(nextStart);
  const audioRemaining = Number(remainingAudioSeconds);
  if (
    !Number.isFinite(current) || !Number.isFinite(next) ||
    !Number.isFinite(audioRemaining) || audioRemaining <= 0
  ) return baseline;

  const floor = Math.min(baseline, Math.max(0.0625, Number(minimumRate) || VIDEO_RATE_MINIMUM));
  const remainingVideoTime = Math.max(0, next - current);
  const required = remainingVideoTime / audioRemaining;
  return Math.min(baseline, Math.max(floor, required));
}

export class PlaybackRateController {
  constructor({
    minimumRate = VIDEO_RATE_MINIMUM,
    startHysteresis = VIDEO_RATE_START_HYSTERESIS,
    recoveryHysteresis = VIDEO_RATE_RECOVERY_HYSTERESIS,
    rampMs = VIDEO_RATE_RAMP_MS,
    recoveryHoldMs = VIDEO_RATE_RECOVERY_HOLD_MS,
    frameMs = FRAME_MS
  } = {}) {
    this.minimumRate = Math.max(0.0625, Math.min(1, Number(minimumRate) || VIDEO_RATE_MINIMUM));
    this.startHysteresis = Math.max(0, Number(startHysteresis) || 0);
    this.recoveryHysteresis = Math.max(0, Number(recoveryHysteresis) || 0);
    this.rampMs = Math.max(0, rampMs);
    this.recoveryHoldMs = Math.max(0, recoveryHoldMs);
    this.frameMs = Math.max(1, frameMs);
    this.element = null;
    this.baseRate = null;
    this.appliedRate = null;
    this.active = false;
    this.slowing = false;
    this.releasing = false;
    this.lastRequiredRate = null;
    this.timer = null;
    this.holdTimer = null;
    this.animationTargetRate = null;
    this.generation = 0;
  }

  setMinimumRate(value) {
    this.minimumRate = normalizeMinimumVideoRate(value);
    if (this.active && this.element) {
      this.#captureExternalChange();
      this.#cancelAnimation();
      this.#write(this.element.playbackRate);
    }
  }

  start(element) {
    if (this.element && this.element !== element) {
      this.#captureExternalChange();
      if (this.baseRate !== null) this.#write(this.baseRate);
      this.#reset();
    }
    if (!element) return;
    this.element = element;
    if (!this.active) this.baseRate = clampRate(element.playbackRate);
    else {
      this.#captureExternalChange();
      this.#cancelAnimation();
    }
    this.active = true;
    this.releasing = false;
    this.#clearHold();
  }

  update(element, {
    speechActive = false,
    speechQueued = false,
    requiredRate = null
  } = {}) {
    if (!element) return;
    if (!this.active || this.element !== element) this.start(element);
    this.#captureExternalChange();

    const requested = requiredRate === null ? Number.NaN : Number(requiredRate);
    this.lastRequiredRate = Number.isFinite(requested)
      ? Math.min(this.baseRate, Math.max(Math.min(this.baseRate, this.minimumRate), requested))
      : this.baseRate;

    if (speechActive) {
      this.#clearHold();
      this.releasing = false;
      if (!this.slowing) {
        if (this.lastRequiredRate < this.baseRate - this.startHysteresis) {
          this.slowing = true;
          this.#animate(this.lastRequiredRate, this.rampMs);
        }
      } else if (this.lastRequiredRate >= this.baseRate - this.recoveryHysteresis) {
        this.slowing = false;
        this.#animate(this.baseRate, this.rampMs);
      } else {
        this.#animate(this.lastRequiredRate, this.rampMs);
      }
      return;
    }

    if (speechQueued && this.slowing) {
      this.#clearHold();
      return;
    }

    if (this.slowing && this.holdTimer === null) {
      this.holdTimer = setTimeout(() => {
        this.holdTimer = null;
        if (!this.active) return;
        this.slowing = false;
        this.releasing = true;
        this.#animate(this.baseRate, this.rampMs, () => this.#reset());
      }, this.recoveryHoldMs);
    }
  }

  onRateChange(element) {
    if (!this.active || !element || element !== this.element) return;
    if (
      this.appliedRate !== null &&
      Math.abs(element.playbackRate - this.appliedRate) <= EPSILON
    ) return;
    this.baseRate = clampRate(element.playbackRate);
    this.appliedRate = null;
    if (this.releasing) {
      this.#animate(this.baseRate, this.rampMs, () => this.#reset());
    } else if (this.slowing && this.lastRequiredRate !== null) {
      const adjusted = Math.min(this.baseRate, Math.max(Math.min(this.baseRate, this.minimumRate), this.lastRequiredRate));
      if (adjusted >= this.baseRate - this.recoveryHysteresis) {
        this.slowing = false;
        this.#animate(this.baseRate, this.rampMs);
      } else {
        this.#animate(adjusted, this.rampMs);
      }
    }
  }

  restore({ durationMs = this.rampMs } = {}) {
    if (!this.active || !this.element || this.baseRate === null) return;
    this.#captureExternalChange();
    this.#clearHold();
    this.slowing = false;
    this.releasing = true;
    this.#animate(this.baseRate, durationMs, () => this.#reset());
  }

  #captureExternalChange() {
    if (!this.element || this.appliedRate === null) return;
    if (Math.abs(this.element.playbackRate - this.appliedRate) > EPSILON) {
      this.baseRate = clampRate(this.element.playbackRate);
      this.appliedRate = null;
    }
  }

  #animate(target, durationMs, onComplete = null) {
    if (!this.element) return;
    const to = clampRate(target);
    if (
      this.timer !== null && this.animationTargetRate !== null &&
      Math.abs(this.animationTargetRate - to) <= EPSILON
    ) return;
    this.#cancelAnimation();
    const token = this.generation;
    const element = this.element;
    const from = clampRate(element.playbackRate);
    this.animationTargetRate = to;
    const duration = Math.max(0, Number(durationMs) || 0);
    if (!duration || Math.abs(to - from) <= EPSILON) {
      this.#write(to);
      this.animationTargetRate = null;
      onComplete?.();
      return;
    }
    const startedAt = Date.now();
    const step = () => {
      if (token !== this.generation || this.element !== element) return;
      this.timer = null;
      const progress = Math.min(1, (Date.now() - startedAt) / duration);
      const eased = progress * progress * (3 - 2 * progress);
      this.#write(from + (to - from) * eased);
      if (progress >= 1) {
        this.#write(to);
        this.animationTargetRate = null;
        onComplete?.();
        return;
      }
      this.timer = setTimeout(step, this.frameMs);
    };
    this.timer = setTimeout(step, this.frameMs);
  }

  #write(value) {
    if (!this.element) return;
    const rate = Math.max(Math.min(this.baseRate ?? 1, this.minimumRate), clampRate(value));
    this.appliedRate = rate;
    if (Math.abs(this.element.playbackRate - rate) > EPSILON) this.element.playbackRate = rate;
  }

  #clearHold() {
    if (this.holdTimer !== null) clearTimeout(this.holdTimer);
    this.holdTimer = null;
  }

  #cancelAnimation() {
    this.generation += 1;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.animationTargetRate = null;
  }

  #reset() {
    this.#cancelAnimation();
    this.#clearHold();
    this.element = null;
    this.baseRate = null;
    this.appliedRate = null;
    this.active = false;
    this.slowing = false;
    this.releasing = false;
    this.lastRequiredRate = null;
  }
}
