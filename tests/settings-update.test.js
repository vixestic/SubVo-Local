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
import { normalizePlaybackRate, normalizeSettings, ACCENT_NAMES, PIPER_LENGTH_SCALE_MIN, VOICE_MODELS } from "../src/shared/protocol.js";
import { ACCENT_THEMES, ACCENT_SURFACES, applyAccent, TELEGRAM_URL } from "../src/popup/themes.js";
import { ErrorDismissal } from "../src/popup/status-message.js";
import { choosePiperLengthScale, choosePiperLengthScaleForCue } from "../src/sync/speech-speed.js";
import { prepareSpeechText } from "../src/sync/speech-text.js";
import { segmentCue, segmentCues } from "../src/parser/segmenter.js";
import { parseCaptions } from "../src/parser/captions.js";
import { SubtitleSources } from "../src/content/subtitle-sources.js";
import { calculateRequiredVideoRate, VIDEO_RATE_MINIMUM } from "../src/sync/video-rate.js";
import { predictLagAtMinimumRate } from "../src/sync/lag-warning.js";
import { serializeSubtitles } from "../src/export/subtitles.js";
import { describeVoiceModelRow, truncateSubtitleFilename } from "../src/popup/model-menu.js";

test("settings migrate obsolete tempo, preserve current defaults and clamp new limits", () => {
  const defaults = normalizeSettings({ speechSpeed: 200, autoSpeedEnabled: false });
  assert.equal(defaults.minimumVideoRate, VIDEO_RATE_MINIMUM);
  assert.equal(defaults.minimumVideoRate, 0.6);
  assert.equal(defaults.minimumPiperLengthScale, undefined);
  assert.equal(defaults.omitSquareBrackets, true);
  assert.equal(defaults.omitRoundBrackets, true);
  assert.equal(defaults.speechSpeed, undefined);
  assert.equal(defaults.autoSpeedEnabled, true);
  for (const invalid of [null, undefined, "", "bad", NaN, Infinity]) {
    assert.equal(normalizeSettings({ minimumVideoRate: invalid }).minimumVideoRate, 0.6);
    assert.equal(normalizeSettings({ minimumPiperLengthScale: invalid }).minimumPiperLengthScale, undefined);
  }
  assert.equal(normalizeSettings({ minimumVideoRate: 0.1 }).minimumVideoRate, 0.4);
  assert.equal(normalizeSettings({ minimumVideoRate: 2 }).minimumVideoRate, 0.9);
  assert.equal(normalizeSettings({ minimumPiperLengthScale: 0.1 }).minimumPiperLengthScale, undefined);
  assert.equal(normalizeSettings({ minimumPiperLengthScale: 2 }).minimumPiperLengthScale, undefined);
  assert.deepEqual(normalizeSettings(defaults), defaults);
  assert.deepEqual(normalizeSettings(null), defaults);
  assert.equal(normalizeSettings({ minimumVideoRate: 0.64 }).minimumVideoRate, 0.6);
  assert.equal(normalizeSettings({ accentColor: "unknown" }).accentColor, "purple");
});

test("speed caps and lag prediction use the chosen limits with old behavior as default", () => {
  for (const minimumRate of [0.4, 0.5, 0.6, 0.7, 0.8, 0.9]) {
    assert.equal(calculateRequiredVideoRate({ currentTime: 0, nextStart: 1, remainingAudioSeconds: 10, userRate: 1, minimumRate }), minimumRate);
    assert.equal(predictLagAtMinimumRate({ currentTime: 0, nextStart: 1, remainingAudioSeconds: 10, minimumPlaybackRate: minimumRate }), 10 - 1 / minimumRate);
  }
  for (const floor of [0.65, 0.8, 1]) {
    assert.equal(choosePiperLengthScale("Длинная речь, которой не хватает времени.", 0.1, 0.13, floor), floor);
    assert.equal(choosePiperLengthScale("Коротко.", 50, 0.13, floor), 1);
  }
});

