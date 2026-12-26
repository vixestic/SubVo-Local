/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { ACCENT_THEMES, applyAccent, TELEGRAM_URL } from "../src/popup/themes.js";
import { DEFAULT_VOICE_ID, getVoiceModel, normalizeSettings, VOICE_MODELS } from "../src/shared/protocol.js";
import { subtitleLanguageBadge } from "../src/shared/subtitle-language.js";
import { makeSubtitleFilename, serializeSubtitles } from "../src/export/subtitles.js";
import { chooseStatusMessage, ErrorDismissal, NotificationStore, OperationGuard } from "../src/popup/status-message.js";
import { normalizeExportFormat, updateExportTimestampState } from "../src/popup/export-dialog-state.js";
import { formatSourceCueCount, splitSubtitleFilename } from "../src/popup/subtitle-source-label.js";
import { getVideoTitleMotion, VIDEO_TITLE_END_PAUSE_MS, VIDEO_TITLE_START_DELAY_MS } from "../src/popup/video-title-motion.js";
import { describeVoiceModelRow, formatModelBytes, shortVoiceModelName, truncateSubtitleFilename, userFacingModelError, voiceLanguageLabel } from "../src/popup/model-menu.js";

const scope = "SubVoLocal";
const DEFAULT_SETTINGS = normalizeSettings();
const statusStorageArea = chrome.storage.session ? "session" : "local";

const el = (id) => document.getElementById(id);
const ui = {
  aboutOpen: el("about-open"), aboutDialog: el("about-dialog"), aboutDialogClose: el("about-dialog-close"),
  aboutVersion: el("about-version"), aboutTelegram: el("about-telegram"),
  minimumVideoRate: el("minimum-video-rate"), accentColor: el("accent-color"),
  omitSquare: el("omit-square"), omitRound: el("omit-round"), dismissError: el("dismiss-error"),
  normalizeSubtitles: el("normalize-subtitles"),
  prepareWhilePaused: el("prepare-while-paused"),
  rememberSubtitles: el("remember-subtitles"),
  toggle: el("toggle-voice"), toggleLabel: el("toggle-label"),
  status: el("status-message"), statusText: el("status-text"),
  statusDetailsToggle: el("status-details-toggle"), statusDetails: el("status-details"),
  bufferValue: el("buffer-value"),
  videoValue: el("video-value"), videoTitleText: el("video-title-text"), videoTitleCopy: el("video-title-copy"),
  videoTitleTrack: el("video-title-track"), videoState: el("video-state"),
  statsEmpty: el("stats-empty"), statsTitle: el("stats-video-title"), statsSource: el("stats-source"),
  statsSourceCueCount: el("stats-source-cues"), statsPhraseCount: el("stats-phrase-count"),
  statsCompletedCount: el("stats-completed-count"), statsPlaybackRate: el("stats-playback-rate"),
  statsSpeechSpeed: el("stats-speech-speed"), statsVoice: el("stats-voice"), statsSubtitleStatus: el("stats-subtitle-status"),
  subtitleValue: el("subtitle-value"), subtitleState: el("subtitle-state"),
  subtitleLanguage: el("subtitle-language"),
  modelBadge: el("model-badge"), voiceMenuToggle: el("voice-menu-toggle"),
  voiceSelectedName: el("voice-selected-name"), voiceSelectedLanguage: el("voice-selected-language"), voiceMenu: el("voice-menu"),
  voiceInlineDetail: el("voice-inline-detail"), voiceInlineAction: el("voice-inline-action"), voiceInlineSize: el("voice-inline-size"),
  voicePreview: el("voice-preview"), buffer: el("buffer-size"),
  exportFormat: el("export-format"), exportButton: el("export-subtitles"),
  sourceMenuToggle: el("source-menu-toggle"), sourceMenu: el("source-menu"), sourceLabel: el("source-label"),
  sourceExtension: el("source-extension"), sourceCueCount: el("source-cue-count"),
  sourceFileLabel: el("source-file-label"), sourceYoutube: el("source-youtube"), sourceFile: el("source-file"),
  uploadSubtitles: el("upload-subtitles"), subtitleFileInput: el("subtitle-file-input"),
  timestamps: el("export-timestamps"), timestampsLabel: el("timestamps-label"),
  exportDialog: el("export-dialog"), exportDialogClose: el("export-dialog-close"), exportCancel: el("export-cancel"),
  exportSourceLabel: el("export-source-label"), exportSourceIcon: el("export-source-icon"), exportOriginalCues: el("export-original-cues"),
  exportNormalize: el("export-normalize"),
  exportDialogError: el("export-dialog-error"), exportDownload: el("export-download"),
  speechVolume: el("speech-volume"), speechVolumeValue: el("speech-volume-value"),
  duckEnabled: el("duck-enabled"), duckLevel: el("duck-level"), duckValue: el("duck-value"),
  showNotifications: el("show-notifications"), lagWarningThreshold: el("lag-warning-threshold")
};

ui.aboutVersion.textContent = `v${chrome.runtime.getManifest().version}`;
for (const [id, path] of [
  ["about-privacy", "PRIVACY.md"],
  ["about-license-text", "LICENSE"],
  ["about-license-info", "LICENSES/SUBVO-LICENSING.md"],
  ["about-license-terms", "LICENSES/SUBVO-ADDITIONAL-TERMS.md"],
  ["about-third-party-notices", "LICENSES/THIRD_PARTY_NOTICES.md"]
]) el(id).href = chrome.runtime.getURL(path);

let status = { state: null, modelState: { status: "not_loaded", percent: 0 }, modelStates: {} };
let settings = { ...DEFAULT_SETTINGS };
let subtitleStorageSupported = null;
let actionPending = false;
let exportPending = false;
let exportAttemptId = 0;
let exportContext = "";
let optionalTimestamps = false;
let lastTimestampFormat = ui.exportFormat.value;
let voicePreviewPending = false;
let voicePreviewToken = "";
let localActionError = "";
const errorDismissal = new ErrorDismissal();
const operations = new OperationGuard();
const notifications = new NotificationStore({ onChange: () => render() });
function notify(type, text, details = "") {
  localActionError = "";
  notifications.publish({ type, text, details, lifetime: type === "error" || type === "processing" ? 0 : 5000 });
}
let statusMessageId = "";
let statusDetailsExpanded = false;
const marqueeStates = new WeakMap();
let videoTitleAnimation = null;
let videoTitleAnimationTimer = null;
let uploadVideoId = "";
let uploadPending = false;
const modelOperations = new Set();
const modelRows = new Map();
let modelStateCheckPromise = null;
let openMenu = null;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function pluralizeCueCount(value) {
  const count = Math.max(0, Math.trunc(Number(value) || 0));
  const lastTwo = count % 100;
  const last = count % 10;
  const form = last === 1 && lastTwo !== 11 ? "реплика"
    : last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? "реплики" : "реплик";
  return `${count} ${form}`;
}

