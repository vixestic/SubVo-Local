/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { LIMITS, normalizePiperLengthScale, normalizeSettings } from "../shared/protocol.js";

export const PCM_CACHE_MAX_BYTES = 4 * 1024 * 1024;
export const PCM_CACHE_TTL_MS = 120_000;
export const PCM_CACHE_MAX_ENTRIES = 16;

function normalizeCacheText(value) {
  return String(value ?? "").replace(/\s+/gu, " ").trim();
}

function audioBufferByteLength(audioBuffer) {
  if (!audioBuffer || typeof audioBuffer.getChannelData !== "function") return 0;
  let bytes = 0;
  for (let channel = 0; channel < (Number(audioBuffer.numberOfChannels) || 0); channel += 1) {
    try {
      bytes += audioBuffer.getChannelData(channel).byteLength;
    } catch {
      return 0;
    }
  }
  return bytes;
}

export function pcmCacheKey(text, voiceId, lengthScale = 1) {
  return JSON.stringify([
    normalizeCacheText(text),
    String(voiceId ?? ""),
    normalizePiperLengthScale(lengthScale)
  ]);
}

export class PcmQueue {
  constructor({
    limit = LIMITS.defaultBuffer,
    maxBytes = LIMITS.audioBufferBytes,
    cacheMaxBytes = PCM_CACHE_MAX_BYTES,
    cacheTtlMs = PCM_CACHE_TTL_MS,
    cacheMaxEntries = PCM_CACHE_MAX_ENTRIES,
    now = () => Date.now()
  } = {}) {
    this.limit = normalizeSettings({ bufferSize: limit }).bufferSize;
    this.maxBytes = maxBytes;
    this.cacheMaxBytes = Math.min(maxBytes, Math.max(0, cacheMaxBytes));
    this.cacheTtlMs = Math.max(0, cacheTtlMs);
    this.cacheMaxEntries = Math.max(0, cacheMaxEntries);
    this.now = now;
    this.items = [];
    this.active = null;
    this.bytes = 0;
    this.cacheBytes = 0;
    this.cache = new Map();
    this.generation = 0;
    this.sessionId = "";
  }

  begin(sessionId, generation) {
    this.clear();
    this.sessionId = sessionId;
    this.generation = generation;
  }

  enqueue(item, sessionId, generation) {
    const pcm = item?.pcm;
    const basePcm = item?.basePcm;
    if (!(pcm instanceof Float32Array) || pcm.length === 0 ||
      !(basePcm instanceof Float32Array) || basePcm.length === 0) return false;
    if (sessionId !== this.sessionId || generation !== this.generation) {
      pcm.fill(0);
      if (basePcm !== pcm) basePcm.fill(0);
      return false;
    }
    const byteLength = pcm.byteLength + (basePcm === pcm ? 0 : basePcm.byteLength);
    if (this.count >= this.limit || !this.#makeRoom(byteLength)) {
      pcm.fill(0);
      if (basePcm !== pcm) basePcm.fill(0);
      return false;
    }
    this.items.push({ ...item, byteLength });
    this.#sortItems();
    this.bytes += byteLength;
    return true;
  }

  reuseCached(item, {
    voiceId,
    lengthScale
  } = {}, sessionId, generation) {
    if (
      sessionId !== this.sessionId || generation !== this.generation ||
      this.count >= this.limit
    ) return null;
    this.#expireCache();
    const text = normalizeCacheText(item?.text);
    if (!text) return null;
    const requestedLengthScale = normalizePiperLengthScale(lengthScale ?? item.lengthScale);
    const candidates = [...this.cache.values()].filter((record) =>
      record.text === text && record.voiceId === String(voiceId ?? "") &&
      Math.abs(record.lengthScale - requestedLengthScale) < 0.005
    );
    if (!candidates.length) return null;

    const selected = candidates.sort((left, right) => right.createdAt - left.createdAt)[0];
    if (!selected) return null;

    this.cache.delete(selected.key);
    if (selected.expirationTimer !== undefined) clearTimeout(selected.expirationTimer);
    this.cacheBytes = Math.max(0, this.cacheBytes - selected.byteLength);
    const cachedItem = {
      ...item,
      pcm: null,
      basePcm: null,
      audioBuffer: selected.audioBuffer,
      sampleRate: selected.sampleRate,
      lengthScale: selected.lengthScale,
      cacheText: text,
      voiceId: selected.voiceId,
      cacheKey: selected.key,
      byteLength: selected.byteLength,
      seekOffsetSeconds: 0
    };
    this.items.push(cachedItem);
    this.#sortItems();
    this.bytes += cachedItem.byteLength;
    return {
      item: cachedItem,
      scheduleExceeded: false
    };
  }