function luminance(hex) {
  const c = hex.slice(1).match(/../g).map(v => parseInt(v, 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
}
function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
test("all nine saved accents have readable button text and visible dark-background focus", () => {
  assert.deepEqual(Object.keys(ACCENT_THEMES), ACCENT_NAMES);
  for (const [id, [, color, bright]] of Object.entries(ACCENT_THEMES)) {
    const settings = normalizeSettings({ accentColor: id });
    assert.equal(settings.accentColor, id);
    const vars = new Map(); applyAccent({ setProperty: (k, v) => vars.set(k, v) }, id);
    assert.equal(vars.get("--accent"), color);
    assert.ok(contrast(color, "#f3f4fc") >= 4.5, `${id} text contrast`);
    assert.ok(contrast(bright, "#191e2a") >= 4.5, `${id} focus contrast`);
  }
});

test("all nine themes tint shared dark surfaces while preserving readable contrast", () => {
  assert.deepEqual(Object.keys(ACCENT_SURFACES), ACCENT_NAMES);
  for (const [id, surfaces] of Object.entries(ACCENT_SURFACES)) {
    const vars = new Map();
    applyAccent({ setProperty: (key, value) => vars.set(key, value) }, id);
    for (const [surface, color] of Object.entries(surfaces)) {
      const cssName = surface.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);
      assert.equal(vars.get(`--${cssName}`), color, `${id} ${surface} variable`);
      if (["background", "card", "cardTop", "cardBottom", "field", "hover", "menu", "badge"].includes(surface)) {
        assert.ok(luminance(color) < 0.04, `${id} ${surface} remains very dark`);
        assert.ok(contrast("#f3f4fc", color) >= 10, `${id} text remains legible on ${surface}`);
      }
    }
    assert.ok(contrast(surfaces.card, surfaces.background) >= 1.1, `${id} cards remain distinct from the background`);
  }
  assert.equal(ACCENT_SURFACES.purple.background, "#0e111b");
  assert.equal(ACCENT_SURFACES.purple.card, "#191e2a");
});

test("bracket filtering is independent, multiline, nested and preserves unmatched text", () => {
  const cue = { text: "Привет [шум\nзала] (тихо) мир [ещё [шум]]!" };
  assert.equal(prepareSpeechText(cue), "Привет мир!");
  assert.equal(prepareSpeechText(cue, { omitSquareBrackets: false }), "Привет [шум зала] мир [ещё [шум]]!");
  assert.equal(prepareSpeechText(cue, { omitRoundBrackets: false }), "Привет (тихо) мир!");
  assert.equal(prepareSpeechText({ text: "[не закрыто [внутри] дальше" }), "[не закрыто [внутри] дальше");
  assert.equal(prepareSpeechText({ text: "[шум] (смех)" }), "");
});

test("filtering spans segmented sentences without changing source or export", () => {
  const [cue] = parseCaptions("WEBVTT\n\n00:00:01.000 --> 00:00:10.000\nПривет [Музыка. Шум.] мир (Смех. Тишина.) конец.", "vtt");
  const phrases = segmentCue(cue);
  const source = structuredClone(phrases);
  const speech = phrases.map(c => prepareSpeechText(c)).filter(Boolean).join(" ");
  assert.equal(speech, "Привет мир конец.");
  assert.equal(phrases.map(c => prepareSpeechText(c, { omitSquareBrackets: false, omitRoundBrackets: false })).join(" "), phrases.map(c => c.text).join(" "));
  assert.deepEqual(phrases, source);
  assert.match(serializeSubtitles({ cues: phrases, format: "txt" }).content, /Музыка/);
});

test("dismissed errors stay hidden until a new error or state; warnings cannot be dismissed", () => {
  const state = new ErrorDismissal(); const error = { id: "one", kind: "error", details: "" };
  assert.equal(state.update(error, "video1"), true); state.dismiss();
  for (let i = 0; i < 10; i++) assert.equal(state.update(error, "video1"), false);
  assert.equal(state.update(error, "video2"), true); state.dismiss();
  assert.equal(state.update({ ...error, id: "two" }, "video2"), true);
  state.update({ id: "lag", kind: "warning" }); state.dismiss();
  assert.equal(state.update({ id: "lag", kind: "warning" }), true);
  assert.equal(state.update(error), true);
});

test("Telegram uses the requested URL and reset writes only settings", async () => {
  assert.equal(TELEGRAM_URL, "https://t.me/SubVoHub");
  const script = await readFile(new URL("../popup/popup.js", import.meta.url), "utf8");
  assert.match(script, /chrome.tabs.create\(\{ url: TELEGRAM_URL \}\)/);
  assert.match(script, /settings = normalizeSettings\(\);\s*await chrome.storage.local.set\(\{ settings \}\)/);
  const html = await readFile(new URL("../popup/popup.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /Темп Piper/);
  assert.ok(html.indexOf('id="reset-settings"') > html.indexOf('id="accent-color"'));
});

// Run the actual runtime methods without starting Chrome, audio, or a model download.
const source = (await readFile(new URL("../src/offscreen/offscreen.js", import.meta.url), "utf8")).replace("new OffscreenRuntime();", "export { OffscreenRuntime };");
const bundled = await build({ stdin: { contents: source, resolveDir: resolve("src/offscreen") }, bundle: true, write: false, format: "esm", platform: "node" });
const { OffscreenRuntime } = await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"));

test("model deletion removes only that model and its partial file and resets stored state", async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const removed = [];
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { storage: {
    getDirectory: async () => ({ getDirectoryHandle: async name => {
      assert.equal(name, "piper");
      return { removeEntry: async entry => { removed.push(entry); } };
    } })
  } } });
  try {
    const runtime = Object.create(OffscreenRuntime.prototype);
    Object.assign(runtime, {
      deletingModels: new Set(), downloadPromises: new Map(), voicePreview: null,
      session: null, workerVoiceId: "", modelStates: new Map(), publish() {}, terminateWorker() {}
    });
    const result = await runtime.deleteModel("ru_RU-april420-medium");
    assert.equal(result.ok, true);
    assert.deepEqual(removed, ["ru_RU-april420-medium.onnx", "ru_RU-april420-medium.onnx.part"]);
    assert.equal(runtime.getModelStateSync("ru_RU-april420-medium").status, "not_loaded");
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete globalThis.navigator;
  }
});

test("model deletion is refused while the worker session or preview is using the model", async () => {
  const runtime = Object.create(OffscreenRuntime.prototype);
  const id = "ru_RU-kat580-medium";
  Object.assign(runtime, {
    deletingModels: new Set(), downloadPromises: new Map(), voicePreview: null,
    session: { enabled: true, voiceId: id }, workerVoiceId: id,
    modelStates: new Map(), publish() {}, terminateWorker() { assert.fail("active model must not be terminated"); }
  });
  const result = await runtime.deleteModel(id);
  assert.equal(result.ok, false);
  assert.match(displayMessage(result.error), /используется озвучкой/);
  assert.equal(runtime.deletingModels.has(id), false);
});

test("late worker readiness cannot restore an old seek generation or report synthesis contention", async () => {
  const runtime = Object.create(OffscreenRuntime.prototype);
  const voiceId = normalizeSettings().voiceId;
  let resolveReady;
  Object.assign(runtime, { deletingModels: new Set(), session: { enabled: true, voiceId, generation: 1 }, workerVoiceId: voiceId, workerGeneration: 1, workerReady: false,
    workerReadyPromise: new Promise(r => { resolveReady = r; }), getModelStateSync: () => ({ status: "ready" }),
    worker: { postMessage: () => assert.fail("stale CANCEL must not be sent") } });
  const pending = runtime.ensureWorker(voiceId);
  runtime.session.generation = 2;
  runtime.workerGeneration = 2;
  runtime.workerReady = true;
  runtime.synthesizing = true;
  resolveReady();
  assert.equal(await pending, false);
  assert.equal(runtime.workerGeneration, 2);
  assert.equal(await runtime.ensureWorker(voiceId), true);
});

test("queued Piper phrases refresh speed at dispatch using each voice calibration and video floor", () => {
  for (const voiceId of Object.keys(VOICE_MODELS)) {
    const cue = { id: "late", text: "Проверочная фраза для синхронизации.", start: 30, end: 36, nextStart: 36, lengthScale: 1 };
    let sent = null;
    const runtime = Object.create(OffscreenRuntime.prototype);
    Object.assign(runtime, {
      session: { sessionId: "s", generation: 1, voiceId, enabled: true, seeking: false, userPaused: false,
        currentTime: 35, baselineVideoRate: 1, minimumVideoRate: 0.4, pending: [cue], bufferLimit: 5 },
      voicePreview: null,
      synthesizing: false,
      workerReady: true,
      workerGeneration: 1,
      synthesisBlockedByQueue: false,
      secondsPerSpeechUnit: new Map([[voiceId, 0.3]]),
      queue: { count: 0 },
      worker: { postMessage: message => { sent = message; } },
      publish() {}
    });
    runtime.pumpSynthesis();
    assert.equal(sent.type, "SYNTHESIZE");
    assert.equal(sent.cue.lengthScale, choosePiperLengthScaleForCue(cue, 35, 0.3, 1));
    assert.ok(sent.cue.lengthScale < 1);
  }
});