function scheduleMarqueeMeasure(viewport, text, copy, track) {
  let state = marqueeStates.get(viewport);
  if (!state) {
    state = { queued: false, animation: null, timer: null };
    marqueeStates.set(viewport, state);
  }
  if (state.queued) return;
  state.queued = true;
  requestAnimationFrame(() => {
    state.queued = false;
    clearTimeout(state.timer);
    state.animation?.cancel();
    state.animation = null;
    const viewportWidth = viewport.clientWidth;
    const contentWidth = text.scrollWidth;
    const shouldScroll = !reducedMotion.matches && contentWidth > viewportWidth + 1;
    copy.hidden = !shouldScroll;
    viewport.classList.toggle("is-marquee", shouldScroll);
    if (shouldScroll) {
      const gap = 24;
      const distance = contentWidth + gap;
      viewport.style.setProperty("--title-shift", `-${distance}px`);
      const motion = getVideoTitleMotion(distance);
      state.timer = setTimeout(() => {
        if (reducedMotion.matches || !viewport.classList.contains("is-marquee")) return;
        const destination = `translateX(-${distance}px)`;
        state.animation = track.animate([
          { transform: "translateX(0)", offset: 0 },
          { transform: destination, offset: motion.endOffset },
          { transform: destination, offset: 1 }
        ], { duration: motion.cycleDurationMs, iterations: Infinity, easing: "linear" });
      }, VIDEO_TITLE_START_DELAY_MS);
    } else {
      viewport.style.removeProperty("--title-shift");
    }
  });
}

function scheduleVideoTitleMeasure() {
  scheduleMarqueeMeasure(ui.videoValue, ui.videoTitleText, ui.videoTitleCopy, ui.videoTitleTrack);
}

function updateMarqueeTitle(viewport, textNode, copyNode, trackNode, value, fullTitle = "") {
  const text = String(value ?? "");
  if (textNode.textContent !== text) {
    textNode.textContent = text;
    copyNode.textContent = text;
    scheduleMarqueeMeasure(viewport, textNode, copyNode, trackNode);
  }
  viewport.title = fullTitle;
}

function updateVideoTitle(value, fullTitle = "") {
  updateMarqueeTitle(ui.videoValue, ui.videoTitleText, ui.videoTitleCopy, ui.videoTitleTrack, value, fullTitle);
}

new ResizeObserver(scheduleVideoTitleMeasure).observe(ui.videoValue);
new ResizeObserver(() => scheduleMarqueeMeasure(el("stats-video-title"), el("stats-title-text"), el("stats-title-copy"), el("stats-title-track"))).observe(el("stats-video-title"));
reducedMotion.addEventListener("change", scheduleVideoTitleMeasure);
reducedMotion.addEventListener("change", () => scheduleMarqueeMeasure(el("stats-video-title"), el("stats-title-text"), el("stats-title-copy"), el("stats-title-track")));
document.fonts?.ready?.then(() => {
  scheduleVideoTitleMeasure();
  scheduleMarqueeMeasure(el("stats-video-title"), el("stats-title-text"), el("stats-title-copy"), el("stats-title-track"));
});

// Navigation only changes the visible panel; playback and settings stay in place.
const tabs = [...document.querySelectorAll('[role="tab"]')];
function selectTab(selected, focus = false) {
  for (const tab of tabs) {
    const active = tab === selected;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    el(tab.getAttribute("aria-controls")).hidden = !active;
  }
  if (focus) selected.focus();
}
for (const [index, tab] of tabs.entries()) {
  tab.addEventListener("click", () => selectTab(tab));
  tab.addEventListener("keydown", (event) => {
    const next = event.key === "ArrowRight" ? (index + 1) % tabs.length
      : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
      : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    selectTab(tabs[next], true);
  });
}

function renderExportFormat() {
  const next = updateExportTimestampState({
    previousFormat: lastTimestampFormat,
    format: ui.exportFormat.value,
    optionalTimestamps,
    checkboxChecked: ui.timestamps.checked
  });
  ui.exportFormat.value = next.format;
  lastTimestampFormat = next.format;
  optionalTimestamps = next.optionalTimestamps;
  ui.timestamps.disabled = next.timestampsDisabled;
  ui.timestamps.checked = next.timestampsChecked;
  ui.timestampsLabel.classList.toggle("timestamps-required", next.timestampsDisabled);
  ui.timestampsLabel.title = next.timestampsDisabled
    ? "Для SRT и WebVTT временные метки обязательны."
    : "Добавлять временные метки в TXT и JSON.";
}
ui.exportFormat.addEventListener("change", () => {
  renderExportFormat();
  void chrome.storage.local.set({ subtitleExportFormat: ui.exportFormat.value });
});
ui.timestamps.addEventListener("change", () => {
  if (ui.timestamps.disabled !== true) optionalTimestamps = ui.timestamps.checked;
});
function syncExportNormalization() {
  ui.exportNormalize.disabled = ui.exportOriginalCues.checked;
  if (ui.exportNormalize.disabled) ui.exportNormalize.checked = false;
}
ui.exportOriginalCues.addEventListener("change", syncExportNormalization);

function renderDuckLevel() {
  ui.duckValue.value = ui.duckLevel.value + "%";
  ui.duckLevel.style.setProperty("--range-fill", ui.duckLevel.value + "%");
  ui.duckLevel.disabled = !settings.duckingEnabled;
  ui.duckLevel.title = settings.duckingEnabled
    ? "Громкость видео во время речи Piper"
    : "Приглушение выключено. Включите его в настройках.";
}

function renderSpeechVolume() {
  ui.speechVolumeValue.value = ui.speechVolume.value + "%";
  ui.speechVolume.style.setProperty("--range-fill", ui.speechVolume.value + "%");
  ui.speechVolume.setAttribute("aria-valuetext", ui.speechVolumeValue.value);
}