  takeDue(time) {
    if (this.active || !this.items.length || this.items[0].start > time + 0.08) return null;
    this.active = this.items.shift();
    return this.active;
  }

  requeueActiveBuffer(audioBuffer) {
    if (!this.active || !audioBuffer) return null;
    const item = this.active;
    this.active = null;
    item.audioBuffer = audioBuffer;
    item.seekOffsetSeconds = 0;
    this.items.push(item);
    this.#sortItems();
    return item;
  }

  cacheActive(id, audioBuffer) {
    const item = this.active;
    const readyBuffer = item?.audioBuffer ?? audioBuffer;
    const bufferBytes = audioBufferByteLength(readyBuffer);
    if (
      !item || item.id !== id || !item.cacheKey ||
      this.cacheMaxBytes === 0 || !bufferBytes || bufferBytes > this.cacheMaxBytes
    ) return false;
    const old = this.cache.get(item.cacheKey);
    if (old) this.#deleteCache(old.key);

    while (
      this.cache.size >= this.cacheMaxEntries ||
      this.cacheBytes + bufferBytes > this.cacheMaxBytes ||
      this.bytes - item.byteLength + this.cacheBytes + bufferBytes > this.maxBytes
    ) {
      const oldest = this.cache.values().next().value;
      if (!oldest) break;
      this.#deleteCache(oldest.key);
    }
    if (
      this.cacheMaxEntries === 0 ||
      this.cacheBytes + bufferBytes > this.cacheMaxBytes ||
      this.bytes - item.byteLength + this.cacheBytes + bufferBytes > this.maxBytes
    ) {
      return false;
    }

    const sampleRate = readyBuffer.sampleRate ?? item.sampleRate;
    if (item.pcm instanceof Float32Array) item.pcm.fill(0);
    if (item.basePcm instanceof Float32Array && item.basePcm !== item.pcm) item.basePcm.fill(0);
    item.pcm = null;
    item.basePcm = null;
    item.audioBuffer = null;
    this.active = null;
    this.bytes = Math.max(0, this.bytes - item.byteLength);
    this.cache.set(item.cacheKey, {
      key: item.cacheKey,
      text: item.cacheText,
      voiceId: item.voiceId,
      lengthScale: normalizePiperLengthScale(item.lengthScale),
      audioBuffer: readyBuffer,
      sampleRate,
      byteLength: bufferBytes,
      createdAt: this.now()
    });
    const record = this.cache.get(item.cacheKey);
    record.expirationTimer = setTimeout(() => this.#deleteCache(record.key), this.cacheTtlMs);
    record.expirationTimer?.unref?.();
    this.cacheBytes += bufferBytes;
    return true;
  }

  attachActiveAudioBuffer(audioBuffer) {
    const item = this.active;
    const bytes = audioBufferByteLength(audioBuffer);
    if (!item || !bytes) return false;
    if (!this.#makeRoom(Math.max(0, bytes - item.byteLength))) return false;
    if (this.bytes - item.byteLength + bytes + this.cacheBytes > this.maxBytes) return false;
    if (item.pcm instanceof Float32Array) item.pcm.fill(0);
    if (item.basePcm instanceof Float32Array && item.basePcm !== item.pcm) item.basePcm.fill(0);
    item.pcm = null;
    item.basePcm = null;
    item.audioBuffer = audioBuffer;
    this.bytes += bytes - item.byteLength;
    item.byteLength = bytes;
    return true;
  }

  discardQueued(id) {
    const index = this.items.findIndex((entry) => entry.id === id);
    if (index < 0) return false;
    const item = this.items.splice(index, 1)[0];
    this.#release(item);
    return true;
  }

  rebase(sessionId, generation, keep = () => true) {
    const removedIds = [];
    this.items = this.items.filter((item) => {
      if (keep(item)) return true;
      removedIds.push(item.id);
      this.#release(item);
      return false;
    });
    if (this.active && !keep(this.active)) {
      removedIds.push(this.active.id);
      this.#release(this.active);
      this.active = null;
    }
    this.#sortItems();
    this.sessionId = sessionId;
    this.generation = generation;
    return removedIds;
  }

  finish(id) {
    if (!this.active || this.active.id !== id) return false;
    this.#release(this.active);
    this.active = null;
    return true;
  }

  setLimit(limit) {
    this.limit = normalizeSettings({ bufferSize: limit }).bufferSize;
    while (this.count > this.limit) {
      const removed = this.items.pop();
      if (!removed) break;
      this.#release(removed);
    }
  }

  get count() {
    return this.items.length + (this.active ? 1 : 0);
  }

  get readyCount() {
    return this.items.length;
  }

  get totalBytes() {
    return this.bytes + this.cacheBytes;
  }

  hasDue(time) {
    return Boolean(this.items[0] && this.items[0].start <= time + 0.08);
  }

  clear() {
    for (const item of this.items) this.#release(item);
    if (this.active) this.#release(this.active);
    for (const record of this.cache.values()) this.#releaseCacheRecord(record);
    this.items = [];
    this.active = null;
    this.bytes = 0;
    this.cacheBytes = 0;
    this.cache.clear();
  }

  #makeRoom(byteLength) {
    this.#expireCache();
    while (this.bytes + this.cacheBytes + byteLength > this.maxBytes && this.cache.size) {
      const oldest = this.cache.values().next().value;
      this.#deleteCache(oldest.key);
    }
    return this.bytes + this.cacheBytes + byteLength <= this.maxBytes;
  }

  #expireCache() {
    const now = this.now();
    for (const record of this.cache.values()) {
      if (now - record.createdAt >= this.cacheTtlMs) this.#deleteCache(record.key);
    }
  }

