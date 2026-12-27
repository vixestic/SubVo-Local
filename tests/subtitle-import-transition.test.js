import { displayMessage } from "../src/shared/i18n.js";
/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "esbuild";
import { SubtitleSources } from "../src/content/subtitle-sources.js";
import { normalizeSettings } from "../src/shared/protocol.js";
import { VoiceResumeGate } from "../src/content/voice-resume-gate.js";
import { ACCENT_THEMES } from "../src/popup/themes.js";
import { SUBTITLE_DATA_CONSENT_VERSION } from "../src/shared/data-consent.js";

const source = (await readFile("src/content/youtube-content.js", "utf8"))
  .replace("const controller = new YouTubeController();", "export { YouTubeController };");
const bundle = await build({ stdin: { contents: source, resolveDir: resolve("src/content") },
  bundle: true, write: false, format: "esm", platform: "node" });
const { YouTubeController } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const srt = "1\n00:00:01,000 --> 00:00:02,000\nHello.\n\n2\n00:00:03,000 --> 00:00:04,000\nWorld.";

test("the existing video wait indicator follows every accent immediately", () => {
  const { controller: c } = fixture();
  const host = { isConnected: true };
  const colors = {};
  c.bufferWaitElement = { isConnected: true, parentElement: host,
    style: { setProperty: (key, value) => { colors[key] = value; } },
    classList: { toggle() {} } };
  const previous = globalThis.document;
  globalThis.document = { querySelector: () => host };
  try {
    for (const [name, theme] of Object.entries(ACCENT_THEMES)) {
      c.settings.accentColor = name;
      c.syncBufferWaitIndicator();
      assert.equal(colors["--subvo-wait-accent"], theme[2]);
    }
  } finally { globalThis.document = previous; }
});

function fixture() {
  const controller = Object.create(YouTubeController.prototype);
  const sessions = [];
  Object.assign(controller, {
    settings: normalizeSettings(), subtitleSources: new SubtitleSources(),
    dataConsent: true,
    video: { currentTime: 2.5, readyState: 4, duration: 100 }, videoId: "v1", videoMetadataId: "v1",
    syncPage() {}, pushState() {}, makeId: () => "file-id",
    snapshot() { return { source: this.activeSource, fileAvailable: !!this.fileTrack }; },
    enabled: true, clearVoiceWork: async () => ({ ok: true }),
    startFreshSession() { sessions.push({ source: this.activeSource, phrases: this.playbackPhrases, cursor: this.queueCursor }); },
    trackVideoId: "v1", trackKey: "yt", trackPending: false,
    sourceCuesByKey: new Map([["yt", { start: 0, end: 1, text: "YouTube" }]]),
    pendingTrackCues: new Map(), pendingTrackSourceCues: new Map(),
    phrases: [0, 1, 2].map(i => ({ start: i, end: i + 1, text: "YouTube " + i })),
    youtubeCues: [0, 1, 2].map(i => ({ start: i, end: i + 1, text: "YouTube " + i })),
    cuesByKey: new Map([["yt", { start: 0, end: 1, text: "YouTube" }]])
  });
  return { controller, sessions };
}