test("paused preparation synthesizes once, retains PCM and plays it only after resuming", async () => {
  const { PcmQueue } = await import("../src/audio/pcm-queue.js");
  assert.equal(normalizeSettings().prepareWhilePaused, false);
  assert.equal(normalizeSettings({ prepareWhilePaused: true }).prepareWhilePaused, true);
  const cue = { id: "paused", text: "Проверочная фраза.", start: 10, end: 12, nextStart: 12, lengthScale: 1 };
  const queue = new PcmQueue({ limit: 5 });
  queue.begin("s", 1);
  const sent = [];
  let played = 0;
  const runtime = Object.create(OffscreenRuntime.prototype);
  Object.assign(runtime, {
    session: { sessionId: "s", generation: 1, voiceId: normalizeSettings().voiceId, enabled: true,
      userPaused: true, prepareWhilePaused: false, seeking: false, currentTime: 10,
      baselineVideoRate: 1, pending: [cue], bufferLimit: 5 },
    queue, voicePreview: null, synthesizing: false, workerReady: true, workerGeneration: 1,
    synthesisBlockedByQueue: false, secondsPerSpeechUnit: new Map(),
    worker: { postMessage: message => sent.push(message) },
    pendingIds: new Set([cue.id]), publish() {},
    audioContext: { createBuffer: () => ({ duration: 1, numberOfChannels: 1, getChannelData: () => new Float32Array(22050), copyToChannel() {} }),
      createBufferSource: () => ({ connect() {} }), createGain: () => ({ connect() {} }) },
    speechOutput: {}, startActiveSource() { played++; }
  });
  runtime.pumpSynthesis();
  assert.equal(sent.length, 0);
  runtime.session.prepareWhilePaused = true;
  runtime.pumpSynthesis();
  runtime.pumpSynthesis();
  assert.equal(sent.length, 1);
  const pcm = new Float32Array(22050);
  queue.enqueue({ ...cue, pcm, basePcm: pcm, sampleRate: 22050 }, "s", 1);
  runtime.synthesizing = false;
  runtime.playDueCue();
  assert.equal(played, 0);
  assert.equal(queue.count, 1);
  runtime.session.userPaused = false;
  runtime.playDueCue();
  assert.equal(played, 1);
  assert.equal(sent.length, 1, "prepared audio is played without another synthesis");
});

test("overlong PCM from every Piper voice is resynthesized faster before it enters playback queue", async () => {
  const { PcmQueue } = await import("../src/audio/pcm-queue.js");
  for (const voiceId of Object.keys(VOICE_MODELS)) {
    const runtime = Object.create(OffscreenRuntime.prototype);
    const queue = new PcmQueue({ limit: 5 });
    queue.begin("s", 1);
    const cue = { id: "actual", text: "Одинаковая проверочная фраза.", start: 10, end: 12, nextStart: 12, lengthScale: 1 };
    const sent = [];
    Object.assign(runtime, {
      session: { sessionId: "s", generation: 1, voiceId, currentTime: 10, baselineVideoRate: 1,
        minimumVideoRate: 0.4, pending: [], bufferLimit: 5 },
      queue,
      worker: { postMessage: message => sent.push(message) },
      synthesizing: true,
      synthesizingCue: cue,
      synthesisError: null,
      pendingIds: new Set([cue.id]),
      secondsPerSpeechUnit: new Map(),
      synthesisBlockedByQueue: false,
      publish() {}, updatePlayback() {}, pumpSynthesis() {}
    });

    runtime.receivePcm({ sessionId: "s", generation: 1, voiceId, cue, sampleRate: 22050,
      pcm: new Float32Array(4 * 22050).buffer });
    assert.equal(queue.count, 0, `${voiceId}: PCM that misses at 1× is not played first`);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].cue.lengthScale, 0.5, `${voiceId}: retry scale is based on measured PCM duration`);
    assert.equal(runtime.synthesizingCue, cue);

    runtime.receivePcm({ sessionId: "s", generation: 1, voiceId, cue: sent[0].cue, sampleRate: 22050,
      pcm: new Float32Array(2 * 22050).buffer });
    assert.equal(queue.count, 1, `${voiceId}: full corrected phrase enters the queue`);
    assert.equal(queue.items[0].lengthScale, 0.5);
    assert.equal(queue.items[0].pcm.length, 2 * 22050, "the phrase is retained whole");
  }
});

test("playback-rate normalization preserves the user's baseline speed safely", () => {
  assert.equal(normalizePlaybackRate(undefined), 1);
  assert.equal(normalizePlaybackRate(0.75), 0.75);
  assert.equal(normalizePlaybackRate(0), 1);
  assert.equal(normalizePlaybackRate(99), 16);
});

test("minimum video rate reaches the active Piper session when settings change", () => {
  const runtime = Object.create(OffscreenRuntime.prototype);
  const voiceId = normalizeSettings().voiceId;
  Object.assign(runtime, {
    session: { sessionId: "s", generation: 1, voiceId, minimumVideoRate: 0.6, speechVolume: 100,
      playing: true, userPaused: false, bufferLimit: 5, pending: [] },
    setSpeechVolume(value) { return value; },
    queue: { setLimit() {} },
    pumpSynthesis() {}, updatePlayback() {}, publish() {}
  });
  assert.equal(runtime.updateSessionSettings({ sessionId: "s", generation: 1, minimumVideoRate: 0.4 }).ok, true);
  assert.equal(runtime.session.minimumVideoRate, 0.4);
});

test("worker cancellation clears synthesis state and its error", () => {
  const runtime = Object.create(OffscreenRuntime.prototype);
  Object.assign(runtime, { synthesisError: { text: "Ошибка", id: 1 }, synthesizing: true, synthesizingCue: {}, worker: { terminate() {} } });
  runtime.terminateWorker();
  assert.equal(runtime.synthesisError, null);
  assert.equal(runtime.synthesizing, false);
  assert.equal(runtime.synthesizingCue, null);
});

const contentSource = (await readFile(new URL("../src/content/youtube-content.js", import.meta.url), "utf8")).replace("const controller = new YouTubeController();", "export { YouTubeController };");
const contentBundle = await build({ stdin: { contents: contentSource, resolveDir: resolve("src/content") }, bundle: true, write: false, format: "esm", platform: "node" });
const { YouTubeController } = await import("data:text/javascript;base64," + Buffer.from(contentBundle.outputFiles[0].text).toString("base64"));
YouTubeController.prototype.dataConsent = true;

test("current-replica speed statistic uses the active PCM scale and clears when speech ends", async () => {
  const controller = Object.create(YouTubeController.prototype);
  Object.assign(controller, {
    sessionId: "s", generation: 1, settings: normalizeSettings(),
    isCurrentSpeechPayload: () => true,
    acceptOffscreenStatus(payload) { this.speaking = payload.speaking === true; },
    ducking: { start() {}, restore() {} },
    updateVideoRate() {}, queueMore() {}, pushState() {},
    spokenPhraseCounter: { complete() {} }, pauseOwner: ""
  });

  await controller.onExtensionMessage({ type: "SPEECH_START", payload: {
    sessionId: "s", generation: 1, cueId: "phrase-1", start: 0, end: 3, nextStart: 3,
    lengthScale: 0.63, audioRemainingSeconds: 2.1
  } });
  assert.equal(controller.speaking, true);
  assert.equal(controller.speakingLengthScale, 0.63);

  await controller.onExtensionMessage({ type: "SPEECH_END", payload: {
    sessionId: "s", generation: 1, cueId: "phrase-1", natural: true
  } });
  assert.equal(controller.speaking, false);
  assert.equal(controller.speakingLengthScale, null);
});

