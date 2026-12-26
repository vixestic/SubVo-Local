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
import { normalizeSettings } from "../src/shared/protocol.js";
import { serializeSubtitles } from "../src/export/subtitles.js";

// Run the actual popup listeners with a minimal DOM. Capture the download
// after serialization, without writing a file or opening a browser.
async function openPopup(sendMessage) {
  const { outputFiles } = await build({ entryPoints: ["popup/popup.js"], bundle: true, write: false, format: "iife" });
  const elements = new Map();
  const downloads = [];
  function element(tag) {
    return {
      checked: false, value: "", textContent: "", dataset: {}, style: { setProperty() {} },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      addEventListener(type, fn) { this[type] = fn; },
      append() {}, remove() {}, setAttribute() {}, removeAttribute() {}, querySelector() {}, querySelectorAll: () => [],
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
    chrome: { runtime: {
      sendMessage,
      getManifest: () => ({ version: "1.0.0" }),
      getURL: path => `chrome-extension://test/${path}`
    }, storage: {
      local: { get: async () => ({ subtitleExportFormat: "srt" }), set: async () => {} }, onChanged: { addListener() {} }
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
  return download;
}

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
  const previousChrome = globalThis.chrome;
  globalThis.chrome = {
    runtime: { getURL: path => "chrome-extension://test/" + path,
      onMessage: { addListener: fn => { listener = fn; } } },
    storage: { session: {} },
    tabs: {
      query: async () => [{ id: 7, url: "https://www.youtube.com/watch?v=test" }],
      sendMessage: async (id, message) => {
        assert.equal(id, 7);
        assert.equal(message.target, "content");
        return controller.onExtensionMessage(message);
      },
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
  } finally {
    globalThis.chrome = previousChrome;
  }
});