test("bridge readiness only schedules an explicit reload hint after the enabled-caption wait", () => {
  const { controller: c } = fixture();
  const previous = {
    window: globalThis.window,
    location: globalThis.location,
    document: globalThis.document,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout
  };
  const timers = [];
  let published = 0;
  const fakeWindow = {};
  globalThis.window = fakeWindow;
  globalThis.location = { href: "https://www.youtube.com/watch?v=v1", origin: "https://www.youtube.com" };
  globalThis.document = { querySelector: () => ({ getAttribute: () => "true" }) };
  globalThis.setTimeout = (callback, delay) => { timers.push({ callback, delay }); return timers.length; };
  globalThis.clearTimeout = () => {};
  Object.assign(c, {
    bridgeReady: false, dataConsent: true, videoId: "v1", activeSource: "youtube", video: {},
    trackVideoId: "", trackKey: "", trackPending: false, youtubeCaptionsVisible: true,
    error: "", reloadYouTubeHintTimer: null, reloadYouTubeRequired: false,
    pushState() { published += 1; }
  });
  try {
    c.onPageMessage({
      source: fakeWindow,
      origin: globalThis.location.origin,
      data: {
        channel: "subvo-local.caption-bridge.v1", marker: "subvo-local", type: "BRIDGE_READY",
        consentVersion: SUBTITLE_DATA_CONSENT_VERSION
      }
    });
    assert.equal(c.reloadYouTubeRequired, false);
    assert.equal(timers.length, 1);
    assert.equal(timers[0].delay, 1800);
    assert.ok(published > 0);
    timers[0].callback();
    assert.equal(c.reloadYouTubeRequired, true);
    c.trackPending = true;
    c.scheduleYouTubeReloadHint();
    assert.equal(c.reloadYouTubeRequired, false);
  } finally {
    globalThis.window = previous.window;
    globalThis.location = previous.location;
    globalThis.document = previous.document;
    globalThis.setTimeout = previous.setTimeout;
    globalThis.clearTimeout = previous.clearTimeout;
  }
});

test("import prepares before replacing and switches the live queue in both directions", async () => {
  const { controller: c, sessions } = fixture();
  const result = await c.importSubtitleFile({ filename: "ok.srt", videoId: "v1", text: srt });
  assert.equal(result.ok, true);
  assert.equal(c.activeSource, "file");
  assert.equal(c.fileTrack.cueCount, 2);
  assert.equal(sessions.at(-1).source, "file");
  assert.equal(sessions.at(-1).cursor, 1);
  assert.deepEqual(sessions.at(-1).phrases.map(p => p.text), ["Hello.", "World."]);
  assert.equal((await c.selectSubtitleSource("youtube")).ok, true);
  assert.equal(sessions.at(-1).source, "youtube");
  assert.ok(c.fileTrack);
});

test("file import and restored session are blocked before explicit data consent", async () => {
  const { controller: c } = fixture();
  c.dataConsent = false;
  let backgroundCalls = 0;
  c.sendBackground = async () => { backgroundCalls += 1; return {}; };
  const imported = await c.importSubtitleFile({ filename: "ok.srt", videoId: "v1", text: srt });
  assert.equal(imported.consentRequired, true);
  assert.equal(c.fileTrack, null);
  await c.restoreSubtitleSession("v1");
  assert.equal(backgroundCalls, 0);
  assert.equal(c.activeSource, "youtube");
});

test("revoking consent disables speech, clears subtitle caches and closes the page bridge", async () => {
  const { controller: c } = fixture();
  c.dataConsent = true;
  c.subtitleSources.replaceFile({ id: "file", videoId: "v1", filename: "ok.srt", phrases: [{ text: "hello" }] });
  c.trackKey = "yt";
  c.trackVideoId = "v1";
  c.trackLabel = "English";
  c.cuesByKey.set("yt", { text: "caption" });
  c.sourceCuesByKey.set("yt", { text: "caption" });
  c.pendingTrackCues.set("yt", { text: "caption" });
  c.pendingTrackSourceCues.set("yt", { text: "caption" });
  c.spokenPhraseCounter = { select(value) { this.identity = value; } };
  c.cancelVoiceResume = () => {};
  c.disable = ({ message }) => { c.enabled = false; c.error = message; };
  c.clearVoiceWork = async () => { c.sessionActive = false; };
  c.unbindVideo = () => { c.video = null; };
  c.voicePreview = null;
  c.pendingTrackRequestId = 5;
  c.trackPending = true;
  c.pushState = () => {};
  const previousWindow = globalThis.window;
  const previousLocation = globalThis.location;
  const posted = [];
  globalThis.window = { postMessage: message => posted.push(message) };
  globalThis.location = { origin: "https://www.youtube.com" };
  try {
    await c.revokeDataConsent();
  } finally {
    globalThis.window = previousWindow;
    globalThis.location = previousLocation;
  }
  assert.equal(c.dataConsent, false);
  assert.equal(c.enabled, false);
  assert.equal(c.fileTrack, null);
  assert.equal(c.trackKey, "");
  assert.equal(c.cuesByKey.size, 0);
  assert.equal(c.sourceCuesByKey.size, 0);
  assert.equal(c.pendingTrackCues.size, 0);
  assert.equal(c.pendingTrackSourceCues.size, 0);
  assert.equal(c.trackPending, false);
  assert.equal(posted.at(-1).type, "BRIDGE_REVOKE");
});