test("content speech cache filters empty phrases but export and source remain intact", async () => {
  const controller = Object.create(YouTubeController.prototype);
  const phrases = segmentCue({ start: 0, end: 3, text: "[Музыка]" });
  Object.assign(controller, { subtitleSources: { active: "youtube" }, phrases, settings: normalizeSettings({ normalizeSubtitles: false }), snapshot: () => ({ trackFound: true }) });
  assert.equal(controller.playbackPhrases.length, 0);
  const result = await controller.onExtensionMessage({ type: "EXPORT_SUBTITLES", payload: {} });
  assert.equal(result.cues[0].text, "[Музыка]");
  controller.settings = normalizeSettings({ omitSquareBrackets: false, normalizeSubtitles: false });
  assert.equal(controller.playbackPhrases[0].text, "[Музыка]");
  const cached = controller.playbackPhrases;
  assert.equal(controller.playbackPhrases, cached);
});

test("export can choose processed phrases or source cues without crossing YouTube and file caches", async () => {
  const controller = Object.create(YouTubeController.prototype);
  const youtubeCues = [{ start: 1, end: 4, text: "<i>Hello</i> [noise]. Extra sentence.", rawText: "<i>Hello</i> [noise]. Extra sentence." }];
  const youtubePhrases = [
    { start: 1, end: 2, text: "Hello [noise]." },
    { start: 2, end: 4, text: "Extra sentence." }
  ];
  const fileCues = [{ start: 5, end: 8, text: "<b>File text</b> (aside)." }];
  const filePhrases = [{ start: 5, end: 6.5, text: "File text." }, { start: 6.5, end: 8, text: "(aside)." }];
  const subtitleSources = { active: "youtube", file: null, replaceFile(track) { this.file = track; } };
  Object.assign(controller, {
    subtitleSources, videoId: "video-1", cuesByKey: new Map([["yt", youtubeCues[0]]]), phrases: youtubePhrases,
    fileTrack: { sourceCues: fileCues, phrases: filePhrases }, snapshot: () => ({ trackFound: true, videoTitle: "Title", trackLabel: "Track" })
  });
  const ordinaryYoutube = await controller.onExtensionMessage({ type: "EXPORT_SUBTITLES", payload: {} });
  const originalYoutube = await controller.onExtensionMessage({ type: "EXPORT_SUBTITLES", payload: { originalCues: true } });
  assert.equal(ordinaryYoutube.cues.length, 2);
  assert.equal(originalYoutube.cues.length, 1);
  assert.equal(originalYoutube.cues[0].text, "<i>Hello</i> [noise]. Extra sentence.");
  assert.match(serializeSubtitles({ ...originalYoutube, format: "txt" }).content, /<i>Hello<\/i> \[noise\]/);
  const sourceJsonWithTime = JSON.parse(serializeSubtitles({ ...originalYoutube, format: "json", includeTimestamps: true }).content);
  const sourceJsonWithoutTime = JSON.parse(serializeSubtitles({ ...originalYoutube, format: "json", includeTimestamps: false }).content);
  assert.equal(sourceJsonWithTime.cues.length, 1);
  assert.equal(sourceJsonWithTime.cues[0].text, originalYoutube.cues[0].text);
  assert.equal(sourceJsonWithTime.cues[0].start, 1);
  assert.deepEqual(sourceJsonWithoutTime.cues, [{ text: originalYoutube.cues[0].text }]);
  assert.match(serializeSubtitles({ ...originalYoutube, format: "srt", includeTimestamps: false }).content, /00:00:01,000 --> 00:00:04,000/);
  assert.match(serializeSubtitles({ ...originalYoutube, format: "vtt", includeTimestamps: false }).content, /00:00:01\.000 --> 00:00:04\.000/);
  assert.match(serializeSubtitles({ ...originalYoutube, format: "txt", includeTimestamps: false }).content, /^<i>Hello/);

  controller.activeSource = "file";
  const ordinaryFile = await controller.onExtensionMessage({ type: "EXPORT_SUBTITLES", payload: {} });
  const originalFile = await controller.onExtensionMessage({ type: "EXPORT_SUBTITLES", payload: { originalCues: true } });
  assert.equal(ordinaryFile.cues.length, 2);
  assert.equal(originalFile.cues.length, 1);
  assert.equal(originalFile.cues[0].text, "<b>File text</b> (aside).");
  assert.equal(controller.phrases, youtubePhrases);
});

test("YouTube original-source cues keep duplicates separately without changing the playback cache", () => {
  const controller = Object.create(YouTubeController.prototype);
  Object.assign(controller, {
    latestTimedTextRequestId: 1, pendingTrackKey: "yt-track", pendingTrackLabel: "English",
    pendingTrackRequestId: 1, pendingTrackCues: new Map(), pendingTrackSourceCues: new Map(),
    trackPending: true, subtitleSources: { active: "youtube" }, activeSource: "youtube", videoId: "video-1", enabled: false,
    normalizeTrackLabel: value => value, pushState() {}
  });
  const payload = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<i>Same.</i>\n\n00:00:01.000 --> 00:00:02.000\n<i>Same.</i>\n\n00:00:03.000 --> 00:00:04.000\nAnother.\n\n00:00:05.000 --> 00:00:06.000\nThird.\n";
  controller.acceptCaptions({ requestId: 1, trackKey: "yt-track", payload, format: "vtt" });
  assert.equal(controller.phrases.length, 3);
  assert.equal(controller.sourceCues.length, 4);
  assert.equal(controller.sourceCues[0].rawText, "<i>Same.</i>");
});

test("export normalization uses the active source without changing playback settings", async () => {
  const controller = Object.create(YouTubeController.prototype);
  const cues = [{ start: 1, end: 2, text: "Я хочу" }, { start: 2.1, end: 3, text: "жить." }];
  Object.assign(controller, {
    settings: normalizeSettings({ normalizeSubtitles: false }), youtubeCues: cues, phrases: segmentCues(cues), sourceCuesByKey: new Map(cues.map((cue, i) => [i, cue])),
    subtitleSources: { active: "youtube", file: { cues: [{ start: 4, end: 5, text: "Скоро" }, { start: 5, end: 6, text: "вернусь." }], phrases: [] } },
    snapshot: () => ({ trackFound: true })
  });
  const exportCues = payload => controller.onExtensionMessage({ type: "EXPORT_SUBTITLES", payload });
  assert.equal((await exportCues({ normalize: true })).cues[0].text, "Я хочу жить.");
  assert.equal((await exportCues({})).cues.length, 2);
  controller.activeSource = "file";
  assert.equal((await exportCues({ normalize: true })).cues[0].text, "Скоро вернусь.");
  controller.activeSource = "youtube";
  assert.equal((await exportCues({ normalize: true, originalCues: true })).cues.length, 2);
  assert.equal(controller.settings.normalizeSubtitles, false);
});

