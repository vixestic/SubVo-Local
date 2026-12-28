/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { SubtitleSources } from "../src/content/subtitle-sources.js";
import { parseCaptions } from "../src/parser/captions.js";
import { segmentCues } from "../src/parser/segmenter.js";
import { DEFAULT_VOICE_ID, normalizeSettings, VOICE_MODELS } from "../src/shared/protocol.js";
import { shortVoiceModelName } from "../src/popup/model-menu.js";
import { serializeSubtitles } from "../src/export/subtitles.js";

// Run the actual popup listeners with a minimal DOM. Capture the download
// after serialization, without writing a file or opening a browser.
async function openPopup(sendMessage, { sessionStorageAvailable = false, consentRecord = { version: 1, acceptedAt: 1 }, browserLanguage = "ru-RU" } = {}) {
  const { outputFiles } = await build({ entryPoints: ["popup/popup.js"], bundle: true, write: false, format: "iife" });
  const elements = new Map();
  const downloads = [];
  const storageWrites = [];
  const storageChangeListeners = [];
  let storedConsent = consentRecord;
  function element(tag) {
    return {
      checked: false, value: "", textContent: "", dataset: {}, children: [], style: { setProperty() {} },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      addEventListener(type, fn) { this[type] = fn; },
      append(...children) { this.children.push(...children); }, remove() {}, setAttribute() {}, removeAttribute() {}, querySelector() {}, querySelectorAll: () => [], contains: () => false, focus() {},
      closest() { return null; },
      getBoundingClientRect() { return { left: 0, right: 160, top: 0, bottom: 32, width: 160, height: 32 }; },
      showModal() { this.open = true; }, close() { this.open = false; },
      click() { if (tag === "a") downloads.push(this.href); }
    };
  }
  const get = id => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  const Observer = class { observe() {} };
  runInNewContext(outputFiles[0].text, {
    document: { ...element(), getElementById: get, documentElement: element(), body: element(),
      createElement: element, createElementNS: element },
    window: element(), matchMedia: element, ResizeObserver: Observer, MutationObserver: Observer,
    requestAnimationFrame() {}, setTimeout() {}, clearTimeout() {}, Blob, URL: { createObjectURL: blob => blob },
    chrome: { i18n: { getUILanguage: () => browserLanguage }, runtime: {
      sendMessage,
      getManifest: () => ({ version: "1.0.0" }),
      getURL: path => `chrome-extension://test/${path}`
    }, storage: {
      session: sessionStorageAvailable ? {} : null,
      local: {
        get: async () => ({ subtitleExportFormat: "srt", subtitleDataConsent: storedConsent }),
        set: async values => {
          storageWrites.push(values);
          if (Object.hasOwn(values, "subtitleDataConsent")) storedConsent = values.subtitleDataConsent;
        }
      },
      onChanged: { addListener(listener) { storageChangeListeners.push(listener); } }
    } }
  });
  await new Promise(resolve => setImmediate(resolve));
  const download = async (normalize, original) => {
    get("export-subtitles").click();
    assert.equal(get("export-dialog").open, true);
    get("export-original-cues").checked = false;
    get("export-original-cues").change();
    assert.equal(get("export-normalize").disabled, false);
    get("export-normalize").checked = normalize;
    get("export-original-cues").checked = original;
    get("export-original-cues").change();
    assert.equal(get("export-normalize").disabled, original);
    assert.equal(get("export-normalize").checked, normalize && !original);
    await get("export-download").click();
    assert.equal(downloads.length, 1, get("export-dialog-error").textContent);
    return downloads.pop().text();
  };
  download.cancelUpload = () => get("subtitle-file-input").change();
  download.get = get;
  download.notifyStorageChange = (changes) => storageChangeListeners.forEach(listener => listener(changes, sessionStorageAvailable ? "session" : "local"));
  download.consent = () => storedConsent;
  download.storageWrites = storageWrites;
  return download;
}

