/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export const LAG_WARNING_SHOW_DELAY_MS = 500;
export const LAG_WARNING_HIDE_DELAY_MS = 4_500;
export const LAG_WARNING_RECOVERY_MARGIN_SECONDS = 0.5;

export function predictLagAtMinimumRate({
  currentTime,
  nextStart,
  remainingAudioSeconds,
  minimumPlaybackRate
} = {}) {
  const current = Number(currentTime);
  const next = Number(nextStart);
  const audio = Number(remainingAudioSeconds);
  const rate = Number(minimumPlaybackRate);
  if (
    !Number.isFinite(current) || !Number.isFinite(next) ||
    !Number.isFinite(audio) || audio <= 0 || !Number.isFinite(rate) || rate <= 0
  ) return null;
  const availableVideoSeconds = Math.max(0, next - current) / rate;
  return audio - availableVideoSeconds;
}

export class LagWarningController {
  constructor({
    onChange = () => {},
    schedule = null,
    cancel = null,
    showDelayMs = LAG_WARNING_SHOW_DELAY_MS,
    hideDelayMs = LAG_WARNING_HIDE_DELAY_MS,
    recoveryMarginSeconds = LAG_WARNING_RECOVERY_MARGIN_SECONDS
  } = {}) {
    this.onChange = onChange;
    // Keep the browser globals as methods of their owning global object.
    // Some browsers reject calling Window timers without that receiver.
    this.schedule = schedule ?? ((callback, delay) => globalThis.setTimeout(callback, delay));
    this.cancel = cancel ?? ((timer) => globalThis.clearTimeout(timer));
    this.showDelayMs = Math.max(0, Number(showDelayMs) || 0);
    this.hideDelayMs = Math.max(0, Number(hideDelayMs) || 0);
    this.recoveryMarginSeconds = Math.max(0, Number(recoveryMarginSeconds) || 0);
    this.visible = false;
    this.latest = { eligible: false, lagSeconds: null, thresholdSeconds: 1 };
    this.showTimer = null;
    this.hideTimer = null;
  }

  update({ lagSeconds, thresholdSeconds = 1, eligible = true } = {}) {
    const threshold = [1, 2, 3, 4, 5].includes(Number(thresholdSeconds))
      ? Number(thresholdSeconds) : 1;
    this.latest = {
      eligible: eligible === true,
      lagSeconds: lagSeconds !== null && lagSeconds !== undefined && Number.isFinite(Number(lagSeconds))
        ? Number(lagSeconds) : null,
      thresholdSeconds: threshold
    };

    if (!this.visible) {
      this.#cancelHide();
      if (this.#isAboveThreshold(this.latest)) this.#scheduleShow();
      else this.#cancelShow();
      return;
    }

    if (this.#shouldKeepVisible(this.latest)) {
      this.#cancelHide();
      return;
    }
    this.#cancelShow();
    this.#scheduleHide();
  }

  reset() {
    this.#cancelShow();
    this.#cancelHide();
    this.latest = { eligible: false, lagSeconds: null, thresholdSeconds: 1 };
    this.#setVisible(false);
  }

  dispose() {
    this.reset();
  }

  #isAboveThreshold(state) {
    return state.eligible && state.lagSeconds !== null && state.lagSeconds > state.thresholdSeconds;
  }

  #shouldKeepVisible(state) {
    return state.eligible && state.lagSeconds !== null &&
      state.lagSeconds > state.thresholdSeconds - this.recoveryMarginSeconds;
  }

  #scheduleShow() {
    if (this.visible || this.showTimer !== null) return;
    this.showTimer = this.schedule(() => {
      this.showTimer = null;
      if (this.#isAboveThreshold(this.latest)) this.#setVisible(true);
    }, this.showDelayMs);
  }

  #scheduleHide() {
    if (this.hideTimer !== null) return;
    this.hideTimer = this.schedule(() => {
      this.hideTimer = null;
      if (!this.#shouldKeepVisible(this.latest)) this.#setVisible(false);
    }, this.hideDelayMs);
  }

  #cancelShow() {
    if (this.showTimer === null) return;
    this.cancel(this.showTimer);
    this.showTimer = null;
  }

  #cancelHide() {
    if (this.hideTimer === null) return;
    this.cancel(this.hideTimer);
    this.hideTimer = null;
  }

  #setVisible(value) {
    if (this.visible === value) return;
    this.visible = value;
    this.onChange(value);
  }
}