test("three valid YouTube blocks remain available after normalizing to one phrase", () => {
  const controller = Object.create(YouTubeController.prototype);
  Object.assign(controller, {
    settings: normalizeSettings({ normalizeSubtitles: true }), subtitleSources: new SubtitleSources(),
    videoId: "v1", latestTimedTextRequestId: 1, pendingTrackKey: "track",
    pendingTrackCues: new Map(), pendingTrackSourceCues: new Map(), trackPending: true, enabled: false,
    pushState() {}
  });
  controller.acceptCaptions({ requestId: 1, trackKey: "track", format: "json3",
    payload: JSON.stringify({ events: ["Как", "твои дела", "?"].map((utf8, i) =>
      ({ tStartMs: i * 1000, dDurationMs: 1000, segs: [{ utf8 }] })) }) });
  assert.equal(controller.activeTrackAvailable, true);
  assert.equal(controller.sourcePhrases.length, 3);
  assert.deepEqual(controller.playbackPhrases.map(part => part.text), ["Как твои дела?"]);
  assert.equal(controller.playbackPhrases[0].end, 2);
});

test("live normalization rebuilds both source caches and dispatches only the unfinished suffix in a new generation", async () => {
  const sent = [];
  const controller = Object.create(YouTubeController.prototype);
  Object.assign(controller, {
    settings: normalizeSettings({ normalizeSubtitles: false }), subtitleSources: new SubtitleSources(),
    video: { currentTime: 1.8, duration: 60, readyState: 4, paused: false, playbackRate: 1 },
    videoId: "v1", videoMetadataId: "v1", latestTimedTextRequestId: 1, pendingTrackKey: "track",
    pendingTrackCues: new Map(), pendingTrackSourceCues: new Map(), trackPending: true, enabled: false,
    playbackRate: { restore() {} }, ducking: { restore() {}, configure() {} },
    lagWarning: { reset() {} }, spokenPhraseCounter: { complete() {} },
    syncPage() {}, pushState() {}, makeId: () => "file-id", sendTick() {}, updateVideoRate() {},
    snapshot() { return { trackFound: this.activeTrackAvailable }; },
    async sendOffscreen(type, payload) {
      sent.push({ type, payload });
      return { ok: true, acceptedCount: payload.cues?.length ?? 0 };
    }
  });
  controller.acceptCaptions({ requestId: 1, trackKey: "track", format: "json3",
    payload: JSON.stringify({ events: ["<i>Я верну</i>", "твои деньги.", "Да [шум] (эхо). Я!"].map((utf8, i) =>
      ({ tStartMs: 1000 + i * 1100, dDurationMs: 1000, segs: [{ utf8 }] })) }) });
  const file = await controller.importSubtitleFile({ filename: "example.srt", videoId: "v1",
    text: "1\n00:00:01,000 --> 00:00:02,000\n<b>Скоро</b>\n\n2\n00:00:02,000 --> 00:00:03,000\nвернусь.\n\n3\n00:00:04,000 --> 00:00:05,000\nДа [шум] (эхо). Я!" }, { restoring: true });
  assert.ok(file.ok, file.error);
  const exportsForSources = async () => {
    const output = [];
    for (const source of ["file", "youtube"]) {
      controller.activeSource = source;
      for (const originalCues of [false, true]) {
        const result = await controller.onExtensionMessage({ type: "EXPORT_SUBTITLES", payload: { originalCues } });
        assert.equal(result.ok, true);
        output.push(serializeSubtitles({ ...result, format: "srt" }).content);
      }
    }
    return output;
  };
  const before = await exportsForSources();
  assert.match(before[1], /<b>Скоро<\/b>/);
  assert.match(before[3], /<i>Я верну<\/i>/);
  const previous = controller.playbackPhrases;
  Object.assign(controller, { enabled: true, sessionActive: true, sessionId: "session", generation: 4,
    sessionReady: false, userPaused: false, pauseOwner: "", queueCursor: 4 });
  const completed = { sessionId: "session", generation: 4, videoId: "v1", trackKey: "track",
    cueId: previous[0].id, natural: true };
  await controller.onExtensionMessage({ type: "SPEECH_END", payload: completed });
  const apply = async changes => {
    controller.applySettings({ ...controller.settings, ...changes });
    await new Promise(resolve => setImmediate(resolve));
  };
  await apply({ normalizeSubtitles: true });
  assert.deepEqual(sent.map(item => item.type), ["SESSION_RESET", "SESSION_CUES"]);
  assert.equal(sent[0].payload.currentTime, 1.8);
  assert.equal(sent[1].payload.generation, 5);
  assert.equal(sent[1].payload.cues[0].text, "твои деньги.");
  assert.equal(controller.playbackPhrases[0].text, "Я верну твои деньги.");
  const filePlayback = () => controller.speechFor(controller.fileTrack.phrases, controller.fileTrack.cues);
  assert.equal(filePlayback()[0].text, "Скоро вернусь.");
  const cached = controller.playbackPhrases;
  const fileCached = filePlayback();
  await apply({ normalizeSubtitles: true });
  assert.equal(controller.playbackPhrases, cached);
  assert.equal(sent.length, 2);
  controller.acceptCaptions({ requestId: 1, trackKey: "track", format: "json3",
    payload: JSON.stringify({ events: [{ tStartMs: 1000, dDurationMs: 1000, segs: [{ utf8: "<i>Я верну</i>" }] }] }) });
  assert.equal(sent.length, 2, "the same captions do not restart a normalized session");
  await controller.onExtensionMessage({ type: "SPEECH_END", payload: completed });
  assert.equal(controller.lastFinishedId, "");
  await apply({ omitSquareBrackets: false });
  assert.ok(controller.playbackPhrases[1].end > cached[1].end);
  assert.ok(filePlayback()[1].end > fileCached[1].end);
  const end = controller.playbackPhrases[1].end;
  await apply({ omitRoundBrackets: false });
  assert.ok(controller.playbackPhrases[1].end > end);
  assert.equal(sent.at(-1).payload.cues[0].text, "твои деньги.");
  assert.deepEqual(await exportsForSources(), before);
  controller.readVideoId = () => "v1";
  controller.video.duration = 3.85;
  controller.acceptVideoMetadata();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controller.playbackPhrases.at(-1).end, 3.85);
  assert.equal(filePlayback().at(-1).end, 3);
  assert.deepEqual(await exportsForSources(), before);
  await apply(normalizeSettings({ normalizeSubtitles: false }));
  assert.deepEqual(controller.playbackPhrases, previous);
  assert.equal(filePlayback()[0].text, "Скоро");
  assert.equal(sent.at(-1).payload.cues[0].text, "твои деньги.");
});

