/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { SubtitleSessionStore } from "../src/background/subtitle-session-store.js";
import { normalizeSettings } from "../src/shared/protocol.js";
import { youtubeVideoId } from "../src/shared/youtube-target.js";
import { SUBTITLE_DATA_CONSENT_KEY } from "../src/shared/data-consent.js";

function memoryStorage() {
  const data = {};
  return {
    data,
    async get(key) { return key === null ? { ...data } : { [key]: data[key] }; },
    async set(values) { Object.assign(data, structuredClone(values)); },
    async remove(keys) { for (const key of [].concat(keys)) delete data[key]; },
    async clear() { for (const key of Object.keys(data)) delete data[key]; }
  };
}
const file = { filename: "sub.srt", text: "1\n00:00:01,000 --> 00:00:02,000\nHello." };

test("session records survive worker recreation, retain source and stay isolated by tab", async () => {
  const storage = memoryStorage();
  const store = new SubtitleSessionStore(storage);
  assert.equal(await store.probe(), true);
  await store.save(1, "A", file, "file", true);
  await store.save(2, "B", { ...file, filename: "other.srt" }, "youtube", true);
  const restarted = new SubtitleSessionStore(storage);
  assert.equal((await restarted.restore(1, "A", true)).record.source, "file");
  assert.equal((await restarted.restore(2, "B", true)).record.source, "youtube");
  assert.equal((await restarted.restore(2, "B", true)).record.file.filename, "other.srt");
  assert.deepEqual(await restarted.restore(1, "", true), {});
  assert.ok(storage.data["subtitleSession-1"]);
  assert.deepEqual(await restarted.restore(1, "C", true), {});
  assert.equal(storage.data["subtitleSession-1"], undefined);
  await restarted.cleanup(new Set([3]));
  assert.equal(storage.data["subtitleSession-2"], undefined);
});

test("unsupported API, quota and failed writes never use permanent storage", async () => {
  assert.equal(await new SubtitleSessionStore(undefined).probe(), false);
  assert.equal(await new SubtitleSessionStore({ get() {} }).probe(), false);
  const storage = memoryStorage();
  const store = new SubtitleSessionStore(storage);
  await store.save(1, "A", file, "file", true);
  storage.set = async () => { throw Error("QUOTA_BYTES quota exceeded"); };
  assert.equal((await store.save(1, "A", { ...file, filename: "new.srt" }, "file", true)).saved, false);
  assert.equal(storage.data["subtitleSession-1"], undefined);
  assert.equal(await store.probe(), true);
});

test("disable, corruption and tab removal clean records without saving new ones", async () => {
  const storage = memoryStorage();
  const store = new SubtitleSessionStore(storage);
  await store.save(1, "A", file, "file", true);
  assert.equal((await store.save(2, "B", file, "file", false)).saved, false);
  storage.data["subtitleSession-3"] = { version: 1, videoId: "A", file: {}, source: "file" };
  assert.deepEqual(await store.restore(3, "A", true), { invalid: true });
  await store.remove(1);
  assert.equal(storage.data["subtitleSession-1"], undefined);
  await store.save(2, "B", file, "youtube", true);
  await store.cleanup(new Set());
  assert.equal(storage.data["subtitleSession-2"], undefined);
});

test("settings default on and video identity ignores URL parameters", () => {
  assert.equal(normalizeSettings().rememberSubtitles, true);
  assert.equal(normalizeSettings({ rememberSubtitles: false }).rememberSubtitles, false);
  assert.equal(youtubeVideoId("https://www.youtube.com/watch?v=A&t=123&list=xyz"), "A");
});