function renderStatusMessage(page, model) {
  const message = chooseStatusMessage({
    page,
    model,
    localActionError,
    notification: notifications.current,
    voicePreviewPending,
    selectedVoiceId: settings.voiceId
  });
  const allowed = message.id.startsWith("notification-") || errorDismissal.update(message, JSON.stringify([page?.videoId, page?.sessionId, page?.generation, page?.enabled, page?.errorId]));
  const isVisible = settings.showNotifications !== false && allowed;
  ui.dismissError.hidden = message.kind !== "error" || message.dismissible === false;
  ui.status.classList.toggle("is-collapsed", !isVisible);
  ui.status.classList.toggle("error", message.kind === "error");
  ui.status.classList.toggle("warning", message.kind === "warning");
  ui.status.setAttribute("aria-hidden", String(!isVisible));
  ui.status.inert = !isVisible;
  ui.status.dataset.kind = message.kind;

  if (message.id !== statusMessageId) {
    statusMessageId = message.id;
    statusDetailsExpanded = false;
    ui.statusText.textContent = message.text;
    ui.statusDetails.textContent = message.details;
    ui.statusDetails.hidden = true;
    ui.statusDetailsToggle.setAttribute("aria-expanded", "false");
    ui.statusDetailsToggle.hidden = !message.details && !statusTextOverflows(message.text);
    ui.statusDetailsToggle.textContent = "Подробнее";
    ui.status.title = message.details ? "" : message.text;
  }
  if (!isVisible && statusDetailsExpanded) {
    statusDetailsExpanded = false;
    ui.statusDetails.hidden = true;
    ui.statusDetailsToggle.setAttribute("aria-expanded", "false");
  }
}

function statusTextOverflows(text) {
  // Measure using the same two-line layout after the text has been rendered.
  if (typeof requestAnimationFrame !== "function") return String(text).length > 65;
  requestAnimationFrame(() => {
    if (ui.statusText.textContent !== text) return;
    const clipped = ui.statusText.scrollHeight > ui.statusText.clientHeight + 1;
    if (clipped && !ui.statusDetails.textContent) ui.statusDetails.textContent = text;
    ui.statusDetailsToggle.hidden = !ui.statusDetails.textContent;
  });
  return false;
}

function send(type, payload = {}) {
  return chrome.runtime.sendMessage({ scope, from: "popup", type, payload });
}

function formatBytes(value) {
  const bytes = Math.max(0, Number(value) || 0);
  return bytes >= 1_000_000
    ? (bytes / 1_000_000).toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + " МБ"
    : Math.round(bytes / 1_000) + " КБ";
}

function setDot(node, state) {
  node.className = "state-dot " + (state ? "state-good" : "state-muted");
  node.setAttribute("aria-label", state ? "Доступно" : "Недоступно");
}

function stateForVoice(voiceId) {
  if (voiceId === settings.voiceId &&
    status.modelState?.status &&
    (!status.modelState.voiceId || status.modelState.voiceId === voiceId)) {
    return status.modelState;
  }
  return status.modelStates?.[voiceId] ?? { status: "checking", voiceId };
}

function renderModel() {
  const voice = getVoiceModel(settings.voiceId);
  const current = stateForVoice(voice.id);
  const page = status.state;
  const inUse = page?.enabled === true && page?.voiceId === voice.id;
  ui.voiceSelectedName.textContent = voice.name;
  ui.voiceSelectedLanguage.textContent = voiceLanguageLabel(voice);
  ui.voiceSelectedLanguage.hidden = !ui.voiceSelectedLanguage.textContent;
  ui.voiceSelectedName.title = `${voice.name} · ${voice.id}`;
  ui.modelBadge.className = "model-badge";
  ui.modelBadge.textContent = current.status === "ready" ? "Модель готова"
    : current.status === "downloading" || current.status === "verifying" ? "Загрузка модели"
      : current.status === "error" ? "Ошибка модели" : "Модель не загружена";
  ui.modelBadge.classList.toggle("ready", current.status === "ready");
  ui.modelBadge.classList.toggle("error", current.status === "error");
  ui.modelBadge.title = current.status === "error" ? userFacingModelError(current.error) : voice.label;
  const inline = describeVoiceModelRow(voice, current, {
    selected: true,
    inUse,
    operationPending: modelOperations.has(voice.id)
  });
  const transferring = inline.kind === "downloading" || inline.kind === "verifying" || inline.kind === "processing";
  ui.voiceInlineDetail.textContent = transferring
    ? inline.detail
    : current.status === "error" ? "Ошибка загрузки" : "";
  ui.voiceInlineDetail.title = current.status === "error" ? userFacingModelError(current.error) : inline.detail;
  ui.voiceInlineSize.textContent = transferring ? "" : formatModelBytes(voice.sizeBytes);
  ui.voiceInlineSize.hidden = transferring;
  ui.voiceInlineAction.hidden = !inline.actionLabel || inline.action === "delete";
  ui.voiceInlineAction.textContent = inline.actionLabel;
  ui.voiceInlineAction.disabled = inline.actionDisabled || modelOperations.has(voice.id);
  ui.voiceInlineAction.title = inline.action === "delete" && (inline.actionDisabled || inUse)
    ? "Сначала выберите другой голос и остановите его использование"
    : inline.action === "delete" ? `Удалить модель ${voice.name}`
      : `Загрузить модель ${voice.name}`;
  ui.voiceInlineAction.setAttribute("aria-label", `${inline.actionLabel || "Действие"}: ${voice.name}`);
  ui.voicePreview.disabled = voicePreviewPending || current.status !== "ready";
  renderVoiceMenu();
}

function ensureVoiceMenuRows() {
  if (modelRows.size) return;
  for (const model of Object.values(VOICE_MODELS)) {
    const row = document.createElement("div");
    row.className = "voice-model-row";
    const choice = document.createElement("button");
    choice.type = "button";
    choice.className = "voice-option-main";
    choice.setAttribute("role", "menuitemradio");
    const language = document.createElement("span");
    language.className = "voice-language";
    language.textContent = voiceLanguageLabel(model);
    language.hidden = !language.textContent;
    const name = document.createElement("span");
    name.className = "voice-option-name";
    name.textContent = shortVoiceModelName(model);
    choice.append(language, name);
    const side = document.createElement("div");
    side.className = "voice-model-side";
    const detail = document.createElement("span");
    detail.className = "voice-model-state";
    const action = document.createElement("button");
    action.type = "button";
    action.className = "voice-model-action";
    action.setAttribute("role", "menuitem");
    action.addEventListener("click", (event) => {
      event.stopPropagation();
      void operateVoiceModel(model.id);
    });
    choice.addEventListener("click", () => void selectVoice(model.id));
    side.append(detail, action);
    row.append(choice, side);
    ui.voiceMenu.append(row);
    modelRows.set(model.id, { row, choice, name, side, detail, action });
  }
}

