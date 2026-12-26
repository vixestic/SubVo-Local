/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { MAX_SUBTITLE_FILE_BYTES } from "../parser/subtitle-file.js";

const PREFIX = "subtitleSession-";
const PROBE = "subtitleSessionCapabilityProbe";
const keyFor = tabId => PREFIX + tabId;
const validTab = id => Number.isInteger(id) && id >= 0;
const validId = id => typeof id === "string" && id.length > 0 && id.length <= 128;

function validFile(file) {
  return file && typeof file.filename === "string" && /\.(srt|vtt)$/i.test(file.filename) &&
    file.filename.length <= 255 && typeof file.text === "string" && file.text.length > 0 &&
    new TextEncoder().encode(file.text).byteLength <= MAX_SUBTITLE_FILE_BYTES;
}

function validRecord(record) {
  return record?.version === 1 && validId(record.videoId) && validFile(record.file) &&
    (record.source === "youtube" || record.source === "file");
}

export class SubtitleSessionStore {
  constructor(storage) {
    this.storage = storage;
    this.supported = undefined;
    this.tail = Promise.resolve();
  }

  // Serialize reads and writes, including cleanup, across tabs.
  run(action) {
    const work = this.tail.then(action);
    this.tail = work.catch(() => {});
    return work;
  }

  async probe() {
    if (this.supported !== undefined) return this.supported;
    if (this.probePending) return this.probePending;
    this.probePending = this.checkSupport().finally(() => { this.probePending = null; });
    return this.probePending;
  }

  async checkSupport() {
    const s = this.storage;
    if (!s || !["get", "set", "remove"].every(name => typeof s[name] === "function")) {
      return this.supported = false;
    }
    try {
      await s.set({ [PROBE]: true });
      const result = await s.get(PROBE);
      await s.remove(PROBE);
      return this.supported = result?.[PROBE] === true;
    } catch (error) {
      // A full store still supports the API.
      if (/quota|QUOTA_BYTES|exceed/i.test(String(error?.message ?? error))) return true;
      return this.supported = false;
    }
  }

  restore(tabId, videoId, enabled) {
    return this.run(async () => {
      if (!validTab(tabId) || !validId(videoId) || !enabled || !await this.probe()) return {};
      const key = keyFor(tabId);
      const record = (await this.storage.get(key))[key];
      if (!record) return {};
      if (!validRecord(record)) {
        await this.storage.remove(key);
        return { invalid: true };
      }
      if (record.videoId !== videoId) {
        await this.storage.remove(key);
        return {};
      }
      return { record };
    });
  }

  save(tabId, videoId, file, source, enabled) {
    return this.run(async () => {
      if (!validTab(tabId) || !validId(videoId) || !await this.probe() ||
        !(typeof enabled === "function" ? enabled() : enabled)) return { saved: false };
      const record = { version: 1, videoId, file, source };
      if (!validRecord(record)) return { saved: false };
      const key = keyFor(tabId);
      try {
        await this.storage.set({ [key]: record });
        return { saved: true };
      } catch (error) {
        // Do not restore an older file after a newer one was accepted.
        try { await this.storage.remove(key); } catch {}
        return { saved: false, error: String(error?.message ?? error) };
      }
    });
  }

  remove(tabId) {
    return this.run(async () => {
      if (validTab(tabId) && await this.probe()) await this.storage.remove(keyFor(tabId));
    });
  }

  cleanup(openTabIds = null) {
    return this.run(async () => {
      if (!await this.probe()) return;
      const values = await this.storage.get(null);
      const keys = Object.keys(values).filter(key => {
        if (!key.startsWith(PREFIX)) return false;
        const id = Number(key.slice(PREFIX.length));
        return !validTab(id) || !validRecord(values[key]) || (openTabIds && !openTabIds.has(id));
      });
      if (keys.length) await this.storage.remove(keys);
    });
  }
}
