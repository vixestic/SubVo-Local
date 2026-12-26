/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export class VoiceResumeGate {
  constructor({ check, ready, failed, timeoutMs = 45000, intervalMs = 500,
    schedule = (fn, ms) => globalThis.setTimeout(fn, ms),
    cancelTimer = id => globalThis.clearTimeout(id) }) {
    Object.assign(this, { check, ready, failed, timeoutMs, intervalMs, schedule, cancelTimer });
    this.generation = 0;
    this.pending = false;
  }
  cancel() {
    this.generation++;
    this.pending = false;
    if (this.deadline != null) this.cancelTimer(this.deadline);
    if (this.retry != null) this.cancelTimer(this.retry);
    this.deadline = this.retry = null;
    this.checking = false;
  }
  start(intent) {
    this.cancel();
    this.intent = intent;
    this.pending = true;
    const generation = this.generation;
    this.deadline = this.schedule(() => {
      if (!this.pending || generation !== this.generation) return;
      this.cancel();
      this.failed(intent, "Не удалось вовремя восстановить озвучку. Включите её вручную.");
    }, this.timeoutMs);
    this.kick();
  }
  kick() {
    if (!this.pending || this.checking) return;
    this.checking = true;
    const generation = this.generation, intent = this.intent;
    Promise.resolve().then(() => this.check(intent)).then(result => {
      if (!this.pending || generation !== this.generation) return;
      this.checking = false;
      if (result === "ready") {
        this.cancel();
        this.ready(intent);
      } else if (result === "failed") {
        this.cancel();
        this.failed(intent, "Не удалось восстановить озвучку. Проверьте субтитры и модель Piper.");
      } else {
        if (this.retry != null) this.cancelTimer(this.retry);
        this.retry = this.schedule(() => { this.retry = null; this.kick(); }, this.intervalMs);
      }
    }).catch(() => {
      if (!this.pending || generation !== this.generation) return;
      this.cancel();
      this.failed(intent, "Не удалось проверить готовность озвучки.");
    });
  }
}
