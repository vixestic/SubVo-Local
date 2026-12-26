/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
const EPSILON = 0.001;
const FRAME_MS = 16;

export class DuckingController {
  constructor({ transitionMs = 150, frameMs = FRAME_MS } = {}) {
    this.active = false;
    this.releasing = false;
    this.baseVolume = null;
    this.appliedVolume = null;
    this.enabled = false;
    this.level = 0.25;
    this.element = null;
    this.timer = null;
    this.generation = 0;
    this.releaseDelayPending = false;
    this.transitionMs = Math.max(0, transitionMs);
    this.frameMs = Math.max(1, frameMs);
  }

  configure({ enabled, level }) {
    this.enabled = enabled === true;
    this.level = Math.max(0, Math.min(1, Number(level) || 0));
    if (!this.active) return;
    this.#captureExternalChange();
    if (!this.enabled) {
      this.restore();
    } else {
      this.releasing = false;
      this.#animate(this.#duckTarget(), this.transitionMs);
    }
  }

  start(element) {
    if (this.element && this.element !== element) {
      this.#captureExternalChange();
      if (this.baseVolume !== null) this.#write(this.baseVolume);
      this.#reset();
    }
    this.element = element ?? null;
    if (!this.element) return;
    if (!this.active) this.baseVolume = this.#clamp(this.element.volume);
    else this.#captureExternalChange();
    this.active = true;
    this.releasing = false;
    this.releaseDelayPending = false;
    if (this.enabled) this.#animate(this.#duckTarget(), this.transitionMs);
  }

  onVolumeChange(element) {
    if (!this.active || !element || element !== this.element) return;
    if (
      this.appliedVolume !== null &&
      Math.abs(element.volume - this.appliedVolume) <= EPSILON
    ) return;
    this.baseVolume = this.#clamp(element.volume);
    this.appliedVolume = null;
    if (this.releasing || !this.enabled) {
      this.#animate(this.baseVolume, this.transitionMs, 0, () => this.#reset());
    } else {
      this.#animate(this.#duckTarget(), this.transitionMs);
    }
  }

  restore({ delayMs = 0, durationMs = this.transitionMs } = {}) {
    if (!this.active || !this.element || this.baseVolume === null) return;
    this.#captureExternalChange();
    const requestedDelay = Math.max(0, Number(delayMs) || 0);
    if (
      this.releasing && this.timer !== null &&
      this.releaseDelayPending === (requestedDelay > 0) &&
      this.appliedVolume !== null &&
      Math.abs(this.element.volume - this.appliedVolume) <= EPSILON
    ) return;
    this.releasing = true;
    this.releaseDelayPending = requestedDelay > 0;
    this.#animate(this.baseVolume, durationMs, requestedDelay, () => this.#reset());
  }

  #duckTarget() {
    return this.#clamp(this.baseVolume * this.level);
  }

  #captureExternalChange() {
    if (!this.element || this.appliedVolume === null) return false;
    if (Math.abs(this.element.volume - this.appliedVolume) > EPSILON) {
      this.baseVolume = this.#clamp(this.element.volume);
      this.appliedVolume = null;
      return true;
    }
    return false;
  }

  #animate(target, durationMs, delayMs = 0, onComplete = null) {
    this.#cancelAnimation();
    if (!this.element) return;
    const token = this.generation;
    const delay = Math.max(0, Number(delayMs) || 0);
    const duration = Math.max(0, Number(durationMs) || 0);
    const begin = () => {
      if (token !== this.generation || !this.element) return;
      if (this.#captureExternalChange()) {
        const nextTarget = this.releasing || !this.enabled
          ? this.baseVolume
          : this.#duckTarget();
        this.#animate(nextTarget, duration, 0, onComplete);
        return;
      }
      const element = this.element;
      const from = this.#clamp(element.volume);
      const to = this.#clamp(target);
      if (!duration || Math.abs(to - from) <= EPSILON) {
        this.#write(to);
        onComplete?.();
        return;
      }
      const start = Date.now();
      const step = () => {
        if (token !== this.generation || this.element !== element) return;
        if (this.#captureExternalChange()) {
          const nextTarget = this.releasing || !this.enabled
            ? this.baseVolume
            : this.#duckTarget();
          this.#animate(nextTarget, this.transitionMs, 0, onComplete);
          return;
        }
        const progress = Math.min(1, (Date.now() - start) / duration);
        const eased = progress * progress * (3 - 2 * progress);
        this.#write(from + (to - from) * eased);
        if (progress >= 1) {
          this.#write(to);
          onComplete?.();
          return;
        }
        this.timer = setTimeout(step, this.frameMs);
      };
      this.timer = setTimeout(step, this.frameMs);
    };
    if (delay) this.timer = setTimeout(begin, delay);
    else begin();
  }

  #write(value) {
    if (!this.element) return;
    const target = this.#clamp(value);
    this.appliedVolume = target;
    if (Math.abs(this.element.volume - target) > EPSILON) this.element.volume = target;
  }

  #cancelAnimation() {
    this.generation += 1;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  #reset() {
    this.#cancelAnimation();
    this.active = false;
    this.releasing = false;
    this.releaseDelayPending = false;
    this.appliedVolume = null;
    this.baseVolume = null;
    this.element = null;
  }

  #clamp(value) {
    return Math.max(0, Math.min(1, Number(value) || 0));
  }
}
