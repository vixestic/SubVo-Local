/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { message as uiMessage, messageKey } from "../shared/ui-message.js";
export class AudioContextGate {
  constructor(context) {
    this.context = context;
    this.transition = Promise.resolve();
    this.startedSources = new WeakSet();
  }

  setPaused(paused) {
    this.transition = this.transition.catch(() => {}).then(async () => {
      if (this.context.state === "closed") {
        throw new Error(uiMessage("m332"));
      }
      if (paused && this.context.state !== "suspended") {
        await this.context.suspend();
      } else if (!paused && this.context.state !== "running") {
        await this.context.resume();
      }
      return this.context.state;
    });
    return this.transition;
  }

  startSource(source, canStart, offsetSeconds = 0) {
    if (!canStart()) return Promise.resolve(false);
    return this.setPaused(false).then(() => {
      if (this.startedSources.has(source) || !canStart()) return false;
      this.startedSources.add(source);
      try {
        const offset = Math.max(0, Number(offsetSeconds) || 0);
        if (offset > 0) source.start(0, offset);
        else source.start();
      } catch (error) {
        this.startedSources.delete(source);
        throw error;
      }
      return true;
    });
  }

  hasStarted(source) {
    return this.startedSources.has(source);
  }
}
