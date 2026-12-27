/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { message as uiMessage } from "../shared/ui-message.js";
export class SubtitleSources {
  constructor() {
    this.active = "youtube";
    this.file = null;
  }

  select(source, videoId) {
    const validation = this.validate(source, videoId);
    if (!validation.ok) return validation;
    this.active = source;
    return { ok: true };
  }

  validate(source, videoId) {
    if (source !== "youtube" && source !== "file") return { ok: false, error: uiMessage("source.unknown") };
    if (source === "file" && (!this.file || this.file.videoId !== videoId)) {
      return { ok: false, error: uiMessage("source.fileRequired") };
    }
    return { ok: true };
  }

  replaceFile(track) {
    if (!track || typeof track.videoId !== "string" || !track.videoId ||
      typeof track.filename !== "string" || !track.filename ||
      !Array.isArray(track.phrases) || !track.phrases.length) {
      throw new Error(uiMessage("source.invalidFile"));
    }
    this.file = track;
  }

  resetForVideo() {
    this.active = "youtube";
    this.file = null;
  }
}