test("bad imports and preparation failures preserve the active file and queue", async (t) => {
  t.mock.method(console, "error", () => {});
  const { controller: c, sessions } = fixture();
  await c.importSubtitleFile({ filename: "old.srt", videoId: "v1", text: srt });
  await c.selectSubtitleSource("file");
  const previous = c.fileTrack;
  const sessionCount = sessions.length;
  assert.equal((await c.importSubtitleFile({ filename: "bad.srt", videoId: "v1", text: "invalid" })).ok, false);
  c.speechFor = () => { throw new Error("preparation failure"); };
  assert.equal((await c.importSubtitleFile({ filename: "new.srt", videoId: "v1", text: srt })).ok, false);
  assert.equal(c.fileTrack, previous);
  assert.equal(c.activeSource, "file");
  assert.equal(sessions.length, sessionCount);
});

test("automatic selection saves the file source without enabling a disabled voice", async () => {
  const { controller: c, sessions } = fixture();
  const saved = [];
  c.enabled = false;
  c.sendBackground = async (type, payload) => {
    if (type === "SUBTITLE_SESSION_SAVE") saved.push(payload);
    return { ok: true, supported: true, saved: true };
  };
  const result = await c.importSubtitleFile({ filename: "ok.srt", videoId: "v1", text: srt });
  await c.subtitleSaveTail;
  assert.equal(result.state.source, "file");
  assert.equal(c.enabled, false);
  assert.equal(sessions.length, 0);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].source, "file");
});

test("a video change while selecting the imported file prevents activation", async () => {
  const { controller: c, sessions } = fixture();
  c.clearVoiceWork = async () => { c.videoId = "v2"; return { ok: true }; };
  const result = await c.importSubtitleFile({ filename: "old.srt", videoId: "v1", text: srt });
  assert.equal(result.ok, false);
  assert.equal(c.activeSource, "youtube");
  assert.equal(sessions.length, 0);
});

test("a failed queue stop preserves the source; video changes reject stale imports", async (t) => {
  t.mock.method(console, "error", () => {});
  const { controller: c } = fixture();
  await c.importSubtitleFile({ filename: "ok.srt", videoId: "v1", text: srt });
  await c.selectSubtitleSource("youtube");
  c.clearVoiceWork = async () => ({ ok: false, error: "offline" });
  assert.equal((await c.selectSubtitleSource("file")).ok, false);
  assert.equal(c.activeSource, "youtube");
  c.clearVoiceWork = async () => { c.videoId = "v2"; return { ok: true }; };
  c.activeSource = "file";
  const previous = c.fileTrack;
  assert.equal((await c.importSubtitleFile({ filename: "new.srt", videoId: "v1", text: srt })).ok, false);
  assert.equal(c.fileTrack, previous);
});

test("worker forwards import and selection to the content controller", async () => {
  const { controller: c, sessions } = fixture();
  let listener;
  const previous = globalThis.chrome;
  globalThis.chrome = {
    runtime: { getURL: p => "chrome-extension://test/" + p,
      onMessage: { addListener(fn) { listener = fn; } } },
    storage: { session: {}, local: { async get(key) { return key === "subtitleDataConsent" ? { subtitleDataConsent: { version: 1, acceptedAt: 1 } } : {}; } } },
    tabs: { query: async () => [{ id: 7, url: "https://www.youtube.com/watch?v=v1" }],
      sendMessage: async (id, message) => {
        assert.equal(id, 7);
        assert.equal(message.target, "content");
        return c.onExtensionMessage(message);
      }, onRemoved: { addListener() {} } }
  };
  try {
    await import("../src/background/service-worker.js");
    const send = (type, payload) => new Promise(resolve => {
      assert.equal(listener({ scope: "SubVoLocal", target: "background", type, payload },
        { url: "chrome-extension://test/popup/popup.html" }, resolve), true);
    });
    assert.equal((await send("IMPORT_SUBTITLE_FILE", { filename: "ok.srt", videoId: "v1", text: srt })).ok, true);
    assert.equal((await send("SELECT_SUBTITLE_SOURCE", { source: "file" })).ok, true);
    assert.equal(sessions.at(-1).source, "file");
    assert.equal((await send("SELECT_SUBTITLE_SOURCE", { source: "youtube" })).ok, true);
    assert.equal(sessions.at(-1).source, "youtube");
  } finally {
    globalThis.chrome = previous;
  }
});