test("voice menu helper respects unknown totals and the selected model cannot be removed", () => {
  const model = VOICE_MODELS["ru_RU-igm3804-medium"];
  assert.equal(describeVoiceModelRow(model, { status: "downloading", loaded: 1_000 }).detail, "Загрузка · 1 КБ");
  assert.equal(describeVoiceModelRow(model, { status: "ready" }, { selected: true }).actionDisabled, true);
  const shortened = truncateSubtitleFilename("a very long name.vtt", 12);
  assert.ok(shortened.length <= 12);
  assert.match(shortened, /\.vtt$/);
});

test("content clears a recovered synthesis error, preserves unrelated errors and ignores stale generations", () => {
  const controller = Object.create(YouTubeController.prototype);
  Object.assign(controller, { sessionId: "s", generation: 2, settings: normalizeSettings(), pushState() {},
    isCurrentSpeechPayload: () => false, error: "Сбой синтеза", lastSynthesisError: "Сбой синтеза", pauseOwner: "error" });
  controller.acceptOffscreenStatus({ sessionId: "s", generation: 1, synthesisError: null });
  assert.equal(controller.error, "Сбой синтеза");
  controller.acceptOffscreenStatus({ sessionId: "s", generation: 2, synthesisError: null, synthesizing: false });
  assert.equal(controller.error, "");
  assert.equal(controller.synthesizing, false);
  assert.equal(controller.pauseOwner, "buffer");
  controller.error = "Ошибка субтитров";
  controller.acceptOffscreenStatus({ sessionId: "s", generation: 2, synthesisError: null });
  assert.equal(controller.error, "Ошибка субтитров");
});

test("late worker error does not clear the new synthesis operation", () => {
  const runtime = Object.create(OffscreenRuntime.prototype);
  const worker = {};
  Object.assign(runtime, { worker, workerReady: true, session: { sessionId: "s", generation: 2 }, synthesizing: true, synthesizingCue: { id: "new" } });
  runtime.onWorkerMessage(worker, { type: "ERROR", sessionId: "s", generation: 1, message: "old" });
  assert.equal(runtime.synthesizing, true);
  assert.equal(runtime.synthesizingCue.id, "new");
});

test("successful PCM clears the synthesis error and publishes actual ready state", async () => {
  const { PcmQueue } = await import("../src/audio/pcm-queue.js");
  const runtime = Object.create(OffscreenRuntime.prototype);
  const voiceId = normalizeSettings().voiceId;
  const cue = { id: "cue", start: 0, end: 1, text: "Привет", nextStart: 1, lengthScale: 1 };
  const queue = new PcmQueue({ limit: 5 }); queue.begin("s", 1);
  const events = [];
  Object.assign(runtime, { session: { sessionId: "s", generation: 1, voiceId, bufferLimit: 5 }, queue, synthesisError: { text: "Ошибка", id: 1 },
    synthesizing: true, synthesizingCue: cue, secondsPerSpeechUnit: new Map(), pendingIds: new Set([cue.id]),
    publish: type => events.push(type), updatePlayback() {}, pumpSynthesis() {} });
  runtime.receivePcm({ sessionId: "s", generation: 1, voiceId, cue, sampleRate: 22050, pcm: new Float32Array(100).buffer });
  assert.equal(runtime.synthesizing, false);
  assert.equal(runtime.synthesisError, null);
  assert.equal(queue.count, 1);
  assert.ok(events.includes("STATUS"));
});

test("interrupted and out-of-space Ukrainian downloads remove temporary files", async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const originalFetch = globalThis.fetch;
  const id = "uk_UA-ukrainian_tts-medium-tetiana";
  for (const failure of ["abort", "quota", "incomplete", "checksum"]) {
    const removed = [];
    let aborted = false;
    const directory = {
      removeEntry: async name => { removed.push(name); },
      getFileHandle: async () => ({
        createWritable: async () => {
          if (failure === "quota") throw Object.assign(new Error("full"), { name: "QuotaExceededError" });
          return { write: async () => {}, close: async () => {}, abort: async () => { aborted = true; } };
        },
        getFile: async () => ({
          size: failure === "checksum" ? VOICE_MODELS[id].sizeBytes : 1,
          arrayBuffer: async () => new ArrayBuffer(4)
        })
      })
    };
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
      storage: { getDirectory: async () => ({ getDirectoryHandle: async () => directory }) }
    } });
    globalThis.fetch = async () => ({
      ok: true, headers: { get: () => null },
      body: { getReader: () => ({
        read: async () => {
          if (failure === "abort") throw Object.assign(new Error("cancelled"), { name: "AbortError" });
          return { done: true };
        },
        cancel: async () => {}
      }) }
    });
    try {
      const runtime = Object.create(OffscreenRuntime.prototype);
      runtime.setModelState = () => {};
      runtime.readDataConsent = async () => ({ version: 1, acceptedAt: 1 });
      await assert.rejects(runtime.downloadModelFile(id));
      assert.ok(removed.includes(VOICE_MODELS[id].fileName + ".part"));
      if (failure === "abort") assert.equal(aborted, true);
    } finally {
      globalThis.fetch = originalFetch;
      if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
      else delete globalThis.navigator;
    }
  }
});

test("model downloads require current data consent before checking or fetching", async () => {
  const previousChrome = globalThis.chrome;
  const previousFetch = globalThis.fetch;
  globalThis.chrome = { runtime: { sendMessage: async message => {
    assert.deepEqual(message, { scope: "SubVoLocal", target: "background", type: "DATA_CONSENT_CHECK" });
    return { ok: true, consentToken: null };
  } } };
  let fetchCalls = 0;
  globalThis.fetch = async () => { fetchCalls += 1; throw new Error("network must stay untouched"); };
  const runtime = Object.create(OffscreenRuntime.prototype);
  Object.assign(runtime, {
    deletingModels: new Set(), downloadPromises: new Map(), downloadControllers: new Map(),
    modelStates: new Map(), publish() {},
    async checkStoredModel() { assert.fail("model storage must not be inspected before consent"); }
  });
  try {
    const result = await runtime.downloadModel("en_US-joe-medium");
    assert.equal(result.consentRequired, true);
    assert.equal(fetchCalls, 0);
    assert.equal(runtime.downloadPromises.size, 0);
    assert.equal(runtime.downloadControllers.size, 0);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = previousChrome;
  }
});