  #deleteCache(key) {
    const record = this.cache.get(key);
    if (!record) return false;
    this.cache.delete(key);
    if (record.expirationTimer !== undefined) clearTimeout(record.expirationTimer);
    this.cacheBytes = Math.max(0, this.cacheBytes - record.byteLength);
    this.#releaseCacheRecord(record);
    return true;
  }

  #release(item) {
    if (item.pcm instanceof Float32Array) item.pcm.fill(0);
    if (item.basePcm instanceof Float32Array && item.basePcm !== item.pcm) item.basePcm.fill(0);
    this.#zeroAudioBuffer(item.audioBuffer);
    this.bytes = Math.max(0, this.bytes - (item.byteLength ?? item.pcm?.byteLength ?? 0));
    item.pcm = null;
    item.audioBuffer = null;
  }

  #releaseCacheRecord(record) {
    if (record.expirationTimer !== undefined) clearTimeout(record.expirationTimer);
    this.#zeroAudioBuffer(record.audioBuffer);
    if (record.basePcm instanceof Float32Array) record.basePcm.fill(0);
    record.audioBuffer = null;
    record.basePcm = null;
  }

  #zeroAudioBuffer(audioBuffer) {
    if (!audioBuffer || typeof audioBuffer.getChannelData !== "function") return;
    try {
      for (let channel = 0; channel < audioBuffer.numberOfChannels; channel += 1) {
        audioBuffer.getChannelData(channel).fill(0);
      }
    } catch {
      // The AudioBuffer may already be released by the browser.
    }
  }

  #sortItems() {
    this.items.sort((left, right) => left.start - right.start || left.end - right.end);
  }
}