test("restoration revalidates the file and restores the saved source once", async () => {
  for (const source of ["file", "youtube"]) {
    const { controller: c, sessions } = fixture();
    const messages = [];
    c.readVideoId = () => "v1";
    c.sendBackground = async (type, payload) => {
      messages.push({ type, payload });
      return { ok: true, record: { videoId: "v1", source, file: { filename: "saved.srt", text: srt } } };
    };
    await c.restoreSubtitleSession("v1");
    assert.equal(c.activeSource, source);
    assert.equal(c.fileTrack.filename, "saved.srt");
    assert.equal(c.fileTrack.cueCount, 2);
    assert.equal(sessions.length, source === "file" ? 1 : 0);
    assert.deepEqual(messages.map(x => x.type), ["SUBTITLE_SESSION_RESTORE"]);
  }
});

test("invalid restored data is discarded and a late restore cannot override user intent", async (t) => {
  t.mock.method(console, "error", () => {});
  const { controller: c } = fixture();
  const messages = [];
  c.readVideoId = () => "v1";
  c.sendBackground = async type => {
    messages.push(type);
    return { record: { videoId: "v1", source: "file", file: { filename: "bad.srt", text: "invalid" } } };
  };
  await c.restoreSubtitleSession("v1");
  assert.equal(c.activeSource, "youtube");
  assert.equal(c.fileTrack, null);
  assert.ok(messages.includes("SUBTITLE_SESSION_DISCARD"));
  let finish;
  c.sendBackground = () => new Promise(resolve => { finish = resolve; });
  const pending = c.restoreSubtitleSession("v1");
  c.subtitleIntent = (c.subtitleIntent ?? 0) + 1;
  finish({ record: { videoId: "v1", source: "file", file: { filename: "saved.srt", text: srt } } });
  await pending;
  assert.equal(c.fileTrack, null);
});

test("a session quota failure leaves the imported file usable", async () => {
  const { controller: c } = fixture();
  c.sendBackground = async () => ({ ok: true, supported: true, saved: false, error: "QUOTA_BYTES" });
  await c.importSubtitleFile({ filename: "ok.srt", videoId: "v1", text: srt });
  await c.subtitleSaveTail;
  assert.equal((await c.selectSubtitleSource("file")).ok, true);
  await c.subtitleSaveTail;
  assert.equal(c.playbackPhrases.length, 2);
  assert.match(displayMessage(c.subtitleStorageNotice), /Не удалось сохранить/);
  const previous = c.fileTrack;
  c.settings = normalizeSettings({ rememberSubtitles: false });
  c.persistSubtitleSession();
  assert.equal(c.fileTrack, previous);
  assert.equal(c.activeSource, "file");
});

test("voice restoration waits for the selected file and Piper, then starts once even when paused", async (t) => {
  const { controller: c, sessions } = fixture();
  c.enabled = false;
  c.settingsLoaded = true;
  c.video.paused = true;
  c.subtitleRestorePending = true;
  c.readVideoId = () => "v1";
  let model = "checking";
  c.sendOffscreen = async () => ({ status: model });
  c.sendBackground = async type => type === "VOICE_INTENT_GET"
    ? { intent: { enabled: true, videoId: "v1", source: "file" } }
    : { record: { videoId: "v1", source: "file", file: { filename: "saved.srt", text: srt } } };
  c.voiceResume = new VoiceResumeGate({
    check: i => c.checkVoiceResume(i), ready: i => c.finishVoiceResume(i),
    failed: (i, message) => c.failVoiceResume(i, message)
  });
  t.after(() => c.voiceResume.cancel());
  const flush = () => new Promise(resolve => setImmediate(resolve));
  await c.lookupVoiceIntent("v1");
  await flush();
  assert.equal(c.enabled, false);
  await c.restoreSubtitleSession("v1");
  c.subtitleRestorePending = false;
  c.voiceResume.kick();
  await flush();
  assert.equal(c.enabled, false);
  model = "ready";
  c.voiceResume.kick();
  await flush();
  c.voiceResume.kick();
  assert.equal(c.enabled, true);
  assert.equal(c.userPaused, true);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].source, "file");
});