function renderVoiceMenu() {
  ensureVoiceMenuRows();
  const page = status.state;
  for (const model of Object.values(VOICE_MODELS)) {
    const nodes = modelRows.get(model.id);
    const inUse = page?.enabled === true && page?.voiceId === model.id;
    const selected = settings.voiceId === model.id;
    const state = stateForVoice(model.id);
    const view = describeVoiceModelRow(model, state, {
      selected,
      inUse,
      operationPending: modelOperations.has(model.id)
    });
    nodes.choice.setAttribute("aria-checked", String(selected));
    nodes.choice.disabled = voicePreviewPending || view.kind === "downloading" || view.kind === "verifying";
    nodes.choice.title = shortVoiceModelName(model);
    nodes.row.dataset.kind = view.kind;
    nodes.detail.dataset.kind = view.kind;
    nodes.detail.textContent = view.kind === "ready" ? formatModelBytes(model.sizeBytes) : view.detail;
    nodes.detail.title = view.detail;
    nodes.action.hidden = !view.action;
    nodes.action.disabled = view.actionDisabled || modelOperations.has(model.id);
    nodes.action.textContent = view.actionLabel;
    nodes.action.title = view.action === "delete" && (selected || inUse)
      ? "Сначала выберите другой голос и остановите его использование"
      : view.action === "delete" ? `Удалить модель ${model.name}` : `Загрузить модель ${model.name}`;
  }
}

async function selectVoice(voiceId) {
  if (!VOICE_MODELS[voiceId] || voiceId === settings.voiceId || voicePreviewPending) return;
  const modelState = stateForVoice(voiceId);
  if (modelState.status !== "ready") {
    closePopupMenu("voice", true);
    localActionError = "Сначала загрузите выбранную модель Piper.";
    render();
    return;
  }
  localActionError = "";
  settings = normalizeSettings({ ...settings, voiceId });
  await chrome.storage.local.set({ settings });
  closePopupMenu("voice", true);
  try { await send("SETTINGS", { settings }); } catch { /* The saved voice applies when the YouTube tab reconnects. */ }
  render();
  void refresh();
}

async function operateVoiceModel(voiceId) {
  if (!VOICE_MODELS[voiceId] || modelOperations.has(voiceId)) return;
  const current = stateForVoice(voiceId);
  const action = current.status === "ready" ? "MODEL_DELETE" : "MODEL_DOWNLOAD";
  if (action === "MODEL_DELETE" && voiceId === settings.voiceId) {
    localActionError = "Сначала выберите другую модель Piper, затем удалите эту.";
    render();
    return;
  }
  localActionError = "";
  modelOperations.add(voiceId);
  renderVoiceMenu();
  try {
    const result = await send(action, { voiceId });
    if (result?.ok === false || result?.error) {
      status.modelStates[voiceId] = result.modelState ?? { status: "error", error: result.error || "Действие не выполнено." };
      localActionError = action === "MODEL_DELETE"
        ? "Не удалось удалить файлы модели. Остановите её использование и повторите попытку."
        : userFacingModelError(result.error);
    } else if (action === "MODEL_DOWNLOAD") {
      status.modelStates[voiceId] = result?.status ? result : { status: "checking", voiceId };
    } else {
      status.modelStates[voiceId] = { status: "not_loaded", voiceId };
    }
  } catch {
    status.modelStates[voiceId] = { status: "error", error: "Не удалось выполнить действие с моделью. Повторите попытку." };
  } finally {
    modelOperations.delete(voiceId);
    if (voiceId === settings.voiceId) status.modelState = status.modelStates[voiceId];
    render();
    void refresh();
  }
}

function formatStatsCount(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value).toLocaleString("ru-RU")
    : "Ожидание данных";
}

function renderStatistics(page, hasVideo) {
  ui.statsEmpty.hidden = hasVideo;
  el("stats-content").hidden = !hasVideo;
  if (!hasVideo) return;

  const title = String(page.videoTitle || "YouTube").replace(/\s+/g, " ");
  updateMarqueeTitle(el("stats-video-title"), el("stats-title-text"), el("stats-title-copy"), el("stats-title-track"), title, String(page.videoTitle || title));
  ui.statsSource.textContent = page.source === "file" ? "Файл" : "YouTube";
  ui.statsSourceCueCount.textContent = page.trackFound ? formatStatsCount(page.sourceCueCount) : page.trackPending ? "Получение…" : "Нет данных";
  ui.statsPhraseCount.textContent = page.trackFound ? formatStatsCount(page.speechPhraseCount) : page.trackPending ? "Подготовка…" : "Нет данных";
  ui.statsCompletedCount.textContent = page.trackFound ? formatStatsCount(page.completedSpeechPhraseCount) : "—";
  const voice = getVoiceModel(page.voiceId ?? settings.voiceId);
  ui.statsVoice.textContent = `Piper · ${voice.id.split("-")[1]}`;
  ui.statsVoice.title = voice.label;

  const rate = page.playbackRate;
  ui.statsPlaybackRate.textContent = typeof rate === "number" && Number.isFinite(rate)
    ? `${rate.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×`
    : "Ожидание видео";
  const speechScale = page.speaking === true ? Number(page.speakingLengthScale) : Number.NaN;
  ui.statsSpeechSpeed.textContent = Number.isFinite(speechScale) && speechScale > 0
    ? `${speechScale.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}×`
    : "Нет активной реплики";
  ui.statsSubtitleStatus.classList.toggle("is-error", !page.trackFound && Boolean(page.error));
  ui.statsSubtitleStatus.textContent = page.trackPending
    ? "Получаются и обрабатываются"
    : page.trackFound
      ? "Готовы"
      : uploadPending && page.source === "file"
        ? "Подготавливаются"
        : page.error
          ? String(page.error)
          : page.source === "file"
            ? "Файл пока не готов"
            : "Ожидается дорожка YouTube";
  ui.statsSubtitleStatus.title = ui.statsSubtitleStatus.textContent;
}

function activeMenuItems(menu) {
  return [...menu.querySelectorAll('button:not(:disabled):not([hidden])')];
}

function closePopupMenu(name = openMenu, restoreFocus = false) {
  if (!name) return;
  const menu = name === "voice" ? ui.voiceMenu : ui.sourceMenu;
  const toggle = name === "voice" ? ui.voiceMenuToggle : ui.sourceMenuToggle;
  menu.hidden = true;
  toggle.setAttribute("aria-expanded", "false");
  openMenu = null;
  if (restoreFocus) toggle.focus();
}

