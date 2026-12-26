/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export class SpokenPhraseCounter {
  constructor() {
    this.identity = "";
    this.ids = new Set();
  }

  select(identity) {
    const key = String(identity ?? "");
    if (key === this.identity) return;
    this.identity = key;
    this.ids.clear();
  }

  complete(cueId) {
    if (typeof cueId === "string" && cueId) this.ids.add(cueId);
  }

  get count() { return this.ids.size; }
}