test("manual cancellation invalidates a delayed voice lookup and model check", async () => {
  const { controller: c, sessions } = fixture();
  c.enabled = false;
  c.settingsLoaded = true;
  c.bridgeReady = true;
  c.readVideoId = () => "v1";
  let reply;
  c.sendBackground = type => type === "VOICE_INTENT_GET"
    ? new Promise(resolve => { reply = resolve; }) : Promise.resolve({ ok: true });
  c.voiceResume = new VoiceResumeGate({
    check: i => c.checkVoiceResume(i), ready: i => c.finishVoiceResume(i),
    failed: i => c.failVoiceResume(i, "failed")
  });
  const lookup = c.lookupVoiceIntent("v1");
  c.cancelVoiceResume(true);
  reply({ intent: { enabled: true, videoId: "v1", source: "youtube" } });
  await lookup;
  assert.equal(c.voiceResume.pending, false);
  assert.equal(c.enabled, false);
  assert.equal(sessions.length, 0);
});

test("file to YouTube only disables voice when CC is confirmed off and no usable track exists", async () => {
  for (const scenario of [
    { name: "ready, CC off", visible: false, ready: true, enabled: true, remains: true },
    { name: "missing, CC off", visible: false, ready: false, enabled: true, remains: false },
    { name: "loading, CC on", visible: true, ready: false, pending: true, enabled: true, remains: true },
    { name: "CC unknown", visible: null, ready: false, enabled: true, remains: true },
    { name: "already disabled", visible: false, ready: false, enabled: false, remains: false }
  ]) {
    const { controller: c, sessions } = fixture();
    const messages = [];
    let restores = 0;
    c.subtitleSources.replaceFile({ id: "f", videoId: "v1", filename: "file.srt",
      cues: [{ start: 1, end: 2, text: "File." }], phrases: [{ start: 1, end: 2, text: "File." }] });
    c.activeSource = "file";
    c.enabled = scenario.enabled;
    c.trackPending = !!scenario.pending;
    if (!scenario.ready) c.trackVideoId = "";
    c.readCurrentCaptionVisibility = () => scenario.visible;
    c.clearVoiceWork = YouTubeController.prototype.clearVoiceWork;
    c.sessionActive = scenario.enabled;
    c.voiceIntentVideoId = "v1";
    c.ducking = { restore() { restores++; } };
    c.playbackRate = { restore() { restores++; } };
    c.lagWarning = { reset() {} };
    c.sendOffscreen = async type => { messages.push(type); return { ok: true }; };
    c.sendBackground = async type => { messages.push(type); return { ok: true }; };
    const result = await c.selectSubtitleSource("youtube");
    await c.voiceIntentTail;
    assert.equal(result.ok, true, scenario.name);
    assert.equal(c.activeSource, "youtube", scenario.name);
    assert.equal(c.enabled, scenario.remains, scenario.name);
    if (scenario.enabled && !scenario.remains) {
      assert.ok(messages.includes("SESSION_DISABLE"));
      assert.ok(messages.includes("VOICE_INTENT_CLEAR"));
      assert.ok(!messages.includes("VOICE_INTENT_SET"));
      assert.ok(restores >= 2);
      assert.equal(result.state.source, "youtube");
      assert.equal(c.subtitleSourceNeedsCaptions, true);
    }
    if (scenario.ready && scenario.enabled) assert.equal(sessions.length, 1);
    if (!scenario.ready) assert.equal(sessions.length, 0);
  }
});
