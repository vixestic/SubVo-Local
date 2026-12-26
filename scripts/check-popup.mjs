/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
// Browser checks of the real popup bundle with an isolated, synthetic Chrome API.
// No YouTube requests, user profile, voice model, or real subtitles are involved.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { access, readFile, writeFile, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { resolve, join, dirname, sep } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const artifacts = resolve(root, ".scratch/popup-review");
await mkdir(artifacts, { recursive: true });
const candidates = [process.env.BROWSER_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].filter(Boolean);
let browserPath;
for (const path of candidates) { try { await access(path); browserPath = path; break; } catch {} }
if (!browserPath) throw new Error("Set BROWSER_PATH to an installed Chromium browser.");
const profile = await mkdtemp(join(tmpdir(), "subvo-popup-check-"));
const downloads = join(profile, "downloads");
await mkdir(downloads);
const server = createServer(async (request, response) => {
  const name = new URL(request.url, "http://localhost").pathname;
  if (!/^\/popup\.(html|css|js)$/.test(name) && name !== "/assets/icons/settings.svg") { response.writeHead(404).end(); return; }
  try {
    const mime = name.endsWith("html") ? "text/html" : name.endsWith("css") ? "text/css" : name.endsWith("svg") ? "image/svg+xml" : "text/javascript";
    response.writeHead(200, { "Content-Type": mime + "; charset=utf-8", "Cache-Control": "no-store" });
    response.end(await readFile(join(root, "dist/extension", name.slice(1))));
  } catch { response.writeHead(500).end(); }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const child = spawn(browserPath, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--disable-background-networking", "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"],
{ windowsHide: true, stdio: "ignore" });
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const checks = [];
const errors = [];
let socket;
try {
  let port;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { port = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]; break; } catch { await delay(100); }
  }
  assert.ok(port, "Chromium debugging port became available");
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (process.env.POPUP_CHECK_TRACE) console.log("CDP received", message.id ?? message.method);
    if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails);
    if (!message.id) return;
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    clearTimeout(entry.timer);
    message.error ? entry.reject(new Error(JSON.stringify(message.error))) : entry.resolve(message.result);
  };
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("CDP timeout: " + method)); }, 10000);
    pending.set(id, { resolve, reject, timer });
    if (process.env.POPUP_CHECK_TRACE) console.log("CDP sending", id, method);
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const until = async (expression) => {
    for (let attempt = 0; attempt < 60; attempt++) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error("UI timeout: " + expression);
  };
  const check = async (name, expression) => { assert.ok(await evaluate(expression), name); checks.push(name); };
  const capture = async (name) => {
    await evaluate("document.fonts.ready");
    const height = await evaluate("Math.ceil(document.querySelector('.popup-shell').getBoundingClientRect().bottom)");
    const { data } = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: 390, height, scale: 1 } });
    await writeFile(join(artifacts, name + ".png"), Buffer.from(data, "base64"));
  };
  await call("Browser.getVersion");
  await call("Runtime.enable");
  await call("Page.enable");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 600, deviceScaleFactor: 2, mobile: false });
  await call("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: `
    const listeners = [];
    window.fixture = {
      settings: { voiceId: 'ru_RU-igm3804-medium', bufferSize: 5, duckingEnabled: true, duckLevel: 15, speechVolume: 100, autoSpeedEnabled: true },
      state: { videoFound: true, videoTitle: 'Проверка интерфейса — тестовые данные', trackFound: true,
        trackLabel: 'Русский', subtitlesFound: true, subtitlesVisible: true, bridgeReady: true,
        cueCount: 247, queueCount: 3, queueLimit: 5, enabled: true, speaking: true },
      modelState: { voiceId: 'ru_RU-igm3804-medium', status: 'ready' }, messages: [], exportFailure: '', previewFailure: '', previewDeferred: false, previewResolve: null
    };
    window.emitFixture = () => listeners.forEach(fn => fn({'tabState-1': {newValue: fixture.state}}, 'session'));
    window.chrome = {
      runtime: { sendMessage: async (message) => {
        fixture.messages.push(message);
        if (message.type === 'GET_STATUS') return structuredClone({state: fixture.state, modelState: fixture.modelState});
        if (message.type === 'CONTROL') fixture.state.enabled = message.payload.action === 'enable';
        if (message.type === 'SELECT_SUBTITLE_SOURCE') {
          fixture.state.source = message.payload.source;
          if (message.payload.source === 'file') {
            fixture.state.trackLabel = fixture.state.fileName;
            fixture.state.cueCount = 2;
          } else {
            fixture.state.trackLabel = 'English → Russian';
            fixture.state.cueCount = 247;
          }
          fixture.state.trackFound = true;
          return {ok: true, state: structuredClone(fixture.state)};
        }
        if (message.type === 'MODEL_DOWNLOAD') {
          fixture.modelState = { voiceId: message.payload.voiceId, status: 'downloading', loaded: 0, percent: 0 };
          return fixture.modelState;
        }
        if (message.type === 'VOICE_PREVIEW') {
          if (fixture.previewDeferred) return await new Promise(resolve => { fixture.previewResolve = resolve; });
          return fixture.previewFailure ? {ok: false, error: fixture.previewFailure} : {ok: true};
        }
        if (message.type === 'EXPORT_SUBTITLES') return fixture.exportFailure ? {ok: false, error: fixture.exportFailure}
          : {ok: true, videoTitle: fixture.state.videoTitle, trackLabel: fixture.state.trackLabel,
             cues: [{start: 1, end: 3, text: 'Проверка экспорта.'}]};
        return {ok: true, state: structuredClone(fixture.state)};
      } },
      storage: { session: {}, onChanged: {addListener: fn => listeners.push(fn)}, local: {
        get: async () => ({settings: structuredClone(fixture.settings)}),
        set: async ({settings}) => { fixture.settings = structuredClone(settings);
          listeners.forEach(fn => fn({settings: {newValue: settings}}, 'local')); }
      } }
    };
  ` });
  await call("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/popup.html` });
  await until("document.querySelector('#model-badge')?.textContent === 'Модель готова'");
  await evaluate("fixture.modelState = {voiceId: fixture.settings.voiceId, status: 'not_loaded'}; fixture.state = {videoFound: false, integrationStatus: 'unavailable', trackFound: false, error: 'Content-script не подключился к YouTube. Перезагрузите вкладку после установки расширения.', queueCount: 0, queueLimit: 5}; emitFixture()");
  await until("document.querySelector('#model-badge').textContent === 'Не загружена' && document.querySelector('#subtitle-value').textContent === 'Нет связи'");
  await check("Compact no-model error state fits without clipping", "document.documentElement.scrollHeight <= 600 && !document.querySelector('#status-message').hidden && !document.querySelector('#model-action').hidden");
  await capture("compact-no-model-no-connection");
  await evaluate("fixture.modelState = {voiceId: fixture.settings.voiceId, status: 'ready'}; fixture.state = {videoFound: true, videoId: 'ui-test', videoTitle: 'Проверка интерфейса — тестовые данные', trackFound: true, trackLabel: 'Русский', subtitlesFound: true, subtitlesVisible: true, bridgeReady: true, cueCount: 247, queueCount: 3, queueLimit: 5, enabled: true, speaking: true}; emitFixture()");
  await until("document.querySelector('#model-badge').textContent === 'Модель готова' && document.querySelector('#subtitle-value').textContent === 'Готово: 247 реплик'");
  await evaluate("fixture.popupVisibleHeight = document.documentElement.getBoundingClientRect().height");
  await check("Popup fits the home screen and visible footer", "fixture.popupVisibleHeight === document.querySelector('.popup-shell').getBoundingClientRect().height");
  await evaluate("document.querySelector('#tab-stats').click()");
  await until("!document.querySelector('#panel-stats').hidden");
  await check("Statistics tab keeps the same outer height", "document.documentElement.getBoundingClientRect().height === fixture.popupVisibleHeight");
  await evaluate("document.querySelector('#tab-settings').click(); const p=document.querySelector('#panel-settings'); p.scrollTop=p.scrollHeight; document.querySelector('#show-notifications').click()");
  await until("fixture.settings.showNotifications === false && document.querySelector('#status-message').classList.contains('is-collapsed')");
  await check("Scrolled settings and hidden notices release only the footer height", "document.documentElement.getBoundingClientRect().height < fixture.popupVisibleHeight && document.querySelector('#panel-settings').scrollTop > 0 && document.querySelector('#panel-settings').getBoundingClientRect().height === 352 && document.querySelector('#status-message').getBoundingClientRect().height === 0");
  await evaluate("document.querySelector('#show-notifications').click(); document.querySelector('#tab-home').click()");
  await until("fixture.settings.showNotifications === true && !document.querySelector('#panel-home').hidden");
  await check("Home tab returns to its visible-footer height", "document.documentElement.getBoundingClientRect().height === fixture.popupVisibleHeight");
  await check("Notification block is visible by default and shows the active status", "!document.querySelector('#status-message').classList.contains('is-collapsed') && document.querySelector('#status-text').textContent === 'Озвучка работает.'");
  await evaluate("fixture.state.scheduleWarning=true; emitFixture()");
  await until("document.querySelector('#status-message').dataset.kind === 'warning'");
  await check("Lag warning has a concise message and distinct tone", "document.querySelector('#status-text').textContent === 'Озвучка отстаёт от видео.' && document.querySelector('#status-message').classList.contains('warning')");
  await evaluate("fixture.state.scheduleWarning=false; emitFixture()");
  await until("document.querySelector('#status-message').dataset.kind === 'normal'");
  await check("Subtitle count uses actual segmented cue count", "document.querySelector('#subtitle-value').textContent === 'Готово: 247 реплик' && !document.querySelector('.subtitle-card').innerText.includes('Русский')");
  await check("Service voice detail is removed without reserved space", "!document.querySelector('#voice-detail') && !document.querySelector('.voice-card').innerText.includes('Piper говорит сейчас') && !document.querySelector('.voice-card').innerText.includes('Видео на паузе')");
  await check("Buffer counter is centered", "(() => {const b=document.querySelector('.buffer-summary').getBoundingClientRect(), l=document.querySelector('.buffer-summary span').getBoundingClientRect(), v=document.querySelector('#buffer-value').getBoundingClientRect();return Math.abs((l.left+l.width/2)-(b.left+b.width/2))<1 && Math.abs((v.left+v.width/2)-(b.left+b.width/2))<1})()");
  await check("File import is enabled while unsupported sources stay disabled", "document.querySelector('#source-youtube').disabled === false && document.querySelector('#source-file').disabled && !document.querySelector('#upload-subtitles').disabled && document.querySelector('#subtitle-file-input').accept === '.srt,.vtt' && !document.querySelector('#speech-volume').disabled && !document.querySelector('#export-timestamps').disabled && !document.querySelector('#voice-preview').disabled");
  await check("Logo letters use centered flex-free brand mark", "getComputedStyle(document.querySelector('.brand-mark')).display === 'grid' && document.querySelector('.brand-mark span').textContent === 'SV'");
  await check("Normal popup fits within 600px", "document.documentElement.scrollHeight <= 600");
  await capture("ready-test-state");

  await evaluate("fixture.state.fileAvailable=true; fixture.state.fileName='lesson.srt'; fixture.state.source='youtube'; fixture.state.subtitlesVisible=false; emitFixture(); document.querySelector('#source-file').click()");
  await until("fixture.state.source === 'file' && document.querySelector('#source-file').getAttribute('aria-pressed') === 'true'");
  await check("File source uses its own track state", "document.querySelector('#subtitle-value').textContent === 'Готово: 2 реплики' && document.querySelector('#subtitle-value').title === 'lesson.srt' && !document.querySelector('#export-subtitles').disabled");
  await check("File status ignores hidden YouTube CC", "document.querySelector('#status-text').textContent === 'Озвучка работает.'");
  await evaluate("document.querySelector('#source-youtube').click()");
  await until("fixture.state.source === 'youtube' && document.querySelector('#source-youtube').getAttribute('aria-pressed') === 'true'");
  await check("Switching back selects the retained YouTube track", "document.querySelector('#subtitle-value').textContent === 'Готово: 247 реплик' && document.querySelector('#subtitle-value').title === 'English → Russian'");
  await check("YouTube status stays normal with its track ready and CC hidden", "document.querySelector('#status-text').textContent === 'Озвучка работает.'");

  await evaluate("fixture.previewDeferred = true; const p=document.querySelector('#voice-preview'); p.click(); p.click()");
  await until("document.querySelector('#voice-preview').getAttribute('aria-busy') === 'true'");
  await check("Voice preview is busy and duplicate clicks send one request", "fixture.messages.filter(m => m.type === 'VOICE_PREVIEW').length === 1 && document.querySelector('#voice-preview').disabled && document.querySelector('#voice-preview').title.includes('проверочная фраза')");
  await evaluate("fixture.previewResolve({ok:true}); fixture.previewDeferred = false");
  await until("document.querySelector('#voice-preview').getAttribute('aria-busy') === 'false'");
  await evaluate("fixture.previewFailure = 'Модель выбранного голоса не загружена.'; document.querySelector('#voice-preview').click()");
  await until("document.querySelector('#status-message').textContent.includes('Модель выбранного голоса')");
  await check("Voice preview errors are exposed through the user message", "document.querySelector('#status-message').classList.contains('error') && document.querySelector('#voice-preview').getAttribute('aria-busy') === 'false'");
  await evaluate("fixture.previewFailure = ''; document.querySelector('#voice-preview').click(); fixture.state.cueCount=1; emitFixture()");
  await until("document.querySelector('#voice-preview').getAttribute('aria-busy') === 'false'");
  await until("document.querySelector('#subtitle-value').textContent === 'Готово: 1 реплика'");
  await evaluate("fixture.state.cueCount=2; emitFixture()");
  await until("document.querySelector('#subtitle-value').textContent === 'Готово: 2 реплики'");
  await evaluate("fixture.state.cueCount=5; emitFixture()");
  await until("document.querySelector('#subtitle-value').textContent === 'Готово: 5 реплик'");
  await evaluate("fixture.state.trackPending=true; emitFixture()");
  await until("document.querySelector('#subtitle-value').textContent === 'Загрузка'");
  await check("Track loading does not claim subtitle readiness", "!document.querySelector('#subtitle-state').classList.contains('ready')");
  await evaluate("fixture.state.trackPending=false; fixture.state.trackFound=false; fixture.state.error='Ошибка загрузки'; emitFixture()");
  await until("document.querySelector('#subtitle-value').textContent === 'Ошибка'");
  await evaluate("fixture.state.error=''; fixture.state.trackFound=true; fixture.state.cueCount=247; emitFixture()");
  await until("document.querySelector('#subtitle-value').textContent === 'Готово: 247 реплик'");

  await evaluate("document.querySelector('#toggle-voice').click()");
  await until("document.querySelector('#toggle-label').textContent === 'Выключена'");
  await check("Voice toggle retains CONTROL protocol", "fixture.messages.some(m => m.type === 'CONTROL' && m.payload.action === 'disable')");

  await evaluate("fixture.modelState = {voiceId: fixture.settings.voiceId, status: 'downloading', percent: 42, loaded: 26676720, total: 63516201}; emitFixture()");
  await until("document.querySelector('#download-progress').getAttribute('aria-valuenow') === '42'");
  await check("Download state displays real progress", "!document.querySelector('#download-progress').hidden && document.querySelector('#model-action').hidden && document.querySelector('#model-detail').textContent.includes('42%')");
  await check("Model download fits popup height", "document.documentElement.scrollHeight <= 600");
  await capture("model-downloading");
  await evaluate("fixture.modelState = {voiceId: fixture.settings.voiceId, status: 'error', error: 'Не удалось загрузить модель. Проверьте соединение и повторите загрузку.'}; emitFixture()");
  await until("document.querySelector('#model-badge').textContent === 'Ошибка модели'");
  await check("Model error permits retry", "!document.querySelector('#model-action').hidden && !document.querySelector('#model-action').disabled && document.querySelector('#model-detail').title.includes('Не удалось')");
  await check("Model error fits popup height", "document.documentElement.scrollHeight <= 600");
  await capture("model-error");
  await evaluate("fixture.state.trackFound = false; fixture.state.trackPending = true; emitFixture()");
  await until("document.querySelector('#subtitle-value').textContent === 'Загрузка'");
  await check("Pending subtitles cannot be exported", "document.querySelector('#export-subtitles').disabled && !document.querySelector('#phrase-count')");
  await evaluate("fixture.state.trackPending = false; fixture.state.subtitlesVisible = false; emitFixture()");
  await until("document.querySelector('#subtitle-value').textContent === 'Ожидание'");
  await capture("no-subtitles");
  await evaluate("fixture.state.error = 'YouTube ограничил частоту запросов (HTTP 429). Повторите позже.'; emitFixture()");
  await until("document.querySelector('#status-message').textContent.includes('429')");
  await check("Errors have visible text", "document.querySelector('#status-message').classList.contains('error') && document.querySelector('#subtitle-value').textContent === 'Ошибка'");
  await check("Subtitle error fits popup height", "document.documentElement.scrollHeight <= 600");
  await capture("error");

  await evaluate("fixture.state = {...fixture.state, error: '', trackFound: true, subtitlesVisible: true, enabled: true, pausedForBuffer: true, speaking: false, queueCount: 0}; fixture.modelState.status = 'ready'; fixture.state.videoTitle = 'Очень длинное название видео '.repeat(12); emitFixture()");
  await until("document.querySelector('#video-value').title.length > 200 && document.querySelector('#video-value').classList.contains('is-marquee')");
  await check("Long title scrolls only when needed and keeps full tooltip", "document.querySelector('#video-value').title === fixture.state.videoTitle && document.querySelector('#video-value').scrollWidth > document.querySelector('#video-value').clientWidth && getComputedStyle(document.querySelector('#video-value')).overflow === 'hidden'");
  await evaluate("fixture.state.videoTitle='Короткое видео'; emitFixture()");
  await until("document.querySelector('#video-value').title === 'Короткое видео' && !document.querySelector('#video-value').classList.contains('is-marquee')");
  await evaluate("fixture.state.videoTitle='Очень длинное название видео '.repeat(12); emitFixture()");
  await until("document.querySelector('#video-value').classList.contains('is-marquee')");
  await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await until("!document.querySelector('#video-value').classList.contains('is-marquee')");
  await check("Reduced-motion preference keeps a static truncated title", "document.querySelector('#video-value').title === fixture.state.videoTitle && getComputedStyle(document.querySelector('#video-title-text')).textOverflow === 'ellipsis'");
  await check("Reduced-motion preference disables notification animation", "getComputedStyle(document.querySelector('#status-message')).transitionDuration.split(',').every(value => parseFloat(value) === 0)");
  await call("Emulation.setEmulatedMedia", { features: [] });
  await until("document.querySelector('#video-value').classList.contains('is-marquee')");
  await check("Zero ready buffer remains distinct from subtitle readiness", "document.querySelector('#buffer-value').textContent === '0 из 5' && document.querySelector('#subtitle-value').textContent === 'Готово: 247 реплик'");
  await capture("long-title-buffer-wait");
  // The action popup must request its intended width even from a small initial viewport.
  await call("Emulation.setDeviceMetricsOverride", { width: 285, height: 600, deviceScaleFactor: 2, mobile: false });
  await check("Popup requests 390px from a narrow initial viewport", "document.documentElement.getBoundingClientRect().width === 390 && document.body.getBoundingClientRect().width === 390");
  for (const width of [390, 420, 600]) {
    await call("Emulation.setDeviceMetricsOverride", { width, height: 600, deviceScaleFactor: 2, mobile: false });
    await check("No horizontal overflow at " + width, "document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('button, select, input, .card')].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= innerWidth && e.getBoundingClientRect().left >= 0)");
    await check("Export controls do not overlap at " + width, "(() => {const e=[...document.querySelector('.export-controls').children].map(e=>e.getBoundingClientRect());return e[0].right <= e[1].left && e[1].right <= e[2].left})()");
  }
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 600, deviceScaleFactor: 2, mobile: false });
  await check("Source selector and upload button have matching height", "Math.abs(document.querySelector('.source-switch').getBoundingClientRect().height-document.querySelector('.outline-button').getBoundingClientRect().height)<1");
  await check("Export order is format, download, timestamps", "(() => {const e=[...document.querySelector('.export-controls').children];return e[0].querySelector('select')?.id==='export-format' && e[1].id==='export-subtitles' && e[2].querySelector('input')?.id==='export-timestamps'})()");
  await check("Speech volume label fits its column", "(() => {const o=document.querySelector('#speech-volume-value');return o.scrollWidth<=o.clientWidth && o.getBoundingClientRect().right<=document.querySelector('.voice-card').getBoundingClientRect().right})()");
  await evaluate("fixture.state.queueCount = 5; fixture.state.queueLimit = 5; emitFixture()");
  await until("document.querySelector('#buffer-value').textContent === '5 из 5'");
  await check("Counter supports a short full buffer value", "document.querySelector('#buffer-value').textContent === '5 из 5' && (() => {const b=document.querySelector('.buffer-summary').getBoundingClientRect(), l=document.querySelector('.buffer-summary span').getBoundingClientRect(), v=document.querySelector('#buffer-value').getBoundingClientRect();return Math.abs((l.left+l.width/2)-(b.left+b.width/2))<1 && Math.abs((v.left+v.width/2)-(b.left+b.width/2))<1})()");
  await evaluate("fixture.state.queueCount = 9; fixture.state.queueLimit = 10; emitFixture()");
  await until("document.querySelector('#buffer-value').textContent === '9 из 10'");
  await check("Counter supports a longer buffer value", "document.querySelector('#buffer-value').textContent === '9 из 10' && document.querySelector('#buffer-value').scrollWidth<=document.querySelector('.buffer-summary').clientWidth");
  await evaluate("document.querySelector('#tab-home').focus()");
  await call("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35 });
  await call("Input.dispatchKeyEvent", { type: "keyUp", key: "End", code: "End", windowsVirtualKeyCode: 35 });
  await check("Keyboard navigation opens Settings", "!document.querySelector('#panel-settings').hidden && document.activeElement.id === 'tab-settings'");
  await evaluate("const buffer = document.querySelector('#buffer-size'); buffer.value = '15'; buffer.dispatchEvent(new Event('change')); document.querySelector('#duck-enabled').click()");
  await until("fixture.settings.bufferSize === 15 && fixture.settings.duckingEnabled === false");
  await check("Existing settings persist and send SETTINGS", "fixture.messages.some(m=>m.type === 'SETTINGS' && m.payload.settings.bufferSize === 15) && document.querySelector('#duck-level').disabled");
  await check("Notification settings default to enabled with a one second threshold", "document.querySelector('#show-notifications').checked && document.querySelector('#lag-warning-threshold').value === '1'");
  await evaluate("document.querySelector('#show-notifications').click(); const threshold=document.querySelector('#lag-warning-threshold'); threshold.value='5'; threshold.dispatchEvent(new Event('change'))");
  await until("fixture.settings.showNotifications === false && fixture.settings.lagWarningThresholdSeconds === 5");
  await check("Notification preference hides the complete block and threshold is saved", "document.querySelector('#status-message').classList.contains('is-collapsed') && document.querySelector('#status-message').getAttribute('aria-hidden') === 'true' && document.querySelector('#lag-warning-threshold').value === '5'");
  await evaluate("document.querySelector('#show-notifications').click(); const threshold=document.querySelector('#lag-warning-threshold'); threshold.value='1'; threshold.dispatchEvent(new Event('change'))");
  await until("fixture.settings.showNotifications === true && fixture.settings.lagWarningThresholdSeconds === 1");
  await capture("settings");
  await evaluate("document.querySelector('#duck-enabled').click(); const range=document.querySelector('#duck-level'); range.value='40'; range.dispatchEvent(new Event('input')); range.dispatchEvent(new Event('change'))");
  await until("fixture.settings.duckLevel === 40");
  await check("Volume range and persistence unchanged", "document.querySelector('#duck-level').min === '0' && document.querySelector('#duck-level').max === '100' && document.querySelector('#duck-value').value === '40%'");
  await evaluate("document.querySelector('#tab-stats').click()");
  await check("Statistics is explicitly unavailable", "!document.querySelector('#panel-stats').hidden && document.querySelector('#panel-stats').textContent.includes('Пока недоступно')");
  await evaluate("document.querySelector('#tab-home').click(); const voice = document.querySelector('#voice-id'); voice.value = 'ru_RU-april420-medium'; voice.dispatchEvent(new Event('change'))");
  await until("fixture.settings.voiceId === 'ru_RU-april420-medium'");
  await check("Voice switch cannot show old model as ready", "document.querySelector('#model-badge').textContent === 'Проверка модели'");
  await evaluate("fixture.modelState = {voiceId: fixture.settings.voiceId, status: 'not_loaded'}; emitFixture()");
  await until("!document.querySelector('#model-action').hidden && !document.querySelector('#model-action').disabled");
  await evaluate("document.querySelector('#model-action').click()");
  await until("fixture.messages.some(m => m.type === 'MODEL_DOWNLOAD' && m.payload.voiceId === 'ru_RU-april420-medium')");
  await evaluate("fixture.modelState = {voiceId: fixture.settings.voiceId, status: 'ready'}; fixture.state.videoTitle = 'Проверка экспорта'; emitFixture()");
  await until("document.querySelector('#model-badge').title.includes('April420')");
  await capture("voice-april420");
  checks.push("Model download uses selected voice");

  for (const value of [0, 37, 100]) {
    await evaluate(`(()=>{const range=document.querySelector('#speech-volume'); range.value='${value}'; range.dispatchEvent(new Event('input')); range.dispatchEvent(new Event('change'))})()`);
    await until(`fixture.settings.speechVolume === ${value}`);
    await check("Speech volume setting applies and persists at " + value + "%", `document.querySelector('#speech-volume').min === '0' && document.querySelector('#speech-volume').max === '100' && document.querySelector('#speech-volume-value').value === '${value}%' && fixture.messages.some(m => m.type === 'SETTINGS' && m.payload.settings.speechVolume === ${value})`);
  }

  const exportCases = [
    {format:"txt",timestamps:false,expected:"no"},
    {format:"txt",timestamps:true,expected:"yes"},
    {format:"json",timestamps:true,expected:"yes"},
    {format:"json",timestamps:false,expected:"no"},
    {format:"srt",timestamps:false,expected:"required"},
    {format:"vtt",timestamps:false,expected:"required"},
    {format:"json",timestamps:false,expected:"restored-off"}
  ];
  for (let index=0; index<exportCases.length; index++) {
    const {format,timestamps,expected}=exportCases[index];
    const priorDownloads = new Set(await readdir(downloads));
    await evaluate(`(()=>{document.querySelector('#export-format').value = '${format}'; document.querySelector('#export-format').dispatchEvent(new Event('change')); const timestampsControl=document.querySelector('#export-timestamps'); if (!timestampsControl.disabled) {timestampsControl.checked=${timestamps};timestampsControl.dispatchEvent(new Event('change'))} fixture.state.videoTitle='Экспорт ${format} ${index}'; document.querySelector('#export-subtitles').click()})()`);
    await until("document.querySelector('#export-status').textContent.includes('Начата загрузка')");
    await check("Timestamp choice state for " + format + " " + index, expected === "required"
      ? "document.querySelector('#export-timestamps').checked && document.querySelector('#export-timestamps').disabled"
      : `document.querySelector('#export-timestamps').checked === ${timestamps} && !document.querySelector('#export-timestamps').disabled`);
    let file;
    for (let attempt = 0; attempt < 40; attempt++) {
      file = (await readdir(downloads)).find(name => !priorDownloads.has(name) && name.endsWith("." + format));
      if (file) break;
      await delay(50);
    }
    assert.ok(file, "Browser downloaded " + format);
    const content = await readFile(join(downloads, file), "utf8");
    assert.ok(content.includes("Проверка экспорта."));
    if (format === "txt") assert.equal(content.includes("-->"), timestamps);
    if (format === "json") assert.equal(Object.hasOwn(JSON.parse(content).cues[0], "start"), expected === "yes");
    if (format === "srt") assert.ok(content.includes("00:00:01,000 --> 00:00:03,000"));
    if (format === "vtt") assert.ok(content.startsWith("WEBVTT"));
    checks.push("Browser downloaded valid " + format + " with " + expected + " timestamps");
  }
  await evaluate("fixture.exportFailure = 'Дорожка больше недоступна'; document.querySelector('#export-subtitles').click()");
  await until("document.querySelector('#export-status').textContent === 'Дорожка больше недоступна'");
  await check("Failed export is not reported as success", "document.querySelector('#export-status').classList.contains('error')");
  await evaluate("fixture.state = null; fixture.modelState = {status: 'not_loaded', voiceId: fixture.settings.voiceId}; emitFixture()");
  await until("document.querySelector('#buffer-value').textContent === '—'");
  await check("No video has no invented counts", "document.querySelector('#buffer-value').textContent === '—' && document.querySelector('#export-subtitles').disabled && !document.querySelector('#phrase-count')");
  await capture("no-video");
  assert.deepEqual(errors, [], "No uncaught browser errors");
  const report = { browser: browserPath, mode: "Real Chromium rendering, synthetic extension API; not a live YouTube/Opera integration check", checks, errors };
  await writeFile(join(artifacts, "report.json"), JSON.stringify(report, null, 2));
  console.log(`${checks.length} popup browser checks passed. Screenshots: ${artifacts}`);
  await call("Browser.close");
} finally {
  socket?.close();
  server.close();
  if (child.exitCode === null) child.kill();
  await delay(400);
  if (!profile.startsWith(resolve(tmpdir()) + sep) || !profile.includes("subvo-popup-check-")) throw new Error("Unexpected temporary path");
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