test("offscreen consent uses only runtime and a failed or malformed check blocks downloads", async () => {
  const previousChrome = globalThis.chrome;
  const previousFetch = globalThis.fetch;
  assert.doesNotMatch(source, /chrome\s*(?:\.\s*storage|\[\s*["']storage["']\s*\])/);
  let fetchCalls = 0;
  globalThis.fetch = async () => { fetchCalls += 1; assert.fail("failed consent checks must not reach the network"); };
  const runtime = Object.create(OffscreenRuntime.prototype);
  Object.assign(runtime, {
    deletingModels: new Set(), downloadPromises: new Map(), downloadControllers: new Map(),
    modelStates: new Map(), publish() {}, checkStoredModel() { assert.fail("consent check failed"); }
  });
  try {
    for (const response of [undefined, { ok: false, error: "storage failed" }, { ok: true },
      { ok: true, consentToken: { version: 0, acceptedAt: 1 } }, new Error("worker unavailable")]) {
      globalThis.chrome = { runtime: { sendMessage: async () => {
        if (response instanceof Error) throw response;
        return response;
      } } };
      await assert.rejects(runtime.downloadModel("en_US-joe-medium"), error => /Не удалось проверить согласие/.test(displayMessage(error.message)));
      assert.equal(runtime.getModelStateSync("en_US-joe-medium").status, "error");
      assert.equal(runtime.downloadPromises.size, 0);
      assert.equal(runtime.downloadControllers.size, 0);
    }
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = previousChrome;
  }
});

test("revoking consent cancels parallel model downloads, cleans only partial files and permits a fresh consent retry", async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const originalFetch = globalThis.fetch;
  const firstConsent = { version: 1, acceptedAt: 11 };
  const nextConsent = { version: 1, acceptedAt: 12 };
  let consent = firstConsent;
  const started = [];
  const removed = [];
  const writerAborts = [];
  let readersWaiting = 0;
  const directory = {
    removeEntry: async name => { removed.push(name); },
    getFileHandle: async name => ({
      createWritable: async () => ({ write: async () => {}, close: async () => {}, abort: async () => { writerAborts.push(name); } })
    })
  };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
    storage: { persisted: async () => true, getDirectory: async () => ({ getDirectoryHandle: async () => directory }) }
  } });
  globalThis.fetch = async (_url, options) => {
    started.push(options.signal);
    return {
      ok: true, headers: { get: () => null },
      body: { getReader: () => ({
        read: () => new Promise((_resolve, reject) => {
          readersWaiting += 1;
          options.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true });
        }),
        cancel: async () => {}
      }) }
    };
  };
  const runtime = Object.create(OffscreenRuntime.prototype);
  Object.assign(runtime, {
    deletingModels: new Set(), downloadPromises: new Map(), downloadControllers: new Map(),
    modelStates: new Map(), publish() {}, readDataConsent: async () => consent,
    checkStoredModel: async id => runtime.setModelState(id, { status: "not_loaded", loaded: 0, total: VOICE_MODELS[id].sizeBytes, percent: 0 })
  });
  const ids = ["en_US-joe-medium", "en_US-mike-medium"];
  const expectedToken = { version: firstConsent.version, acceptedAt: firstConsent.acceptedAt };
  try {
    const downloads = ids.map(id => runtime.downloadModel(id, expectedToken));
    while (readersWaiting < ids.length) await new Promise(resolve => setImmediate(resolve));
    assert.equal(started.length, 2);
    consent = null;
    const cancelled = await runtime.cancelModelDownloads(expectedToken);
    assert.equal(cancelled.cancelled, 2);
    const results = await Promise.all(downloads);
    assert.ok(results.every(result => result.cancelled === true));
    assert.ok(ids.every(id => runtime.getModelStateSync(id).status === "not_loaded"));
    assert.ok(ids.every(id => removed.includes(VOICE_MODELS[id].fileName + ".part")));
    assert.equal(writerAborts.length, 2);

    const readyId = "en_US-kristin-medium";
    runtime.setModelState(readyId, { status: "ready", loaded: VOICE_MODELS[readyId].sizeBytes, total: VOICE_MODELS[readyId].sizeBytes, percent: 100 });
    assert.equal(runtime.getModelStateSync(readyId).status, "ready");
    assert.equal((await runtime.deleteModel(readyId)).ok, true);
    assert.ok(removed.includes(VOICE_MODELS[readyId].fileName));

    consent = nextConsent;
    runtime.downloadModelFile = async (id, signal, token) => {
      assert.equal(signal.aborted, false);
      assert.deepEqual(token, { version: nextConsent.version, acceptedAt: nextConsent.acceptedAt });
      return runtime.setModelState(id, { status: "ready", loaded: VOICE_MODELS[id].sizeBytes, total: VOICE_MODELS[id].sizeBytes, percent: 100 });
    };
    const retry = await runtime.downloadModel(ids[0], { version: nextConsent.version, acceptedAt: nextConsent.acceptedAt });
    assert.equal(retry.status, "ready");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete globalThis.navigator;
  }
});

test("a download command carrying revoked consent cannot fetch after consent changes", async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const previousFetch = globalThis.fetch;
  const oldConsent = { version: 1, acceptedAt: 21 };
  const currentConsent = { version: 1, acceptedAt: 22 };
  let consent = oldConsent;
  let allowPersist;
  let persistStarted;
  const reachedPersist = new Promise(resolve => { persistStarted = resolve; });
  let fetchCalls = 0;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
    storage: { persisted: async () => false, persist: () => new Promise(resolve => { allowPersist = resolve; persistStarted(); }) }
  } });
  globalThis.fetch = async () => { fetchCalls += 1; throw new Error("revoked command reached network"); };
  const runtime = Object.create(OffscreenRuntime.prototype);
  Object.assign(runtime, {
    deletingModels: new Set(), downloadPromises: new Map(), downloadControllers: new Map(),
    modelStates: new Map(), publish() {}, readDataConsent: async () => consent,
    checkStoredModel: async id => runtime.setModelState(id, { status: "not_loaded", loaded: 0, total: VOICE_MODELS[id].sizeBytes, percent: 0 })
  });
  try {
    const pending = runtime.downloadModel("en_US-joe-medium", { version: oldConsent.version, acceptedAt: oldConsent.acceptedAt });
    await reachedPersist;
    consent = currentConsent;
    const cancellation = runtime.cancelModelDownloads({ version: oldConsent.version, acceptedAt: oldConsent.acceptedAt });
    allowPersist();
    await cancellation;
    const result = await pending;
    assert.equal(fetchCalls, 0);
    assert.equal(result.cancelled, true);
    assert.equal(runtime.getModelStateSync("en_US-joe-medium").status, "not_loaded");
  } finally {
    allowPersist?.();
    globalThis.fetch = previousFetch;
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete globalThis.navigator;
  }
});