test("switching the real popup language keeps an active voice session and writes only uiLanguage", async () => {
  const messages = [];
  const consent = { version: 1, acceptedAt: 19 };
  const page = { videoId: "same-video", sessionId: "same-session", generation: 3, videoFound: true,
    videoTitle: "Untranslated user title", source: "youtube", trackFound: true, trackPending: false,
    enabled: true, voiceId: DEFAULT_VOICE_ID, cueCount: 10, queueCount: 2, queueLimit: 5 };
  const original = structuredClone(page);
  const popup = await openPopup(async message => {
    messages.push(message.type);
    if (message.type === "GET_STATUS") return { ok: true, state: page,
      modelState: { status: "ready", voiceId: DEFAULT_VOICE_ID },
      modelStates: Object.fromEntries(Object.keys(VOICE_MODELS).map(id => [id, { status: "ready", voiceId: id }])) };
    if (message.type === "GET_MODEL_STATE") return { status: "ready", voiceId: message.payload.voiceId };
    return { ok: true };
  }, { consentRecord: consent });
  const selectedName = popup.get("voice-selected-name").textContent;
  const writesBefore = popup.storageWrites.length;
  const messagesBefore = messages.length;
  assert.equal(popup.get("toggle-label").textContent, "Включена");
  popup.get("ui-language-menu").children[2].click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(popup.get("toggle-label").textContent, "On");
  assert.equal(popup.get("buffer-value").textContent, "2 of 5");
  assert.equal(popup.get("voice-selected-name").textContent, selectedName);
  assert.equal(popup.get("video-title-text").textContent, page.videoTitle);
  assert.equal(popup.consent(), consent);
  assert.deepEqual(page, original);
  assert.deepEqual(messages.slice(messagesBefore), []);
  assert.deepEqual(popup.storageWrites.slice(writesBefore).map(value => Object.keys(value)), [["uiLanguage"]]);
  assert.equal(popup.storageWrites.at(-1).uiLanguage, "en");
});

