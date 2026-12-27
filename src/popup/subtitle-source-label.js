/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { countLabel } from "../shared/i18n.js";

export function formatSourceCueCount(page) {
  const count = page?.sourceCueCount;
  if (!page?.trackFound || page.trackPending || !["youtube", "file"].includes(page.source) ||
    !Number.isSafeInteger(count) || count <= 0) return "";
  return countLabel("cue", count);
}

export function splitSubtitleFilename(filename) {
  const name = String(filename ?? "");
  const extension = name.match(/\.(srt|vtt)$/i)?.[0] ?? "";
  return { name: extension ? name.slice(0, -extension.length) : name, extension };
}