function positionPopupMenu(toggle, menu) {
  const rect = toggle.getBoundingClientRect();
  if (menu === ui.voiceMenu) {
    menu.style.width = `${Math.round(rect.width)}px`;
    menu.style.minWidth = `${Math.round(rect.width)}px`;
  }
  menu.style.maxHeight = "min(260px, calc(100vh - 16px))";
  menu.style.left = "8px";
  menu.style.top = "8px";
  const width = Math.min(menu.offsetWidth, window.innerWidth - 16);
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  const height = Math.min(menu.scrollHeight, window.innerHeight - 16);
  const below = window.innerHeight - rect.bottom - 8;
  const above = rect.top - 8;
  const placeBelow = below >= Math.min(height, 140) || below >= above;
  const available = placeBelow ? below : above;
  const visibleHeight = Math.max(80, Math.min(height, available));
  const top = placeBelow ? Math.min(window.innerHeight - visibleHeight - 8, rect.bottom + 4)
    : Math.max(8, rect.top - visibleHeight - 4);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.style.maxHeight = `${visibleHeight}px`;
}

async function loadModelStates() {
  if (modelStateCheckPromise) return modelStateCheckPromise;
  modelStateCheckPromise = (async () => {
    for (const model of Object.values(VOICE_MODELS)) {
      if (modelOperations.has(model.id)) continue;
      try {
        const result = await send("GET_MODEL_STATE", { voiceId: model.id });
        if (result?.status) status.modelStates[model.id] = result;
        else if (!status.modelStates[model.id]) status.modelStates[model.id] = { status: "not_loaded", voiceId: model.id };
      } catch {
        if (!status.modelStates[model.id]) status.modelStates[model.id] = { status: "error", voiceId: model.id, error: "Не удалось проверить состояние модели." };
      }
      if (model.id === settings.voiceId && status.modelStates[model.id]) status.modelState = status.modelStates[model.id];
      renderModel();
    }
  })().finally(() => { modelStateCheckPromise = null; });
  return modelStateCheckPromise;
}

function openPopupMenu(name) {
  if (openMenu === name) {
    closePopupMenu(name);
    return;
  }
  closePopupMenu();
  const menu = name === "voice" ? ui.voiceMenu : ui.sourceMenu;
  const toggle = name === "voice" ? ui.voiceMenuToggle : ui.sourceMenuToggle;
  menu.hidden = false;
  toggle.setAttribute("aria-expanded", "true");
  openMenu = name;
  const anchor = name === "voice" ? ui.voiceMenuToggle.closest(".voice-choice-control") : toggle;
  positionPopupMenu(anchor ?? toggle, menu);
  const selected = menu.querySelector('[aria-checked="true"]:not(:disabled)') ?? activeMenuItems(menu)[0];
  if (selected) {
    for (const item of activeMenuItems(menu)) item.tabIndex = item === selected ? 0 : -1;
    selected.focus();
  }
  if (name === "voice") void loadModelStates();
}

for (const [name, toggle, menu] of [
  ["voice", ui.voiceMenuToggle, ui.voiceMenu],
  ["source", ui.sourceMenuToggle, ui.sourceMenu]
]) {
  toggle.addEventListener("click", () => openPopupMenu(name));
  menu.addEventListener("keydown", (event) => {
    const items = activeMenuItems(menu);
    const current = items.indexOf(document.activeElement);
    if (event.key === "Escape") {
      event.preventDefault();
      closePopupMenu(name, true);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const next = items[(Math.max(0, current) + delta + items.length) % items.length];
      for (const item of items) item.tabIndex = item === next ? 0 : -1;
      next?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const next = event.key === "Home" ? items[0] : items.at(-1);
      for (const item of items) item.tabIndex = item === next ? 0 : -1;
      next?.focus();
    }
  });
}

document.addEventListener("pointerdown", (event) => {
  if (!openMenu) return;
  const menu = openMenu === "voice" ? ui.voiceMenu : ui.sourceMenu;
  const toggle = openMenu === "voice" ? ui.voiceMenuToggle : ui.sourceMenuToggle;
  if (!menu.contains(event.target) && !toggle.contains(event.target)) closePopupMenu(openMenu);
});
window.addEventListener("resize", () => {
  if (openMenu === "voice") positionPopupMenu(ui.voiceMenuToggle.closest(".voice-choice-control") ?? ui.voiceMenuToggle, ui.voiceMenu);
  if (openMenu === "source") positionPopupMenu(ui.sourceMenuToggle, ui.sourceMenu);
});