test("revocation during the initial consent read settles as cancellation", async () => {
  const previousChrome = globalThis.chrome;
  const previousFetch = globalThis.fetch;
  let finishConsentRead;
  const consentRead = new Promise(resolve => { finishConsentRead = resolve; });
  let fetchCalls = 0;
  globalThis.chrome = { runtime: { sendMessage: async () => consentRead } };
  globalThis.fetch = async () => { fetchCalls += 1; throw new Error("download must stay blocked"); };
  const runtime = Object.create(OffscreenRuntime.prototype);
  Object.assign(runtime, {
    deletingModels: new Set(), downloadPromises: new Map(), downloadControllers: new Map(),
    modelStates: new Map(), publish() {}, checkStoredModel() { assert.fail("storage must not be checked"); }
  });
  try {
    const pending = runtime.downloadModel("en_US-joe-medium", { version: 1, acceptedAt: 41 });
    const cancellation = runtime.cancelModelDownloads({ version: 1, acceptedAt: 41 });
    finishConsentRead({ ok: true, consentToken: null });
    await cancellation;
    const result = await pending;
    assert.equal(result.cancelled, true);
    assert.equal(fetchCalls, 0);
    assert.equal(runtime.getModelStateSync("en_US-joe-medium").status, "not_loaded");
    assert.equal(runtime.downloadPromises.size, 0);
    assert.equal(runtime.downloadControllers.size, 0);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = previousChrome;
  }
});

test("a consented download still publishes progress, verifies SHA-256 and ends ready", async () => {
  const previousChrome = globalThis.chrome;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const originalFetch = globalThis.fetch;
  const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  const id = "en_US-joe-medium";
  const model = VOICE_MODELS[id];
  const consent = { version: 1, acceptedAt: 31 };
  let consentChecks = 0;
  globalThis.chrome = { runtime: { sendMessage: async message => {
    assert.equal(message.type, "DATA_CONSENT_CHECK");
    consentChecks += 1;
    return { ok: true, consentToken: consent };
  } } };
  const states = [];
  let moved = false;
  const directory = {
    removeEntry: async () => {},
    getFileHandle: async name => name === model.fileName + ".part" ? {
      createWritable: async () => ({ write: async () => {}, close: async () => {}, abort: async () => {} }),
      getFile: async () => ({ size: model.sizeBytes, arrayBuffer: async () => new Uint8Array([7, 8]).buffer }),
      move: async target => { assert.equal(target, model.fileName); moved = true; }
    } : { createWritable: async () => ({ write: async () => {}, close: async () => {}, abort: async () => {} }) }
  };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
    storage: { persisted: async () => true, getDirectory: async () => ({ getDirectoryHandle: async () => directory }) }
  } });
  globalThis.fetch = async (_url, options) => {
    assert.ok(options.signal instanceof AbortSignal);
    return {
      ok: true, headers: { get: () => String(model.sizeBytes) },
      body: { getReader: () => {
        let readCount = 0;
        return { read: async () => readCount++ === 0
          ? { done: false, value: new Uint8Array([1, 2, 3]) }
          : { done: true }, cancel: async () => {} };
      } }
    };
  };
  const digestBytes = Uint8Array.from(model.sha256.match(/../g), value => Number.parseInt(value, 16));
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: {
    subtle: { digest: async (_algorithm, bytes) => {
      assert.equal(bytes.byteLength, 2);
      return digestBytes.buffer;
    } }
  } });
  const runtime = Object.create(OffscreenRuntime.prototype);
  let workerStarts = 0, synthesisStarts = 0;
  Object.assign(runtime, {
    modelStates: new Map(), publish: (_type, payload) => states.push(payload.modelState),
    deletingModels: new Set(), downloadPromises: new Map(), downloadControllers: new Map(),
    checkStoredModel: async () => ({ status: "not_loaded" }),
    session: { enabled: true, voiceId: id, userPaused: false },
    ensureWorker: async voiceId => { assert.equal(voiceId, id); workerStarts += 1; },
    pumpSynthesis() { synthesisStarts += 1; }
  });
  try {
    const result = await runtime.downloadModel(id, {
      version: consent.version, acceptedAt: consent.acceptedAt
    });
    assert.equal(result.status, "ready");
    assert.equal(moved, true);
    assert.deepEqual(states.map(state => state.status), ["downloading", "downloading", "verifying", "ready"]);
    assert.equal(states[1].loaded, 3);
    assert.equal(states[2].percent, 100);
    assert.ok(consentChecks > 1);
    assert.equal(workerStarts, 1);
    assert.equal(synthesisStarts, 1);
  } finally {
    if (previousChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = previousChrome;
    globalThis.fetch = originalFetch;
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete globalThis.navigator;
    if (originalCrypto) Object.defineProperty(globalThis, "crypto", originalCrypto);
    else delete globalThis.crypto;
  }
});

test("Ukrainian voices keep independent download, deletion and state", async () => {
  const runtime = Object.create(OffscreenRuntime.prototype);
  const ids = ["lada", "mykyta", "tetiana"].map(name => "uk_UA-ukrainian_tts-medium-" + name);
  runtime.modelStates = new Map();
  runtime.deletingModels = new Set();
  runtime.downloadPromises = new Map();
  const published = [];
  runtime.publish = (_type, payload) => published.push(payload);
  runtime.setModelState(ids[0], { status: "ready", percent: 100 });
  assert.equal(runtime.getModelStateSync(ids[0]).status, "ready");
  assert.equal(runtime.getModelStateSync(ids[1]).status, "checking");
  assert.equal(published.length, 1);
  runtime.session = { enabled: true, voiceId: ids[0] };
  runtime.downloadPromises.set(ids[1], Promise.resolve());
  assert.equal((await runtime.deleteModel(ids[1])).ok, false);
  const removed = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
    storage: { getDirectory: async () => ({ getDirectoryHandle: async () => ({
      removeEntry: async name => { removed.push(name); }
    }) }) }
  } });
  try {
    assert.equal((await runtime.deleteModel(ids[2])).ok, true);
    assert.deepEqual(removed, ["uk_UA-ukrainian_tts-medium-tetiana.onnx", "uk_UA-ukrainian_tts-medium-tetiana.onnx.part"]);
    assert.equal(runtime.getModelStateSync(ids[0]).status, "ready");
    assert.equal(runtime.getModelStateSync(ids[2]).status, "not_loaded");
  } finally {
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else delete globalThis.navigator;
  }
});

test("starting one Ukrainian download does not start or mark the other speakers", async () => {
  const runtime = Object.create(OffscreenRuntime.prototype);
  const ids = ["lada", "mykyta", "tetiana"].map(name => "uk_UA-ukrainian_tts-medium-" + name);
  runtime.modelStates = new Map();
  runtime.deletingModels = new Set();
  runtime.downloadPromises = new Map();
  runtime.downloadControllers = new Map();
  runtime.publish = () => {};
  runtime.readDataConsent = async () => ({ version: 1, acceptedAt: 1 });
  runtime.checkStoredModel = async () => ({ status: "not_loaded" });
  const started = [];
  runtime.downloadModelFile = async id => {
    started.push(id);
    return runtime.setModelState(id, { status: "downloading" });
  };
  await runtime.downloadModel(ids[1]);
  assert.deepEqual(started, [ids[1]]);
  assert.equal(runtime.getModelStateSync(ids[1]).status, "downloading");
  assert.equal(runtime.getModelStateSync(ids[0]).status, "checking");
  assert.equal(runtime.getModelStateSync(ids[2]).status, "checking");
});