test("worker routes session records by sender tab and clears them when disabled", async () => {
  const session = memoryStorage();
  let listener, changed, removed;
  const runtimeMessages = [];
  let settings = {};
  let consent = { version: 1, acceptedAt: 1 };
  const urls = new Map([[1, "https://www.youtube.com/watch?v=A"], [2, "https://www.youtube.com/watch?v=B"]]);
  const previous = globalThis.chrome;
  globalThis.chrome = {
    runtime: { getURL: p => "chrome-extension://test/" + p,
      async getContexts() { return [{}]; },
      async sendMessage(message) { runtimeMessages.push(message); return { ok: true }; },
      onMessage: { addListener(fn) { listener = fn; } } },
    storage: { session, local: { async get(key) {
      if (key === SUBTITLE_DATA_CONSENT_KEY) return { [SUBTITLE_DATA_CONSENT_KEY]: consent };
      return { settings, [SUBTITLE_DATA_CONSENT_KEY]: consent };
    } },
      onChanged: { addListener(fn) { changed = fn; } } },
    tabs: { async get(id) { return { id, url: urls.get(id) }; },
      async query() { return [...urls].map(([id, url]) => ({ id, url })); },
      onRemoved: { addListener(fn) { removed = fn; } } }
  };
  try {
    await import("../src/background/service-worker.js");
    const send = (tabId, type, payload) => new Promise(resolve => {
      listener({ scope: "SubVoLocal", target: "background", type, payload },
        { tab: { id: tabId, url: urls.get(tabId) } }, resolve);
    });
    const sendPopup = (type, payload) => new Promise(resolve => {
      listener({ scope: "SubVoLocal", type, payload },
        { url: "chrome-extension://test/popup/popup.html" }, resolve);
    });
    assert.equal((await send(1, "VOICE_INTENT_SET", { videoId: "A", source: "file" })).saved, true);
    assert.equal((await send(2, "VOICE_INTENT_SET", { videoId: "B", source: "youtube" })).saved, true);
    assert.equal((await send(1, "VOICE_INTENT_GET", { videoId: "A" })).intent.source, "file");
    assert.equal((await send(2, "VOICE_INTENT_GET", { videoId: "A" })).stale, true);
    await send(1, "VOICE_INTENT_CLEAR", { videoId: "A" });
    assert.equal((await send(1, "VOICE_INTENT_GET", { videoId: "A" })).intent, null);
    assert.equal((await send(1, "SUBTITLE_SESSION_SAVE", { videoId: "A", file, source: "file" })).saved, true);
    assert.equal((await send(2, "SUBTITLE_SESSION_SAVE", { videoId: "B", file, source: "youtube" })).saved, true);
    assert.equal((await send(2, "SUBTITLE_SESSION_RESTORE", { videoId: "A" })).stale, true);
    assert.equal((await send(2, "SUBTITLE_SESSION_RESTORE", { videoId: "B" })).record.source, "youtube");
    consent = null;
    assert.equal((await send(1, "SUBTITLE_SESSION_RESTORE", { videoId: "A" })).consentRequired, true);
    assert.equal((await send(1, "VOICE_INTENT_SET", { videoId: "A", source: "file" })).consentRequired, true);
    assert.equal((await send(1, "MODEL_DOWNLOAD", { voiceId: "en_US-joe-medium" })).consentRequired, true);
    assert.equal((await sendPopup("MODEL_DOWNLOAD", { voiceId: "en_US-joe-medium" })).consentRequired, true);
    consent = { version: 1, acceptedAt: 1 };
    urls.set(1, "https://www.youtube.com/watch?v=C&t=2");
    assert.equal((await send(1, "SUBTITLE_SESSION_CHECK_VIDEO", { videoId: "C" })).ok, true);
    assert.equal(session.data["subtitleSession-1"], undefined);
    settings = { rememberSubtitles: false };
    changed({ settings: { newValue: settings } }, "local");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(session.data["subtitleSession-2"], undefined);
    assert.equal((await send(2, "SUBTITLE_SESSION_SAVE", { videoId: "B", file, source: "file" })).saved, false);
    await removed(2);
    assert.equal(session.data["voiceIntent-2"], undefined);
    session.data["subtitleSession-1"] = { file: { text: "private subtitle" } };
    session.data["voiceIntent-1"] = { enabled: true };
    consent = null;
    changed({ [SUBTITLE_DATA_CONSENT_KEY]: { oldValue: { version: 1, acceptedAt: 1 }, newValue: undefined } }, "local");
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(session.data, {});
    assert.ok(runtimeMessages.some(message => message.type === "MODEL_DOWNLOADS_CANCEL"));
  } finally { globalThis.chrome = previous; }
});

test("worker supplies the current consent token to the offscreen runtime, including its fallback tab", async () => {
  const previous = globalThis.chrome;
  let listener;
  let consent = { version: 1, acceptedAt: 101, unrelated: "not part of the token" };
  let storageFailed = false;
  globalThis.chrome = {
    runtime: {
      getURL: path => "chrome-extension://test/" + path,
      onMessage: { addListener(fn) { listener = fn; } }
    },
    storage: {
      session: memoryStorage(),
      local: { async get(key) {
        if (storageFailed) throw new Error("storage read failed");
        return key === SUBTITLE_DATA_CONSENT_KEY ? { [key]: consent } : {};
      } },
      onChanged: { addListener() {} }
    },
    tabs: { query: async () => [], onRemoved: { addListener() {} } }
  };
  try {
    await import("../src/background/service-worker.js?offscreen-consent");
    const send = sender => new Promise(resolve => {
      assert.equal(listener({ scope: "SubVoLocal", target: "background", type: "DATA_CONSENT_CHECK" }, sender, resolve), true);
    });
    const offscreen = { url: "chrome-extension://test/offscreen.html" };
    const fallback = { url: "chrome-extension://test/offscreen.html?fallback", tab: { id: 17 } };
    assert.deepEqual(await send(offscreen), { ok: true, consentToken: { version: 1, acceptedAt: 101 } });
    assert.deepEqual(await send(fallback), { ok: true, consentToken: { version: 1, acceptedAt: 101 } });
    consent = null;
    assert.deepEqual(await send(offscreen), { ok: true, consentToken: null });
    consent = { version: 0, acceptedAt: 102 };
    assert.deepEqual(await send(offscreen), { ok: true, consentToken: null });
    consent = { version: 1, acceptedAt: 103 };
    assert.deepEqual(await send(offscreen), { ok: true, consentToken: consent });
    assert.equal((await send({ url: "https://www.youtube.com/watch?v=A", tab: { id: 1 } })).ok, false);
    storageFailed = true;
    assert.equal((await send(offscreen)).ok, false);
  } finally { globalThis.chrome = previous; }
});
