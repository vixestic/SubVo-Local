/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
const PREFIX = "voiceIntent-";
const key = id => PREFIX + id;
const validTab = id => Number.isInteger(id) && id >= 0;
const valid = record => record?.version === 1 && record.enabled === true &&
  typeof record.videoId === "string" && record.videoId.length > 0 && record.videoId.length <= 128 &&
  ["youtube", "file"].includes(record.source);

// Playback intent is deliberately never written to persistent storage.
export class VoiceIntentStore {
  constructor(storage) {
    this.storage = storage;
    this.tail = Promise.resolve();
  }
  run(fn) {
    const work = this.tail.then(fn).catch(() => null);
    this.tail = work.then(() => {});
    return work;
  }
  get(tabId, videoId) {
    return this.run(async () => {
      if (!this.storage || !validTab(tabId) || !videoId) return null;
      const k = key(tabId), record = (await this.storage.get(k))[k];
      if (!record) return null;
      if (!valid(record) || record.videoId !== videoId) {
        await this.storage.remove(k);
        return null;
      }
      return record;
    });
  }
  set(tabId, videoId, source) {
    return this.run(async () => {
      const record = { version: 1, enabled: true, videoId, source };
      if (!this.storage || !validTab(tabId) || !valid(record)) return false;
      await this.storage.set({ [key(tabId)]: record });
      return true;
    });
  }
  remove(tabId, videoId = null) {
    return this.run(async () => {
      if (!this.storage || !validTab(tabId)) return;
      const k = key(tabId);
      if (videoId) {
        const record = (await this.storage.get(k))[k];
        if (record?.videoId !== videoId) return;
      }
      await this.storage.remove(k);
    });
  }
  cleanup(openTabs) {
    return this.run(async () => {
      if (!this.storage) return;
      const values = await this.storage.get(null);
      const keys = Object.keys(values).filter(k => k.startsWith(PREFIX) &&
        (!openTabs.has(Number(k.slice(PREFIX.length))) || !valid(values[k])));
      if (keys.length) await this.storage.remove(keys);
    });
  }
}