function render() {
  applyAccent(document.documentElement.style, settings.accentColor);
  const page = status.state;
  const model = stateForVoice(settings.voiceId) ?? status.modelState ?? page?.modelState;
  const modelReady = model?.status === "ready";
  const hasVideo = page?.videoFound === true;
  const integrationUnavailable = page?.integrationStatus === "unavailable";
  const trackAvailable = page?.trackFound === true && page?.trackPending !== true;
  const enabled = page?.enabled === true;
  const videoContext = String(page?.videoId ?? page?.videoTitle ?? "");
  if (operations.setContext(videoContext)) notifications.clear();
  const nextExportContext = JSON.stringify([page?.videoId ?? page?.videoTitle, page?.source, page?.trackKey, page?.trackLabel, trackAvailable]);
  if (nextExportContext !== exportContext) {
    exportContext = nextExportContext;
    localActionError = "";
  }

  ui.toggle.setAttribute("aria-pressed", String(enabled));
  ui.toggleLabel.textContent = enabled ? "Включена" : "Выключена";
  ui.toggle.setAttribute("aria-label", enabled ? "Выключить озвучку" : "Включить озвучку");

  const videoTitle = integrationUnavailable
    ? "YouTube не подключён"
    : hasVideo
      ? String(page.videoTitle || "YouTube").replace(/\s+/g, " ")
      : "Откройте youtube.com/watch";
  updateVideoTitle(videoTitle, hasVideo ? String(page.videoTitle || "YouTube") : "");
  renderStatistics(page, hasVideo);
  setDot(ui.videoState, hasVideo);
  ui.bufferValue.textContent = hasVideo
    ? `${page.queueCount ?? 0} из ${page.queueLimit ?? settings.bufferSize}` : "—";
  ui.subtitleValue.textContent = integrationUnavailable
    ? "Нет связи"
    : page?.trackPending
      ? "Загрузка"
    : trackAvailable
      ? `Готово: ${pluralizeCueCount(page.cueCount)}`
      : page?.error ? "Ошибка" : "Ожидание";
  ui.subtitleValue.title = trackAvailable ? String(page.trackLabel || "Выбранная дорожка") : "";
  const languageBadge = subtitleLanguageBadge(page);
  ui.subtitleLanguage.hidden = !languageBadge;
  ui.subtitleLanguage.textContent = languageBadge?.text ?? "";
  ui.subtitleLanguage.title = languageBadge?.title ?? "";
  if (languageBadge) ui.subtitleLanguage.setAttribute("aria-label", languageBadge.title);
  else ui.subtitleLanguage.removeAttribute("aria-label");
  ui.subtitleState.classList.toggle("ready", trackAvailable);
  ui.subtitleState.classList.toggle("error", !trackAvailable && Boolean(page?.error));
  ui.exportButton.disabled = exportPending || !trackAvailable;
  const fileAvailable = page?.fileAvailable === true;
  const selectedFile = page?.source === "file";
  ui.sourceYoutube.setAttribute("aria-checked", String(!selectedFile));
  ui.sourceYoutube.title = !selectedFile ? "Текущий источник — YouTube" : "Переключить на субтитры YouTube";
  ui.sourceFile.setAttribute("aria-checked", String(selectedFile));
  ui.sourceFile.disabled = !fileAvailable || uploadPending;
  ui.sourceFile.title = fileAvailable
    ? `Использовать файл «${String(page?.fileName ?? "").slice(0, 100)}»`
    : "Сначала загрузите файл SRT или VTT";
  ui.uploadSubtitles.disabled = uploadPending;
  ui.uploadSubtitles.textContent = fileAvailable ? "Заменить" : "Загрузить";
  ui.uploadSubtitles.title = fileAvailable ? "Заменить файл субтитров" : "Загрузить файл субтитров SRT или VTT";
  const fileName = String(page?.fileName ?? "");
  ui.sourceFileLabel.textContent = fileAvailable ? truncateSubtitleFilename(fileName) : "Файл не выбран (SRT, VTT)";
  ui.sourceFileLabel.title = fileAvailable ? fileName : "";
  const activeSourceLabel = selectedFile ? fileName : "YouTube · Автоопределение";
  const sourceName = splitSubtitleFilename(selectedFile ? fileName : activeSourceLabel);
  ui.sourceLabel.textContent = sourceName.name;
  ui.sourceExtension.textContent = sourceName.extension;
  const sourceCount = formatSourceCueCount(page);
  ui.sourceCueCount.textContent = sourceCount;
  ui.sourceCueCount.hidden = !sourceCount;
  ui.sourceLabel.title = activeSourceLabel;
  ui.exportSourceLabel.textContent = activeSourceLabel;
  ui.exportSourceLabel.title = activeSourceLabel;
  ui.exportButton.setAttribute("aria-label", selectedFile ? `Экспорт субтитров из файла ${fileName}` : "Экспорт субтитров YouTube");

  renderStatusMessage(page, model);

  ui.toggle.disabled = actionPending;
  ui.voiceMenuToggle.disabled = voicePreviewPending;
  ui.voicePreview.disabled = voicePreviewPending || !modelReady;
  ui.voicePreview.setAttribute("aria-busy", String(voicePreviewPending));
  ui.voicePreview.setAttribute("aria-label", voicePreviewPending
    ? "Воспроизводится проверочная фраза"
    : "Прослушать выбранный голос");
  ui.voicePreview.title = voicePreviewPending
    ? "Сейчас звучит проверочная фраза"
    : modelReady
      ? "Прослушать выбранный голос"
      : "Сначала загрузите модель выбранного голоса";
  renderDuckLevel();
  renderSpeechVolume();
  renderExportFormat();
  renderModel();
}

async function refresh() {
  try {
    const response = await send("GET_STATUS");
    status = {
      state: response?.state ?? null,
      modelState: response?.modelState ?? response?.state?.modelState ?? { status: "not_loaded", percent: 0 },
      modelStates: response?.modelStates ?? {}
    };
  } catch {
    status = { state: null, modelState: { status: "not_loaded", percent: 0 }, modelStates: {} };
  }
  render();
}

async function persistSettings() {
  settings = normalizeSettings({
    ...settings,
    voiceId: settings.voiceId,
    bufferSize: Number(ui.buffer.value),
    prepareWhilePaused: ui.prepareWhilePaused.checked,
    duckingEnabled: ui.duckEnabled.checked,
    duckLevel: Number(ui.duckLevel.value),
    speechVolume: Number(ui.speechVolume.value),
    showNotifications: ui.showNotifications.checked,
    lagWarningThresholdSeconds: Number(ui.lagWarningThreshold.value),
    minimumVideoRate: Number(ui.minimumVideoRate.value),
    accentColor: ui.accentColor.querySelector('input[name="accent-color"]:checked')?.value,
    omitSquareBrackets: ui.omitSquare.checked,
    omitRoundBrackets: ui.omitRound.checked,
    normalizeSubtitles: ui.normalizeSubtitles.checked,
    rememberSubtitles: ui.rememberSubtitles.disabled ? settings.rememberSubtitles : ui.rememberSubtitles.checked
  });
  syncNewSettings();
  ui.duckValue.value = settings.duckLevel + "%";
  render();
  await chrome.storage.local.set({ settings });
  try { await send("SETTINGS", { settings }); } catch { /* The stored choice applies on the next YouTube tab. */ }
  void refresh();
}

ui.statusDetailsToggle.addEventListener("click", () => {
  statusDetailsExpanded = ui.statusDetailsToggle.getAttribute("aria-expanded") !== "true";
  ui.statusDetailsToggle.setAttribute("aria-expanded", String(statusDetailsExpanded));
  ui.statusDetailsToggle.textContent = statusDetailsExpanded ? "Свернуть" : "Подробнее";
  ui.statusDetails.hidden = !statusDetailsExpanded;
});

ui.toggle.addEventListener("click", async () => {
  if (actionPending) return;
  actionPending = true;
  render();
  const enabled = status.state?.enabled === true;
  try {
    const result = await send("CONTROL", { action: enabled ? "disable" : "enable" });
    if (result?.state) status.state = result.state;
    if (result?.error) status.state = { ...(status.state ?? {}), error: result.error };
  } catch {
    status.state = { ...(status.state ?? {}), error: "Не удалось связаться со вкладкой. Откройте видео YouTube." };
  }
  actionPending = false;
  await refresh();
});