test("the reload hint is shown only as an explicit user action", async () => {
  const messages = [];
  const popup = await openPopup(async (message) => {
    messages.push(message.type);
    if (message.type === "GET_STATUS") return {
      ok: true,
      state: {
        videoFound: true, videoId: "video-1", source: "youtube", bridgeReady: true,
        subtitlesVisible: true, trackFound: false, trackPending: false, reloadYouTubeRequired: true
      },
      modelState: { status: "ready", voiceId: "ru-RU-igm3804-medium" },
      modelStates: {}
    };
    return { ok: true };
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(popup.get("status-action").hidden, false);
  assert.equal(messages.includes("RELOAD_YOUTUBE_PAGE"), false);
  await popup.get("status-action").click();
  assert.equal(messages.includes("RELOAD_YOUTUBE_PAGE"), true);
});

test("voice menu shows in-flight download progress and verification without allowing a duplicate download", async () => {
  const modelIds = Object.keys(VOICE_MODELS);
  const voiceId = modelIds.find((id) => id !== DEFAULT_VOICE_ID);
  const modelStates = Object.fromEntries(modelIds.map((id) => [id, { status: "not_loaded", voiceId: id }]));
  let resolveDownload;
  let downloadCalls = 0;
  const popup = await openPopup(async (message) => {
    if (message.type === "GET_STATUS") return {
      ok: true, state: { videoFound: true, videoId: "video-1", enabled: false },
      modelState: modelStates[DEFAULT_VOICE_ID], modelStates: { ...modelStates }
    };
    if (message.type === "GET_MODEL_STATE") return modelStates[message.payload.voiceId];
    if (message.type === "MODEL_DOWNLOAD") {
      downloadCalls += 1;
      return new Promise((resolve) => { resolveDownload = resolve; });
    }
    return { ok: true };
  }, { sessionStorageAvailable: true });
  const flush = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  };
  await flush();
  popup.get("voice-menu-toggle").click();
  await flush();
  const expectedName = shortVoiceModelName(VOICE_MODELS[voiceId]);
  const row = popup.get("voice-menu").children.find((child) =>
    child.children[0]?.children[1]?.textContent === expectedName);
  assert.ok(row, `voice menu row found for ${voiceId}`);
  const detail = row.children[1].children[0];
  const action = row.children[1].children[1];
  assert.equal(action.textContent, "Загрузить");

  action.click({ stopPropagation() {} });
  await flush();
  assert.equal(downloadCalls, 1);
  assert.equal(action.disabled, true);

  popup.notifyStorageChange({ [`modelState-${voiceId}`]: { newValue: {
    voiceId, status: "downloading", loaded: 25, total: 100, percent: 25
  } } });
  await flush();
  assert.equal(row.dataset.kind, "downloading");
  assert.match(detail.textContent, /25%/);
  assert.equal(action.disabled, true);
  action.click({ stopPropagation() {} });
  assert.equal(downloadCalls, 1);

  popup.notifyStorageChange({ [`modelState-${voiceId}`]: { newValue: {
    voiceId, status: "verifying", loaded: 100, total: 100, percent: 100
  } } });
  await flush();
  assert.equal(row.dataset.kind, "verifying");
  assert.match(detail.textContent, /^Проверка/);
  modelStates[voiceId] = { voiceId, status: "ready", loaded: 100, total: 100, percent: 100 };
  resolveDownload(modelStates[voiceId]);
  await flush();
  await flush();
  assert.equal(row.dataset.kind, "ready");
  assert.equal(action.textContent, "Удалить");
});

test("the voice download button opens consent, acceptance does not start a download, and a second click does", async () => {
  const modelIds = Object.keys(VOICE_MODELS);
  const voiceId = modelIds.find(id => id !== DEFAULT_VOICE_ID);
  const modelStates = Object.fromEntries(modelIds.map(id => [id, { voiceId: id, status: "not_loaded" }]));
  let downloadCalls = 0;
  const popup = await openPopup(async message => {
    if (message.type === "GET_STATUS") return {
      ok: true, state: { videoFound: true, videoId: "video-1", enabled: false },
      modelState: modelStates[DEFAULT_VOICE_ID], modelStates: { ...modelStates }
    };
    if (message.type === "GET_MODEL_STATE") return modelStates[message.payload.voiceId];
    if (message.type === "MODEL_DOWNLOAD") {
      downloadCalls += 1;
      modelStates[voiceId] = { voiceId, status: "ready", loaded: VOICE_MODELS[voiceId].sizeBytes, total: VOICE_MODELS[voiceId].sizeBytes, percent: 100 };
      return modelStates[voiceId];
    }
    return { ok: true };
  }, { sessionStorageAvailable: true, consentRecord: null });
  const flush = async () => {
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
  };
  await flush();
  popup.get("voice-menu-toggle").click();
  await flush();
  const row = popup.get("voice-menu").children.find(child =>
    child.children[0]?.children[1]?.textContent === shortVoiceModelName(VOICE_MODELS[voiceId]));
  assert.ok(row);
  row.children[1].children[1].click({ stopPropagation() {} });
  assert.equal(popup.get("data-consent-dialog").open, true);
  assert.equal(downloadCalls, 0);

  popup.get("data-consent-checkbox").checked = true;
  popup.get("data-consent-continue").click();
  await flush();
  assert.equal(popup.consent()?.version, 1);
  assert.equal(downloadCalls, 0);

  row.children[1].children[1].click({ stopPropagation() {} });
  await flush();
  assert.equal(downloadCalls, 1);
  assert.equal(row.children[1].children[1].textContent, "Удалить");
});

test("canceling the file picker sends no import or source change", async () => {
  const messages = [];
  const popup = await openPopup(async message => { messages.push(message.type); return { ok: true }; });
  const before = messages.length;
  await popup.cancelUpload();
  assert.deepEqual(messages.slice(before), []);
});

test("popup export options pass through the worker to both real content sources", async () => {
  const content = (await readFile(new URL("../src/content/youtube-content.js", import.meta.url), "utf8"))
    .replace("const controller = new YouTubeController();", "export { YouTubeController };");
  const bundle = await build({ stdin: { contents: content, resolveDir: resolve("src/content") },
    bundle: true, write: false, format: "esm", platform: "node" });
  const { YouTubeController } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
YouTubeController.prototype.dataConsent = true;
  const srt = [
    "00:37:22,240 --> 00:37:22,680\nОгонь,",
    "00:37:22,690 --> 00:37:23,020\nвода,",
    "00:37:23,040 --> 00:37:23,580\nзасада,",
    "00:37:23,590 --> 00:37:24,210\nперехват."
  ].map((block, i) => (i + 1) + "\n" + block).join("\n\n");
  const cues = parseCaptions(srt, "srt");
  const sourceCues = parseCaptions(srt, "srt", { retainSourceText: true });
  const phrases = segmentCues(cues);
  const controller = Object.create(YouTubeController.prototype);
  Object.assign(controller, {
    settings: normalizeSettings(), youtubeCues: cues, phrases,
    sourceCuesByKey: new Map(sourceCues.map((cue, i) => [i, cue])),
    subtitleSources: { active: "youtube", file: { cues, phrases, sourceCues } },
    snapshot: () => ({ trackFound: true, videoTitle: "Test", trackLabel: "Track" })
  });
  let listener;
  const reloadCalls = [];
  const previousChrome = globalThis.chrome;
  globalThis.chrome = {
    runtime: { getURL: path => "chrome-extension://test/" + path,
      onMessage: { addListener: fn => { listener = fn; } } },
    storage: { session: {}, local: { async get(key) { return key === "subtitleDataConsent" ? { subtitleDataConsent: { version: 1, acceptedAt: 1 } } : {}; } } },
    tabs: {
      query: async () => [{ id: 7, url: "https://www.youtube.com/watch?v=test" }],
      sendMessage: async (id, message) => {
        assert.equal(id, 7);
        assert.equal(message.target, "content");
        return controller.onExtensionMessage(message);
      },
      reload: async (id) => { reloadCalls.push(id); },
      onRemoved: { addListener() {} }
    }
  };
  try {
    await import("../src/background/service-worker.js");
    const sendMessage = message => new Promise(resolve => {
      const accepted = listener(message, { url: "chrome-extension://test/popup/popup.html" }, resolve);
      assert.equal(accepted, true);
    });
    const popupSend = payload => sendMessage({
      scope: "SubVoLocal", target: "background", type: "EXPORT_SUBTITLES", payload
    });
    const sendPopupType = (type, payload = {}) => sendMessage({
      scope: "SubVoLocal", target: "background", type, payload
    });
    for (const source of ["youtube", "file"]) {
      controller.activeSource = source;
      const normalized = await popupSend({ normalize: true, includeTimestamps: true });
      assert.equal(normalized.ok, true);
      assert.deepEqual(normalized.cues, [{ start: 2242.24, end: 2244.21, text: "Огонь, вода, засада, перехват." }]);
      assert.match(serializeSubtitles({ ...normalized, format: "srt" }).content, /00:37:22,240 --> 00:37:24,210/);
      const ordinary = await popupSend({ normalize: false });
      assert.equal(ordinary.cues.length, 4);
      const original = await popupSend({ normalize: true, originalCues: true });
      assert.equal(original.cues.length, 4);
      assert.equal(original.cues[0].text, "Огонь,");
    }

    Object.assign(controller, {
      subtitleSources: new SubtitleSources(), videoId: "test", videoMetadataId: "test",
      video: { currentTime: 0, readyState: 4, duration: 100 }, syncPage() {}, pushState() {}, makeId: () => "file",
      latestTimedTextRequestId: 1, pendingTrackKey: "yt", trackPending: true,
      pendingTrackCues: new Map(), pendingTrackSourceCues: new Map()
    });
    const yt = ["Привет василий. Хочу", "уйти. Мне всё надоело", "Пойдём домой."];
    // Multi-word fragments isolate the ordinary gap rule from single-word transfers.
    const gapCues = [
      { start: 20, end: 21, text: "Мы вышли" },
      { start: 21.29, end: 22, text: "из дома" },
      { start: 22.30, end: 23, text: "ранним утром" },
      { start: 23.31, end: 24, text: "и пошли дальше." }
    ];
    controller.acceptCaptions({ requestId: 1, trackKey: "yt", format: "json3", payload: JSON.stringify({
      events: [
        ...yt.map((utf8, i) => ({ tStartMs: 10000 + 2500 * i, dDurationMs: 2000, segs: [{ utf8 }] })),
        ...gapCues.map(({ start, end, text }) => ({
          tStartMs: Math.round(start * 1000), dDurationMs: Math.round((end - start) * 1000), segs: [{ utf8: text }]
        }))
      ]
    }) });
    const download = await openPopup(message => message.type === "GET_STATUS"
      ? Promise.resolve({ state: controller.snapshot() })
      : sendMessage(message));
    for (const format of ["youtube", "srt", "vtt"]) {
      controller.activeSource = "youtube";
      if (format !== "youtube") {
        const input = serializeSubtitles({ format, cues: [
          { start: 1, end: 2, text: "<i>Где</i> [шум]" },
          { start: 2.5, end: 3, text: "я нахожусь?" },
          { start: 4, end: 5, text: format.toUpperCase() + "." },
          ...gapCues
        ] }).content;
        const imported = await controller.importSubtitleFile({ filename: "input." + format, videoId: "test", text: input }, { restoring: true });
        assert.ok(imported.ok, imported.error);
        controller.activeSource = "file";
      }
      const expected = format === "youtube"
        ? ["Привет василий.", "Хочу уйти.", "Мне всё надоело", "Пойдём домой."]
        : ["Где я нахожусь?", format.toUpperCase() + "."];
      expected.push("Мы вышли из дома ранним утром", "и пошли дальше.");
      controller.settings = normalizeSettings({ normalizeSubtitles: false });
      const normalized = await download(true, false);
      assert.deepEqual(parseCaptions(normalized, "srt").map(c => c.text), expected);
      assert.equal(controller.settings.normalizeSubtitles, false);
      controller.settings = normalizeSettings({ normalizeSubtitles: true });
      const speech = controller.playbackPhrases;
      assert.deepEqual(speech.map(c => c.text), expected);
      assert.deepEqual(speech.slice(-2).map(c => [c.start, c.end]), [[20, 23], [23.31, 24]]);
      assert.equal(normalized, serializeSubtitles({ format: "srt", cues: speech }).content);
      const ordinary = await download(false, false);
      assert.equal(ordinary, serializeSubtitles({ format: "srt", cues: controller.sourcePhrases }).content);
      const original = await download(true, true);
      const originalTexts = format === "youtube" ? yt : ["<i>Где</i> [шум]", "я нахожусь?", format.toUpperCase() + "."];
      assert.deepEqual(parseCaptions(original, "srt", { retainSourceText: true }).map(c => c.rawText),
        [...originalTexts, ...gapCues.map(c => c.text)]);
      assert.equal(controller.playbackPhrases, speech);
    }

    const reloadState = {
      dataConsentGranted: true, videoFound: true, videoId: "test", source: "youtube",
      bridgeReady: true, subtitlesVisible: true, trackFound: false, trackPending: false,
      reloadYouTubeRequired: true
    };
    controller.snapshot = () => reloadState;
    assert.equal(reloadCalls.length, 0);
    assert.equal((await sendPopupType("RELOAD_YOUTUBE_PAGE")).ok, true);
    assert.deepEqual(reloadCalls, [7]);
    controller.snapshot = () => ({ ...reloadState, subtitlesVisible: false });
    const refusedReload = await sendPopupType("RELOAD_YOUTUBE_PAGE");
    assert.equal(refusedReload.ok, false);
    assert.deepEqual(reloadCalls, [7]);
  } finally {
    globalThis.chrome = previousChrome;
  }
});
