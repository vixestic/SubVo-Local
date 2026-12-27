/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { build } from "esbuild";
import { hasSubtitleDataConsent, SUBTITLE_DATA_CONSENT_VERSION } from "../src/shared/data-consent.js";

test("only a current, explicitly stored consent record unlocks subtitle data", () => {
  assert.equal(hasSubtitleDataConsent(undefined), false);
  assert.equal(hasSubtitleDataConsent({ version: SUBTITLE_DATA_CONSENT_VERSION }), false);
  assert.equal(hasSubtitleDataConsent({ version: 0, acceptedAt: 1 }), false);
  assert.equal(hasSubtitleDataConsent({ version: SUBTITLE_DATA_CONSENT_VERSION, acceptedAt: 123 }), true);
});

test("consent dialog requires a checked box and has explicit refusal and privacy access", async () => {
  const html = await readFile("popup/popup.html", "utf8").then(html => html.replace(/<span data-i18n="[^"]+">([^<]*)<\/span>/g, "$1"));
  const js = await readFile("popup/popup.js", "utf8");
  assert.match(html, /id="data-consent-checkbox" type="checkbox"\s*\/>/);
  assert.match(html, /id="data-consent-continue"[^>]*disabled/);
  assert.match(html, /id="data-consent-refuse"[^>]*>Отказаться/);
  assert.match(html, /id="data-consent-privacy"/);
  assert.match(js, /if \(!ui\.dataConsentCheckbox\.checked \|\| dataConsentGranted\) return/);
  assert.match(js, /ui\.dataConsentDialog\.close\(\)/);
  assert.match(js, /pendingConsentFilePicker/);
  assert.match(js, /await consentWritePromise/);
  const fileChange = js.slice(js.indexOf('ui.subtitleFileInput.addEventListener("change"'), js.indexOf('for (const control of [ui.buffer'));
  assert.ok(fileChange.indexOf("if (!dataConsentGranted)") < fileChange.indexOf("await file.text()"));
  const closeHandler = js.slice(js.indexOf('ui.dataConsentClose.addEventListener'), js.indexOf('ui.dataConsentRefuse.addEventListener'));
  const cancelHandler = js.slice(js.indexOf('ui.dataConsentDialog.addEventListener("cancel"'), js.indexOf('ui.dataConsentRefuse.addEventListener'));
  const refuseHandler = js.slice(js.indexOf('ui.dataConsentRefuse.addEventListener'), js.indexOf('ui.dataConsentOpen.addEventListener'));
  assert.doesNotMatch(closeHandler + refuseHandler, /storage\.local\.set/);
  assert.doesNotMatch(cancelHandler, /storage\.local\.set/);
  assert.match(js, /function dismissDataConsent\(\)[\s\S]*?notify\("warning", SUBTITLE_DATA_CONSENT_MESSAGE\)/);
  assert.match(closeHandler, /dismissDataConsent/);
  assert.match(cancelHandler, /preventDefault\(\)[\s\S]*dismissDataConsent/);
  assert.match(refuseHandler, /dismissDataConsent/);
  assert.match(js, /dataConsentGranted && operations\.setContext\(videoContext\)/);
});

test("YouTube bridge forwards and reads timedtext only while consent is enabled", async () => {
  const bridge = await readFile("src/content/page-bridge.js", "utf8");
  const content = await readFile("src/content/youtube-content.js", "utf8");
  assert.match(bridge, /let consentEnabled = false/);
  assert.match(bridge, /if \(!consentEnabled\) return Reflect\.apply\(originalFetch/);
  assert.match(bridge, /consentEnabled \? timedTextInfo/);
  assert.match(bridge, /data\.type !== "BRIDGE_CONSENT"/);
  assert.match(content, /if \(!this\.dataConsent \|\| !videoId\) return/);
  assert.match(content, /if \(!this\.dataConsent\) return/);
});

test("first consent does not restore a previous voice intent automatically", async () => {
  const content = await readFile("src/content/youtube-content.js", "utf8");
  assert.match(content, /acceptDataConsent\(\{ restoreVoice = false \} = \{\}\)[\s\S]{0,180}this\.consentPreviouslyGranted = restoreVoice/);
  assert.match(content, /if \(id && !this\.enabled && \(this\.restoreVoiceAfterConsent \|\| this\.consentPreviouslyGranted\)\)/);
  assert.doesNotMatch(content, /if \(this\.dataConsent\) this\.consentPreviouslyGranted = true/);
});

test("re-consent clears the stale refusal error and the bridge schedules only a user-triggered reload hint", async () => {
  const content = await readFile("src/content/youtube-content.js", "utf8");
  const worker = await readFile("src/background/service-worker.js", "utf8");
  assert.match(content, /this\.dataConsent = true;\s*if \(this\.error === SUBTITLE_DATA_CONSENT_MESSAGE\) this\.error = ""/);
  assert.match(content, /type === "BRIDGE_READY"[\s\S]*?this\.checkCaptionButton\(\);\s*this\.scheduleYouTubeReloadHint\(\)/);
  assert.match(content, /reloadYouTubeRequired: this\.reloadYouTubeRequired/);
  assert.match(worker, /message\.type === "RELOAD_YOUTUBE_PAGE"[\s\S]*?state\?\.reloadYouTubeRequired !== true[\s\S]*?chrome\.tabs\.reload\(tab\.id\)/);
  assert.match(worker, /state\?\.videoId !== expectedVideoId/);
});

test("legacy local session cleanup does not read saved subtitle records before consent", async () => {
  const worker = await readFile("src/background/service-worker.js", "utf8");
  assert.match(worker, /async function clearFallbackSessionState\(\) \{\s*if \(hasEphemeralSessionStorage\) return;\s*if \(!await hasDataConsent\(\)\) return;\s*const values = await chrome\.storage\.local\.get\(null\)/);
});

test("page bridge does not clone or read a YouTube response until the consent message arrives", async () => {
  const bundle = await build({ entryPoints: ["src/content/page-bridge.js"], bundle: true, write: false, format: "iife", platform: "browser" });
  const listeners = new Map();
  const messages = [];
  let cloneCount = 0;
  const text = "{\"events\":[]}";
  const response = {
    status: 200,
    ok: true,
    headers: { get: name => name === "Content-Length" ? String(new TextEncoder().encode(text).length) : "application/json" },
    clone() {
      cloneCount += 1;
      let read = false;
      return { status: 200, headers: this.headers, body: { getReader: () => ({
        async read() { if (read) return { done: true }; read = true; return { done: false, value: new TextEncoder().encode(text) }; },
        async cancel() {}
      }) } };
    }
  };
  const window = {
    fetch: async () => response,
    addEventListener(type, listener) { listeners.set(type, [...(listeners.get(type) ?? []), listener]); },
    postMessage(message) { messages.push(message); }
  };
  class FakeXhr {
    open() {}
    send() {}
    addEventListener() {}
  }
  const location = { href: "https://www.youtube.com/watch?v=v1", origin: "https://www.youtube.com" };
  vm.runInNewContext(bundle.outputFiles[0].text, {
    window, location, URL, XMLHttpRequest: FakeXhr, TextEncoder, TextDecoder, Uint8Array,
    Promise, Reflect, Number, String, Object, Boolean, RegExp, Array
  });
  const url = "https://www.youtube.com/api/timedtext?v=v1&lang=en&fmt=json3";
  await window.fetch(url);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cloneCount, 0);
  assert.equal(messages.some(message => message.type === "TIMED_TEXT"), false);
  const dispatch = data => { for (const listener of listeners.get("message") ?? []) listener({ source: window, origin: location.origin, data }); };
  dispatch({
    channel: "subvo-local.caption-bridge.v1", marker: "subvo-local", type: "BRIDGE_CONSENT", consentVersion: SUBTITLE_DATA_CONSENT_VERSION
  });
  await window.fetch(url);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cloneCount, 1);
  assert.equal(messages.some(message => message.type === "TIMED_TEXT" && message.payload === text), true);
  dispatch({ channel: "subvo-local.caption-bridge.v1", marker: "subvo-local", type: "BRIDGE_REVOKE" });
  await window.fetch(url);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cloneCount, 1);
});

test("privacy policy describes consent, local processing, model downloads and temporary file storage", async () => {
  const privacy = await readFile("PRIVACY.md", "utf8");
  for (const text of ["До первого чтения", "SRT/VTT", "локально", "Hugging Face", "chrome.storage.session", "отозвать"]) {
    assert.ok(privacy.toLowerCase().includes(text.toLowerCase()), text);
  }
});