ui.voicePreview.addEventListener("click", async () => {
  if (voicePreviewPending) return;
  voicePreviewPending = true;
  voicePreviewToken = globalThis.crypto?.randomUUID?.() ?? `preview-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  localActionError = "";
  const token = voicePreviewToken;
  render();
  try {
    const response = await send("VOICE_PREVIEW", {
      token,
      voiceId: settings.voiceId,
      speechVolume: settings.speechVolume
    });
    if (!response?.ok) throw new Error(response?.error || "Не удалось воспроизвести проверочную фразу.");
  } catch (error) {
    if (voicePreviewToken === token) {
      localActionError = String(error?.message ?? "Не удалось воспроизвести выбранный голос.");
    }
  } finally {
    if (voicePreviewToken === token) {
      voicePreviewPending = false;
      voicePreviewToken = "";
      render();
    }
  }
});

ui.voiceInlineAction.addEventListener("click", (event) => {
  event.stopPropagation();
  void operateVoiceModel(settings.voiceId);
});

window.addEventListener("pagehide", () => {
  if (voicePreviewToken) void send("VOICE_PREVIEW_CANCEL", { token: voicePreviewToken }).catch(() => {});
});

ui.exportButton.addEventListener("click", () => {
  if (exportPending || status.state?.trackFound !== true) return;
  closePopupMenu();
  ui.exportDialogError.hidden = true;
  ui.exportDialogError.textContent = "";
  ui.exportSourceLabel.textContent = status.state?.source === "file"
    ? String(status.state?.fileName || "Файл субтитров")
    : "YouTube · Автоопределение";
  ui.exportSourceLabel.title = ui.exportSourceLabel.textContent;
  ui.exportSourceIcon.querySelector("use")?.setAttribute("href", status.state?.source === "file" ? "#i-file" : "#i-video");
  syncExportNormalization();
  ui.exportDialog.showModal();
});
function cancelExportDialog() {
  exportAttemptId += 1;
  operations.invalidate();
  ui.exportDialog.close();
}
ui.exportDialogClose.addEventListener("click", cancelExportDialog);
ui.exportCancel.addEventListener("click", cancelExportDialog);
ui.exportDialog.addEventListener("cancel", () => { exportAttemptId += 1; operations.invalidate(); });
ui.exportDownload.addEventListener("click", async () => {
  if (exportPending || status.state?.trackFound !== true) return;
  const attemptId = ++exportAttemptId;
  const operation = operations.begin();
  exportPending = true;
  ui.exportDialogError.hidden = true;
  ui.exportDialogError.textContent = "";
  ui.exportDownload.disabled = true;
  ui.exportDownload.textContent = "Подготавливаем файл…";
  render();
  try {
    const format = ui.exportFormat.value;
    const response = await send("EXPORT_SUBTITLES", {
      format,
      includeTimestamps: ui.timestamps.checked,
      originalCues: ui.exportOriginalCues.checked,
      normalize: ui.exportNormalize.checked && !ui.exportOriginalCues.checked
    });
    if (!operations.valid(operation) || attemptId !== exportAttemptId || !ui.exportDialog.open) return;
    if (!response?.ok) throw new Error(response?.error || "Не удалось получить выбранную дорожку.");
    const file = serializeSubtitles({ ...response, format, includeTimestamps: ui.timestamps.checked });
    const url = URL.createObjectURL(new Blob([file.content], { type: file.mime }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = makeSubtitleFilename(response.videoTitle, response.trackLabel, format);
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    ui.exportDialog.close();
    notify("normal", "Скачивание субтитров начато.", anchor.download);
  } catch (error) {
    if (operations.valid(operation) && attemptId === exportAttemptId && ui.exportDialog.open) {
      ui.exportDialogError.textContent = String(error?.message ?? "Не удалось скачать субтитры.");
      ui.exportDialogError.hidden = false;
    }
  } finally {
    exportPending = false;
    ui.exportDownload.disabled = false;
    ui.exportDownload.innerHTML = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-download"></use></svg>Скачать субтитры';
    render();
  }
});

async function changeSource(source) {
  closePopupMenu("source", true);
  if (status.state?.source === source || (source === "file" && !status.state?.fileAvailable)) return;
  const operation = operations.begin();
  try {
    const response = await send("SELECT_SUBTITLE_SOURCE", { source });
    if (!operations.valid(operation)) return;
    if (!response?.ok) throw new Error(response?.error || "Не удалось переключить источник субтитров.");
    status.state = response.state ?? status.state;
    notify("normal", source === "file" ? "Выбраны субтитры из файла." : "Выбраны субтитры YouTube.");
  } catch (error) {
    if (operations.valid(operation)) notify("error", "Не удалось переключить источник субтитров.", String(error?.message ?? error));
  }
  render();
}
ui.sourceYoutube.addEventListener("click", () => void changeSource("youtube"));
ui.sourceFile.addEventListener("click", () => void changeSource("file"));

ui.uploadSubtitles.addEventListener("click", () => {
  if (uploadPending) return;
  uploadVideoId = String(status.state?.videoId ?? "");
  closePopupMenu("source", true);
  ui.subtitleFileInput.click();
});

ui.subtitleFileInput.addEventListener("change", async () => {
  const file = ui.subtitleFileInput.files?.[0];
  if (!file) return;
  uploadPending = true;
  const operation = operations.begin();
  notify("processing", "Проверяем файл субтитров…");
  render();
  let safeError = "";
  let stage = "read";
  try {
    if (!/\.(srt|vtt)$/i.test(file.name)) {
      safeError = "Поддерживаются только файлы SRT и VTT.";
      return;
    }
    if (file.size > 5_000_000) {
      safeError = "Файл слишком большой. Максимальный размер — 5 МБ.";
      return;
    }
    const text = await file.text();
    if (!operations.valid(operation)) return;
    stage = "import";
    const response = await send("IMPORT_SUBTITLE_FILE", {
      filename: file.name,
      byteSize: file.size,
      text,
      videoId: uploadVideoId
    });
    if (!operations.valid(operation)) return;
    if (!response?.ok) {
      safeError = response?.error || "Не удалось загрузить файл субтитров.";
      return;
    }
    status.state = response.state ?? status.state;
    stage = "display";
    notify("success", "Файл субтитров загружен.", file.name);
  } catch (error) {
    console.error("SubVo: subtitle upload failed at " + stage, error);
    if (stage === "display") {
      // The controller already committed the import. Do not report a failed read.
      notifications.clear();
    } else {
      safeError = stage === "read"
        ? "Не удалось прочитать файл субтитров. Попробуйте выбрать файл ещё раз."
        : "Не удалось передать файл расширению. Проверьте подключение к YouTube.";
    }
  } finally {
    uploadPending = false;
    uploadVideoId = "";
    ui.subtitleFileInput.value = "";
    if (operations.valid(operation) && safeError) notify("error", "Не удалось загрузить файл субтитров.", safeError);
    else if (operations.valid(operation) && notifications.current?.kind === "processing") notifications.clear();
    render();
  }
});

for (const control of [ui.buffer, ui.prepareWhilePaused, ui.duckEnabled, ui.duckLevel, ui.showNotifications, ui.lagWarningThreshold, ui.minimumVideoRate, ui.accentColor, ui.omitSquare, ui.omitRound, ui.normalizeSubtitles, ui.rememberSubtitles]) {
  control.addEventListener("change", () => void persistSettings());
}
ui.duckLevel.addEventListener("input", renderDuckLevel);
ui.speechVolume.addEventListener("input", () => {
  settings = normalizeSettings({ ...settings, speechVolume: Number(ui.speechVolume.value) });
  renderSpeechVolume();
  void send("SETTINGS", { settings });
});
ui.speechVolume.addEventListener("change", () => void persistSettings());


for (const [id, [label, color]] of Object.entries(ACCENT_THEMES)) {
  const swatch = document.createElement("label");
  swatch.className = "accent-swatch";
  swatch.title = label;
  const input = document.createElement("input");
  input.className = "accent-radio";
  input.type = "radio";
  input.name = "accent-color";
  input.value = id;
  input.setAttribute("aria-label", label);
  const dot = document.createElement("span");
  dot.className = "accent-dot";
  dot.style.setProperty("--swatch-color", color);
  const check = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  check.setAttribute("viewBox", "0 0 24 24");
  check.setAttribute("aria-hidden", "true");
  check.classList.add("accent-check");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "m5 12 4 4L19 6");
  check.append(path);
  swatch.append(input, dot, check);
  ui.accentColor.append(swatch);
}
function syncNewSettings() {
  ui.minimumVideoRate.value = String(settings.minimumVideoRate);
  el("accent-color-name").textContent = ACCENT_THEMES[settings.accentColor]?.[0] ?? ACCENT_THEMES.purple[0];
  for (const radio of ui.accentColor.querySelectorAll('input[name="accent-color"]')) {
    radio.checked = radio.value === settings.accentColor;
  }
  ui.omitSquare.checked = settings.omitSquareBrackets;
  ui.omitRound.checked = settings.omitRoundBrackets;
  ui.normalizeSubtitles.checked = settings.normalizeSubtitles;
  ui.prepareWhilePaused.checked = settings.prepareWhilePaused;
  ui.rememberSubtitles.checked = subtitleStorageSupported === true && settings.rememberSubtitles;
  ui.rememberSubtitles.disabled = subtitleStorageSupported !== true;
  el("remember-subtitles-row").title = subtitleStorageSupported === false
    ? "Текущий браузер не поддерживает сохранение субтитров" : "";
}
ui.dismissError.addEventListener("click", () => { if (notifications.current?.kind === "error") notifications.dismiss(); else errorDismissal.dismiss(); render(); });
ui.aboutOpen.addEventListener("click", () => {
  closePopupMenu();
  ui.aboutDialog.showModal();
});
function closeAboutDialog() {
  if (ui.aboutDialog.open) ui.aboutDialog.close();
}
ui.aboutDialogClose.addEventListener("click", closeAboutDialog);
ui.aboutDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeAboutDialog();
});
const openTelegram = () => void chrome.tabs.create({ url: TELEGRAM_URL });
el("telegram").addEventListener("click", openTelegram);
ui.aboutTelegram.addEventListener("click", openTelegram);
el("reset-settings").addEventListener("click", async () => {
  if (!confirm("Сбросить настройки к значениям по умолчанию?")) return;
  settings = normalizeSettings();
  await chrome.storage.local.set({ settings });
  try { await send("SETTINGS", { settings }); } catch { /* Stored for the next connected tab. */ }
});

window.addEventListener("pagehide", () => notifications.clear());

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === statusStorageArea && (changes.modelState || Object.keys(changes).some((key) => key.startsWith("modelState-") || key.startsWith("tabState-")))) {
    void refresh();
  }
  if (area === "local" && changes.settings?.newValue) {
    settings = normalizeSettings({ ...DEFAULT_SETTINGS, ...changes.settings.newValue });
    syncNewSettings();
    ui.buffer.value = String(settings.bufferSize);
    ui.duckEnabled.checked = settings.duckingEnabled;
    ui.duckLevel.value = String(settings.duckLevel);
    ui.showNotifications.checked = settings.showNotifications;
    ui.lagWarningThreshold.value = String(settings.lagWarningThresholdSeconds);
    ui.speechVolume.value = String(settings.speechVolume);
    ui.duckValue.value = settings.duckLevel + "%";
    render();
  }
});

void chrome.storage.local.get(["settings", "subtitleExportFormat"]).then(async ({ settings: stored, subtitleExportFormat }) => {
  settings = normalizeSettings({ ...DEFAULT_SETTINGS, ...(stored ?? {}) });
  if (JSON.stringify(stored) !== JSON.stringify(settings)) {
    await chrome.storage.local.set({ settings });
  }
  const savedExportFormat = normalizeExportFormat(subtitleExportFormat);
  ui.exportFormat.value = savedExportFormat;
  lastTimestampFormat = savedExportFormat;
  if (savedExportFormat !== subtitleExportFormat) {
    await chrome.storage.local.set({ subtitleExportFormat: savedExportFormat });
  }
  renderExportFormat();
  syncNewSettings();
  ui.buffer.value = String(settings.bufferSize);
  ui.duckEnabled.checked = settings.duckingEnabled;
  ui.duckLevel.value = String(settings.duckLevel);
  ui.showNotifications.checked = settings.showNotifications;
  ui.lagWarningThreshold.value = String(settings.lagWarningThresholdSeconds);
  ui.speechVolume.value = String(settings.speechVolume);
  ui.duckValue.value = settings.duckLevel + "%";
  void refresh();
});
void send("SUBTITLE_SESSION_SUPPORT").then(response => {
  subtitleStorageSupported = response?.supported === true;
  syncNewSettings();
}).catch(() => {
  subtitleStorageSupported = false;
  syncNewSettings();
});
render();
