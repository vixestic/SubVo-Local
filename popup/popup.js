/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { t, message as uiMessage, messageKey, displayMessage, formatNumber, countLabel, getLocale, voiceDisplayName, localizeDom, privacyDocument } from "../src/shared/i18n.js";
import { installLanguageSwitcher } from "../src/popup/language-switcher.js";
import { ACCENT_THEMES, applyAccent, TELEGRAM_URL } from "../src/popup/themes.js";
import { DEFAULT_VOICE_ID, getVoiceModel, normalizeSettings, VOICE_MODELS } from "../src/shared/protocol.js";
import { hasSubtitleDataConsent, SUBTITLE_DATA_CONSENT_KEY, SUBTITLE_DATA_CONSENT_MESSAGE, SUBTITLE_DATA_CONSENT_VERSION } from "../src/shared/data-consent.js";
import { subtitleLanguageBadge } from "../src/shared/subtitle-language.js";
import { makeSubtitleFilename, serializeSubtitles } from "../src/export/subtitles.js";
import { chooseStatusMessage, ErrorDismissal, NotificationStore, OperationGuard } from "../src/popup/status-message.js";
import { withUiTimeout } from "../src/popup/model-state-request.js";
import { normalizeExportFormat, updateExportTimestampState } from "../src/popup/export-dialog-state.js";
import { formatSourceCueCount, splitSubtitleFilename } from "../src/popup/subtitle-source-label.js";
import { getVideoTitleMotion, VIDEO_TITLE_END_PAUSE_MS, VIDEO_TITLE_START_DELAY_MS } from "../src/popup/video-title-motion.js";
import { describeVoiceModelRow, formatModelBytes, groupVoiceModelsByLanguage, shortVoiceModelName, truncateSubtitleFilename, userFacingModelError, modelErrorMessage, voiceLanguageLabel } from "../src/popup/model-menu.js";

const scope = "SubVoLocal";
const DEFAULT_SETTINGS = normalizeSettings();
const statusStorageArea = chrome.storage.session ? "session" : "local";

const el = (id) => document.getElementById(id);
const ui = {
  aboutOpen: el("about-open"), aboutDialog: el("about-dialog"), aboutDialogClose: el("about-dialog-close"),
  aboutVersion: el("about-version"), aboutTelegram: el("about-telegram"),
  dataConsentDialog: el("data-consent-dialog"), dataConsentClose: el("data-consent-close"),
  dataConsentCheckbox: el("data-consent-checkbox"), dataConsentContinue: el("data-consent-continue"),
  dataConsentRefuse: el("data-consent-refuse"), dataConsentError: el("data-consent-error"),
  dataConsentNotice: el("data-consent-notice"), dataConsentOpen: el("data-consent-open"), dataConsentRevoke: el("data-consent-revoke"),
  minimumVideoRate: el("minimum-video-rate"), accentColor: el("accent-color"),
  omitSquare: el("omit-square"), omitRound: el("omit-round"), dismissError: el("dismiss-error"),
  normalizeSubtitles: el("normalize-subtitles"),
  prepareWhilePaused: el("prepare-while-paused"),
  rememberSubtitles: el("remember-subtitles"),
  toggle: el("toggle-voice"), toggleLabel: el("toggle-label"),
  status: el("status-message"), statusText: el("status-text"), statusAction: el("status-action"),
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
el("data-consent-privacy").href = chrome.runtime.getURL("PRIVACY.md");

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
  if (type === "error" && !messageKey(text)) {
    details ||= String(text);
    text = uiMessage("error.unexpected");
  }
  notifications.publish({ type, text, details, lifetime: type === "error" || type === "processing" ? 0 : 5000 });
}
let statusMessageId = "";
let statusDetailsExpanded = false;
const marqueeStates = new WeakMap();
let videoTitleAnimation = null;
let videoTitleAnimationTimer = null;
let uploadVideoId = "";
let uploadPending = false;
let dataConsentGranted = false;
let pendingConsentFilePicker = false;
let consentWritePromise = Promise.resolve();
const modelOperations = new Set();
const modelDownloadsInProgress = new Set();
const modelRows = new Map();
const modelStateCheckPromises = new Map();
const modelStateRevisions = new Map();
let statusRefreshSequence = 0;
let openMenu = null;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function updateDataConsentUi() {
  ui.dataConsentNotice.hidden = dataConsentGranted;
  ui.dataConsentRevoke.disabled = !dataConsentGranted;
}

function openDataConsent({ resumeFilePicker = false } = {}) {
  if (dataConsentGranted) return false;
  pendingConsentFilePicker ||= resumeFilePicker;
  ui.dataConsentCheckbox.checked = false;
  ui.dataConsentContinue.disabled = true;
  ui.dataConsentError.hidden = true;
  ui.dataConsentError.textContent = "";
  if (!ui.dataConsentDialog.open) ui.dataConsentDialog.showModal();
  updateDataConsentUi();
  return true;
}

function dismissDataConsent() {
  pendingConsentFilePicker = false;
  if (ui.dataConsentDialog.open) ui.dataConsentDialog.close();
  notify("warning", SUBTITLE_DATA_CONSENT_MESSAGE);
}

function pluralizeCueCount(value) {
  const count = Math.max(0, Math.trunc(Number(value) || 0));
  return countLabel("cue", count);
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
    ? t("m003")
    : t("m004");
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
    ? t("m005")
    : t("m006");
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
  ui.statusAction.hidden = message.action !== "reload-youtube";

  if (message.id !== statusMessageId) {
    statusMessageId = message.id;
    statusDetailsExpanded = false;
    ui.statusText.textContent = displayMessage(message.text, { allowPlain: true });
    ui.statusDetails.textContent = displayMessage(message.details, { allowPlain: true });
    ui.statusDetails.hidden = true;
    ui.statusDetailsToggle.setAttribute("aria-expanded", "false");
    ui.statusDetailsToggle.hidden = !message.details && !statusTextOverflows(ui.statusText.textContent);
    ui.statusDetailsToggle.textContent = t("m007");
    ui.status.title = message.details ? "" : ui.statusText.textContent;
  }
  if (!isVisible && statusDetailsExpanded) {
    statusDetailsExpanded = false;
    ui.statusDetails.hidden = true;
    ui.statusDetailsToggle.setAttribute("aria-expanded", "false");
  }
}

ui.statusAction.addEventListener("click", async () => {
  if (!dataConsentGranted || status.state?.reloadYouTubeRequired !== true || ui.statusAction.disabled) return;
  ui.statusAction.disabled = true;
  try {
    const response = await send("RELOAD_YOUTUBE_PAGE");
    if (response?.ok === false) notify("error", response.error || uiMessage("m008"));
  } catch {
    notify("error", uiMessage("m008"));
  } finally {
    ui.statusAction.disabled = false;
    render();
  }
});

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
    ? (bytes / 1_000_000).toLocaleString(getLocale(), { maximumFractionDigits: 1 }) + t("m010")
    : Math.round(bytes / 1_000) + t("m011");
}

function setDot(node, state) {
  node.className = "state-dot " + (state ? "state-good" : "state-muted");
  node.setAttribute("aria-label", state ? t("m012") : t("m013"));
}

function stateForVoice(voiceId) {
  if (voiceId === settings.voiceId &&
    status.modelState?.status &&
    (!status.modelState.voiceId || status.modelState.voiceId === voiceId)) {
    return status.modelState;
  }
  return status.modelStates?.[voiceId] ?? { status: "checking", voiceId };
}

function modelStateRevision(voiceId) {
  return modelStateRevisions.get(voiceId) ?? 0;
}

function invalidateModelStateRequest(voiceId) {
  modelStateRevisions.set(voiceId, modelStateRevision(voiceId) + 1);
  modelStateCheckPromises.delete(voiceId);
}

function renderModel() {
  const voice = getVoiceModel(settings.voiceId);
  const current = stateForVoice(voice.id);
  const page = status.state;
  const inUse = page?.enabled === true && page?.voiceId === voice.id;
  ui.voiceSelectedName.textContent = voiceDisplayName(voice);
  ui.voiceSelectedLanguage.textContent = voiceLanguageLabel(voice);
  ui.voiceSelectedLanguage.hidden = !ui.voiceSelectedLanguage.textContent;
  ui.voiceSelectedName.title = `${voiceDisplayName(voice)} · ${voice.id}`;
  ui.modelBadge.className = "model-badge";
  ui.modelBadge.textContent = current.status === "ready" ? t("m014")
    : current.status === "downloading" || current.status === "verifying" ? t("m015")
      : current.status === "error" ? t("m016") : t("m017");
  ui.modelBadge.classList.toggle("ready", current.status === "ready");
  ui.modelBadge.classList.toggle("error", current.status === "error");
  ui.modelBadge.title = current.status === "error" ? userFacingModelError(current.error) : voiceDisplayName(voice);
  const inline = describeVoiceModelRow(voice, current, {
    selected: true,
    inUse,
    operationPending: modelOperations.has(voice.id)
  });
  const transferring = inline.kind === "downloading" || inline.kind === "verifying" || inline.kind === "processing";
  ui.voiceInlineDetail.textContent = transferring
    ? inline.detail
    : current.status === "error" ? t("m018") : "";
  ui.voiceInlineDetail.title = current.status === "error" ? userFacingModelError(current.error) : inline.detail;
  ui.voiceInlineSize.textContent = transferring ? "" : formatModelBytes(voice.sizeBytes);
  ui.voiceInlineSize.hidden = transferring;
  ui.voiceInlineAction.hidden = !inline.actionLabel || inline.action === "delete";
  ui.voiceInlineAction.textContent = inline.actionLabel;
  ui.voiceInlineAction.disabled = inline.actionDisabled || modelOperations.has(voice.id);
  ui.voiceInlineAction.title = inline.action === "delete" && (inline.actionDisabled || inUse)
    ? t("m019")
    : inline.action === "delete" ? t("m020", {p0: voiceDisplayName(voice)})
      : t("m021", {p0: voiceDisplayName(voice)});
  ui.voiceInlineAction.setAttribute("aria-label", `${inline.actionLabel || t("action")}: ${voiceDisplayName(voice)}`);
  ui.voicePreview.disabled = voicePreviewPending || current.status !== "ready";
  renderVoiceMenu();
}

function ensureVoiceMenuRows() {
  if (modelRows.size) return;
  const groupLabels = { RU: t("m023"), UK: t("m024"), EN: t("m025") };
  for (const group of groupVoiceModelsByLanguage(Object.values(VOICE_MODELS))) {
    const labelText = groupLabels[group.language] ?? group.language;
    const separator = document.createElement("div");
    separator.className = "voice-language-separator";
    separator.setAttribute("role", "separator");
    separator.dataset.languageGroup = group.language;
    separator.setAttribute("aria-label", labelText);
    const label = document.createElement("span");
    label.textContent = labelText;
    separator.append(label);
    ui.voiceMenu.append(separator);
    for (const [index, model] of group.voices.entries()) {
      const row = document.createElement("div");
      row.className = "voice-model-row";
      if (index === group.voices.length - 1) row.classList.add("voice-model-row--group-end");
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
      ? t("m019")
      : view.action === "delete" ? t("m027", {p0: voiceDisplayName(model)}) : t("m028", {p0: voiceDisplayName(model)});
  }
}

async function selectVoice(voiceId) {
  if (!VOICE_MODELS[voiceId] || voiceId === settings.voiceId || voicePreviewPending) return;
  const modelState = stateForVoice(voiceId);
  if (modelState.status !== "ready") {
    closePopupMenu("voice", true);
    localActionError = uiMessage("m029");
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
  if (action === "MODEL_DOWNLOAD" && !dataConsentGranted) {
    openDataConsent();
    return;
  }
  if (action === "MODEL_DELETE" && voiceId === settings.voiceId) {
    localActionError = uiMessage("m030");
    render();
    return;
  }
  localActionError = "";
  invalidateModelStateRequest(voiceId);
  modelOperations.add(voiceId);
  if (action === "MODEL_DOWNLOAD") modelDownloadsInProgress.add(voiceId);
  renderVoiceMenu();
  try {
    const result = await send(action, { voiceId });
    if (result?.cancelled) {
      status.modelStates[voiceId] = result.modelState ?? { status: "not_loaded", voiceId };
      localActionError = "";
    } else if (result?.consentRequired) {
      status.modelStates[voiceId] = result.modelState ?? { status: "not_loaded", voiceId };
      localActionError = "";
      openDataConsent();
    } else if (result?.ok === false || result?.error) {
      status.modelStates[voiceId] = result.modelState ?? { status: "error", error: result.error || uiMessage("m031") };
      localActionError = action === "MODEL_DELETE"
        ? t("m032")
        : modelErrorMessage(result.error);
    } else if (action === "MODEL_DOWNLOAD") {
      status.modelStates[voiceId] = result?.status ? result : { status: "checking", voiceId };
    } else {
      status.modelStates[voiceId] = { status: "not_loaded", voiceId };
    }
  } catch {
    status.modelStates[voiceId] = { status: "error", error: uiMessage("m033") };
  } finally {
    modelOperations.delete(voiceId);
    modelDownloadsInProgress.delete(voiceId);
    invalidateModelStateRequest(voiceId);
    if (voiceId === settings.voiceId) status.modelState = status.modelStates[voiceId];
    render();
    void refresh({ preserveModelStates: true });
    void loadModelStates({ voiceIds: [voiceId], force: true });
  }
}

function formatStatsCount(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value).toLocaleString(getLocale())
    : t("m034");
}

function renderStatistics(page, hasVideo) {
  ui.statsEmpty.hidden = hasVideo;
  el("stats-content").hidden = !hasVideo;
  if (!hasVideo) return;

  const title = String(page.videoTitle || "YouTube").replace(/\s+/g, " ");
  updateMarqueeTitle(el("stats-video-title"), el("stats-title-text"), el("stats-title-copy"), el("stats-title-track"), title, String(page.videoTitle || title));
  ui.statsSource.textContent = page.source === "file" ? t("m035") : "YouTube";
  ui.statsSourceCueCount.textContent = page.trackFound ? formatStatsCount(page.sourceCueCount) : page.trackPending ? t("m036") : t("m037");
  ui.statsPhraseCount.textContent = page.trackFound ? formatStatsCount(page.speechPhraseCount) : page.trackPending ? t("m038") : t("m037");
  ui.statsCompletedCount.textContent = page.trackFound ? formatStatsCount(page.completedSpeechPhraseCount) : "—";
  const voice = getVoiceModel(page.voiceId ?? settings.voiceId);
  ui.statsVoice.textContent = `Piper · ${voice.id.split("-")[1]}`;
  ui.statsVoice.title = voiceDisplayName(voice);

  const rate = page.playbackRate;
  ui.statsPlaybackRate.textContent = typeof rate === "number" && Number.isFinite(rate)
    ? `${rate.toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×`
    : t("m040");
  const speechScale = page.speaking === true ? Number(page.speakingLengthScale) : Number.NaN;
  ui.statsSpeechSpeed.textContent = Number.isFinite(speechScale) && speechScale > 0
    ? `${speechScale.toLocaleString(getLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}×`
    : t("m041");
  ui.statsSubtitleStatus.classList.toggle("is-error", !page.trackFound && Boolean(page.error));
  ui.statsSubtitleStatus.textContent = page.trackPending
    ? t("m042")
    : page.trackFound
      ? t("m043")
      : uploadPending && page.source === "file"
        ? t("m044")
        : page.error
          ? displayMessage(page.error)
          : page.source === "file"
            ? t("m045")
            : t("m046");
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

async function checkModelState(voiceId) {
  if (!VOICE_MODELS[voiceId] || modelOperations.has(voiceId)) return;
  const existing = modelStateCheckPromises.get(voiceId);
  if (existing) return existing;
  const revision = modelStateRevision(voiceId);
  const previousState = status.modelStates?.[voiceId];
  const promise = (async () => {
    let nextState;
    try {
      const result = await withUiTimeout(
        send("GET_MODEL_STATE", { voiceId }),
        6500,
        uiMessage("m047")
      );
      nextState = result?.status
        ? result
        : result?.error
          ? { status: "error", voiceId, error: String(result.error) }
          : { status: "not_loaded", voiceId };
    } catch (error) {
      nextState = previousState?.status && previousState.status !== "checking"
        ? previousState
        : { status: "error", voiceId, error: String(error?.message ?? uiMessage("m048")) };
    }
    if (revision !== modelStateRevision(voiceId) || modelOperations.has(voiceId)) return;
    invalidateModelStateRequest(voiceId);
    status.modelStates[voiceId] = nextState;
    if (voiceId === settings.voiceId) status.modelState = nextState;
    renderModel();
  })().finally(() => {
    if (modelStateCheckPromises.get(voiceId) === promise) modelStateCheckPromises.delete(voiceId);
  });
  modelStateCheckPromises.set(voiceId, promise);
  return promise;
}

async function loadModelStates({ onlyChecking = false, force = false, voiceIds = null } = {}) {
  const selectedIds = Array.isArray(voiceIds) ? new Set(voiceIds) : null;
  const models = Object.values(VOICE_MODELS).filter((model) => {
    if (selectedIds && !selectedIds.has(model.id)) return false;
    const currentStatus = status.modelStates?.[model.id]?.status;
    return force || !onlyChecking || !currentStatus || currentStatus === "checking";
  });
  await Promise.all(models.map((model) => checkModelState(model.id)));
}

function applyActiveModelProgress(changes) {
  let changed = false;
  for (const [key, change] of Object.entries(changes ?? {})) {
    if (!key.startsWith("modelState-")) continue;
    const voiceId = key.slice("modelState-".length);
    const next = change?.newValue;
    if (!VOICE_MODELS[voiceId] || !modelDownloadsInProgress.has(voiceId) ||
        !["downloading", "verifying"].includes(next?.status)) continue;
    const previous = stateForVoice(voiceId);
    if (previous.status === "verifying" && next.status === "downloading") continue;
    const previousLoaded = Number(previous.loaded);
    const nextLoaded = Number(next.loaded);
    if (previous.status === next.status && Number.isFinite(previousLoaded) &&
        Number.isFinite(nextLoaded) && nextLoaded < previousLoaded) continue;
    status.modelStates[voiceId] = next;
    if (voiceId === settings.voiceId) status.modelState = next;
    changed = true;
  }
  if (changed) renderModel();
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
  updateDataConsentUi();
  applyAccent(document.documentElement.style, settings.accentColor);
  const page = status.state;
  const model = stateForVoice(settings.voiceId) ?? status.modelState ?? page?.modelState;
  const modelReady = model?.status === "ready";
  const hasVideo = page?.videoFound === true;
  const integrationUnavailable = page?.integrationStatus === "unavailable";
  const trackAvailable = page?.trackFound === true && page?.trackPending !== true;
  const enabled = page?.enabled === true;
  const videoContext = String(page?.videoId ?? page?.videoTitle ?? "");
  if (dataConsentGranted && operations.setContext(videoContext)) notifications.clear();
  const nextExportContext = JSON.stringify([page?.videoId ?? page?.videoTitle, page?.source, page?.trackKey, page?.trackLabel, trackAvailable]);
  if (nextExportContext !== exportContext) {
    exportContext = nextExportContext;
    localActionError = "";
  }

  ui.toggle.setAttribute("aria-pressed", String(enabled));
  ui.toggleLabel.textContent = enabled ? t("m049") : t("m050");
  ui.toggle.setAttribute("aria-label", enabled ? t("m051") : t("m052"));

  const videoTitle = integrationUnavailable
    ? t("m053")
    : hasVideo
      ? String(page.videoTitle || "YouTube").replace(/\s+/g, " ")
      : t("m054");
  updateVideoTitle(videoTitle, hasVideo ? String(page.videoTitle || "YouTube") : "");
  renderStatistics(page, hasVideo);
  setDot(ui.videoState, hasVideo);
  ui.bufferValue.textContent = hasVideo
    ? t("m055", {p0: page.queueCount ?? 0, p1: page.queueLimit ?? settings.bufferSize}) : "—";
  ui.subtitleValue.textContent = integrationUnavailable
    ? t("m056")
    : page?.trackPending
      ? t("m057")
    : trackAvailable
      ? t("m058", {p0: pluralizeCueCount(page.cueCount)})
      : page?.error ? t("m059") : t("m060");
  ui.subtitleValue.title = trackAvailable ? String(page.trackLabel || t("m061")) : "";
  const languageBadge = subtitleLanguageBadge(page);
  ui.subtitleLanguage.hidden = !languageBadge;
  ui.subtitleLanguage.textContent = languageBadge?.text ?? "";
  ui.subtitleLanguage.title = languageBadge?.title ?? "";
  if (languageBadge) ui.subtitleLanguage.setAttribute("aria-label", languageBadge.title);
  else ui.subtitleLanguage.removeAttribute("aria-label");
  ui.subtitleState.classList.toggle("ready", trackAvailable);
  ui.subtitleState.classList.toggle("error", !trackAvailable && Boolean(page?.error));
  ui.exportButton.disabled = !dataConsentGranted || exportPending || !trackAvailable;
  const fileAvailable = page?.fileAvailable === true;
  const selectedFile = page?.source === "file";
  ui.sourceYoutube.disabled = !dataConsentGranted;
  ui.sourceYoutube.setAttribute("aria-checked", String(!selectedFile));
  ui.sourceYoutube.title = !selectedFile ? t("m062") : t("m063");
  ui.sourceFile.setAttribute("aria-checked", String(selectedFile));
  ui.sourceFile.disabled = !dataConsentGranted || !fileAvailable || uploadPending;
  ui.sourceFile.title = fileAvailable
    ? t("m064", {p0: String(page?.fileName ?? "").slice(0, 100)})
    : t("m065");
  ui.uploadSubtitles.disabled = uploadPending;
  ui.uploadSubtitles.textContent = fileAvailable ? t("m066") : t("h046");
  ui.uploadSubtitles.title = fileAvailable ? t("m068") : t("m069");
  const fileName = String(page?.fileName ?? "");
  ui.sourceFileLabel.textContent = fileAvailable ? truncateSubtitleFilename(fileName) : t("m070");
  ui.sourceFileLabel.title = fileAvailable ? fileName : "";
  const activeSourceLabel = selectedFile ? fileName : t("m071");
  const sourceName = splitSubtitleFilename(selectedFile ? fileName : activeSourceLabel);
  ui.sourceLabel.textContent = sourceName.name;
  ui.sourceExtension.textContent = sourceName.extension;
  const sourceCount = formatSourceCueCount(page);
  ui.sourceCueCount.textContent = sourceCount;
  ui.sourceCueCount.hidden = !sourceCount;
  ui.sourceLabel.title = activeSourceLabel;
  ui.exportSourceLabel.textContent = activeSourceLabel;
  ui.exportSourceLabel.title = activeSourceLabel;
  ui.exportButton.setAttribute("aria-label", selectedFile ? t("m072", {p0: fileName}) : t("m073"));

  renderStatusMessage(page, model);

  ui.toggle.disabled = !dataConsentGranted || actionPending;
  ui.voiceMenuToggle.disabled = voicePreviewPending;
  ui.voicePreview.disabled = !dataConsentGranted || voicePreviewPending || !modelReady;
  ui.voicePreview.setAttribute("aria-busy", String(voicePreviewPending));
  ui.voicePreview.setAttribute("aria-label", voicePreviewPending
    ? t("m074")
    : t("m075"));
  ui.voicePreview.title = voicePreviewPending
    ? t("m076")
    : modelReady
      ? t("m075")
      : t("m078");
  renderDuckLevel();
  renderSpeechVolume();
  renderExportFormat();
  renderModel();
}

async function refresh({ preserveModelStates = false } = {}) {
  const requestId = ++statusRefreshSequence;
  const revisionsAtRequest = new Map(Object.keys(VOICE_MODELS).map((voiceId) => [voiceId, modelStateRevision(voiceId)]));
  let response;
  try {
    response = await send("GET_STATUS");
  } catch {
    response = null;
  }
  if (requestId !== statusRefreshSequence) return;
  const incomingStates = response?.modelStates ?? {};
  const mergedStates = {};
  for (const voiceId of Object.keys(VOICE_MODELS)) {
    const current = status.modelStates?.[voiceId];
    const incoming = incomingStates[voiceId];
    const changedWhileRefreshing = modelStateRevision(voiceId) !== revisionsAtRequest.get(voiceId);
    if (modelOperations.has(voiceId) || changedWhileRefreshing || preserveModelStates) {
      if (current) mergedStates[voiceId] = current;
    } else if (incoming?.status === "checking" && current?.status && current.status !== "checking") {
      mergedStates[voiceId] = current;
    } else if (incoming?.status) {
      mergedStates[voiceId] = incoming;
    } else if (current) {
      mergedStates[voiceId] = current;
    } else {
      mergedStates[voiceId] = { status: "checking", voiceId };
    }
  }
  const selectedModel = mergedStates[settings.voiceId] ?? response?.modelState ?? response?.state?.modelState ?? { status: "not_loaded", percent: 0 };
  status = {
    state: response?.state ?? null,
    modelState: selectedModel,
    modelStates: mergedStates
  };
  render();
  if (!preserveModelStates) void loadModelStates({ onlyChecking: true });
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
  ui.statusDetailsToggle.textContent = statusDetailsExpanded ? t("m079") : t("m007");
  ui.statusDetails.hidden = !statusDetailsExpanded;
});

ui.toggle.addEventListener("click", async () => {
  if (!dataConsentGranted) { openDataConsent(); return; }
  if (actionPending) return;
  actionPending = true;
  render();
  const enabled = status.state?.enabled === true;
  try {
    const result = await send("CONTROL", { action: enabled ? "disable" : "enable" });
    if (result?.state) status.state = result.state;
    if (result?.error) status.state = { ...(status.state ?? {}), error: result.error };
  } catch {
    status.state = { ...(status.state ?? {}), error: uiMessage("m081") };
  }
  actionPending = false;
  await refresh();
});

ui.voicePreview.addEventListener("click", async () => {
  if (!dataConsentGranted) { openDataConsent(); return; }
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
    if (!response?.ok) throw new Error(response?.error || uiMessage("m082"));
  } catch (error) {
    if (voicePreviewToken === token) {
      localActionError = String(error?.message ?? uiMessage("m083"));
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
  if (!dataConsentGranted) { openDataConsent(); return; }
  if (exportPending || status.state?.trackFound !== true) return;
  closePopupMenu();
  ui.exportDialogError.hidden = true;
  ui.exportDialogError.textContent = "";
  ui.exportSourceLabel.textContent = status.state?.source === "file"
    ? String(status.state?.fileName || t("m084"))
    : t("m071");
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
  ui.exportDownload.textContent = t("m086");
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
    if (!response?.ok) throw new Error(response?.error || uiMessage("m087"));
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
    notify("normal", uiMessage("m088"), anchor.download);
  } catch (error) {
    if (operations.valid(operation) && attemptId === exportAttemptId && ui.exportDialog.open) {
      ui.exportDialogError.dataset.message = String(error?.message ?? uiMessage("m089"));
      ui.exportDialogError.textContent = displayMessage(ui.exportDialogError.dataset.message);
      ui.exportDialogError.hidden = false;
    }
  } finally {
    exportPending = false;
    ui.exportDownload.disabled = false;
    ui.exportDownload.innerHTML = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-download"></use></svg>';
    const label = document.createElement("span");
    label.dataset.i18n = "h107";
    label.textContent = t("h107");
    ui.exportDownload.append(label);
    render();
  }
});

async function changeSource(source) {
  if (!dataConsentGranted) { openDataConsent(); return; }
  closePopupMenu("source", true);
  if (status.state?.source === source || (source === "file" && !status.state?.fileAvailable)) return;
  const operation = operations.begin();
  try {
    const response = await send("SELECT_SUBTITLE_SOURCE", { source });
    if (!operations.valid(operation)) return;
    if (!response?.ok) throw new Error(response?.error || uiMessage("m091"));
    status.state = response.state ?? status.state;
    notify("normal", source === "file" ? uiMessage("m092") : uiMessage("m093"));
  } catch (error) {
    if (operations.valid(operation)) notify("error", uiMessage("m091"), String(error?.message ?? error));
  }
  render();
}
ui.sourceYoutube.addEventListener("click", () => void changeSource("youtube"));
ui.sourceFile.addEventListener("click", () => void changeSource("file"));

ui.uploadSubtitles.addEventListener("click", () => {
  if (uploadPending) return;
  if (!dataConsentGranted) { openDataConsent({ resumeFilePicker: true }); return; }
  uploadVideoId = String(status.state?.videoId ?? "");
  closePopupMenu("source", true);
  ui.subtitleFileInput.click();
});

ui.subtitleFileInput.addEventListener("change", async () => {
  const file = ui.subtitleFileInput.files?.[0];
  if (!file) return;
  try { await consentWritePromise; } catch { /* Consent storage failure is shown in its dialog. */ }
  if (!dataConsentGranted) {
    ui.subtitleFileInput.value = "";
    notify("warning", SUBTITLE_DATA_CONSENT_MESSAGE);
    render();
    return;
  }
  if (!uploadVideoId) {
    await refresh();
    uploadVideoId = String(status.state?.videoId ?? "");
  }
  if (!dataConsentGranted || !uploadVideoId) {
    ui.subtitleFileInput.value = "";
    notify("error", uiMessage("m095"));
    render();
    return;
  }
  uploadPending = true;
  const operation = operations.begin();
  notify("processing", uiMessage("m096"));
  render();
  let safeError = "";
  let stage = "read";
  try {
    if (!/\.(srt|vtt)$/i.test(file.name)) {
      safeError = uiMessage("m097");
      return;
    }
    if (file.size > 5_000_000) {
      safeError = uiMessage("m098");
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
      safeError = response?.error || uiMessage("m099");
      return;
    }
    status.state = response.state ?? status.state;
    stage = "display";
    notify("success", uiMessage("m100"), file.name);
  } catch (error) {
    console.error("SubVo: subtitle upload failed at " + stage, error);
    if (stage === "display") {
      // The controller already committed the import. Do not report a failed read.
      notifications.clear();
    } else {
      safeError = stage === "read"
        ? t("m101")
        : t("m102");
    }
  } finally {
    uploadPending = false;
    uploadVideoId = "";
    ui.subtitleFileInput.value = "";
    if (operations.valid(operation) && safeError) notify("error", uiMessage("m099"), safeError);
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
  swatch.title = t(`accent.${id}`);
  const input = document.createElement("input");
  input.className = "accent-radio";
  input.type = "radio";
  input.name = "accent-color";
  input.value = id;
  input.setAttribute("aria-label", t(`accent.${id}`));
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
  el("accent-color-name").textContent = t(`accent.${settings.accentColor}`);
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
    ? t("m104") : "";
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
ui.dataConsentCheckbox.addEventListener("change", () => {
  ui.dataConsentContinue.disabled = !ui.dataConsentCheckbox.checked;
});
ui.dataConsentClose.addEventListener("click", dismissDataConsent);
ui.dataConsentDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  dismissDataConsent();
});
ui.dataConsentRefuse.addEventListener("click", dismissDataConsent);
ui.dataConsentOpen.addEventListener("click", () => openDataConsent());
ui.dataConsentContinue.addEventListener("click", () => {
  if (!ui.dataConsentCheckbox.checked || dataConsentGranted) return;
  const resumeFilePicker = pendingConsentFilePicker;
  pendingConsentFilePicker = false;
  ui.dataConsentContinue.disabled = true;
  consentWritePromise = chrome.storage.local.set({
    [SUBTITLE_DATA_CONSENT_KEY]: {
      version: SUBTITLE_DATA_CONSENT_VERSION,
      acceptedAt: Date.now()
    }
  }).then(() => {
    dataConsentGranted = true;
    ui.dataConsentDialog.close();
    updateDataConsentUi();
    void refresh();
  }).catch((error) => {
    ui.dataConsentError.dataset.message = uiMessage("m105");
    ui.dataConsentError.textContent = t("m105");
    ui.dataConsentError.hidden = false;
    ui.dataConsentContinue.disabled = !ui.dataConsentCheckbox.checked;
    throw error;
  });
  // Open in the same user gesture; a selected file is not read until the write resolves.
  if (resumeFilePicker) ui.subtitleFileInput.click();
  void consentWritePromise.catch(() => {});
});
ui.dataConsentRevoke.addEventListener("click", async () => {
  if (!dataConsentGranted || !confirm(t("m106"))) return;
  try {
    await chrome.storage.local.remove(SUBTITLE_DATA_CONSENT_KEY);
    dataConsentGranted = false;
    status = { state: null, modelState: { status: "not_loaded", percent: 0 }, modelStates: {} };
    operations.invalidate();
    notifications.clear();
    render();
  } catch {
    notify("error", uiMessage("m107"), uiMessage("m108"));
  }
});
const openTelegram = () => void chrome.tabs.create({ url: TELEGRAM_URL });
el("telegram").addEventListener("click", openTelegram);
ui.aboutTelegram.addEventListener("click", openTelegram);
el("reset-settings").addEventListener("click", async () => {
  if (!confirm(t("m109"))) return;
  settings = normalizeSettings();
  await chrome.storage.local.set({ settings });
  try { await send("SETTINGS", { settings }); } catch { /* Stored for the next connected tab. */ }
});

window.addEventListener("pagehide", () => notifications.clear());

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[SUBTITLE_DATA_CONSENT_KEY]) {
    dataConsentGranted = hasSubtitleDataConsent(changes[SUBTITLE_DATA_CONSENT_KEY].newValue);
    if (!dataConsentGranted) {
      operations.invalidate();
      notifications.clear();
      if (ui.exportDialog.open) ui.exportDialog.close();
      if (ui.dataConsentDialog.open) ui.dataConsentDialog.close();
    }
    updateDataConsentUi();
    render();
  }
  if (area === statusStorageArea && (changes.modelState || Object.keys(changes).some((key) => key.startsWith("modelState-") || key.startsWith("tabState-")))) {
    applyActiveModelProgress(changes);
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

function applyUiLanguage() {
  localizeDom(document);
  for (const id of ["about-privacy", "data-consent-privacy"]) el(id).href = chrome.runtime.getURL(privacyDocument());
  for (const option of ui.buffer.querySelectorAll("option")) option.textContent = countLabel("phrase", option.value);
  for (const option of ui.lagWarningThreshold.querySelectorAll("option")) option.textContent = countLabel("second", option.value);
  for (const option of ui.minimumVideoRate.querySelectorAll("option")) option.textContent = formatNumber(Number(option.value), { minimumFractionDigits: 1 }) + "×";
  for (const radio of ui.accentColor.querySelectorAll("input")) {
    const label = t(`accent.${radio.value}`);
    radio.setAttribute("aria-label", label);
    radio.closest("label").title = label;
  }
  const groupKeys = { RU: "m023", UK: "m024", EN: "m025" };
  for (const separator of ui.voiceMenu.querySelectorAll("[data-language-group]")) {
    const label = t(groupKeys[separator.dataset.languageGroup]);
    separator.setAttribute("aria-label", label); separator.firstChild.textContent = label;
  }
  if (ui.exportDialogError.dataset.message) ui.exportDialogError.textContent = displayMessage(ui.exportDialogError.dataset.message);
  if (ui.dataConsentError.dataset.message) ui.dataConsentError.textContent = displayMessage(ui.dataConsentError.dataset.message);
  if (exportPending) ui.exportDownload.textContent = t("m086");
  statusMessageId = "";
  syncNewSettings();
  render();
}
const languageReady = installLanguageSwitcher({ document, chrome, onChange: applyUiLanguage,
  onError: text => notify("error", text) });

void chrome.storage.local.get(["settings", "subtitleExportFormat", SUBTITLE_DATA_CONSENT_KEY]).then(async ({ settings: stored, subtitleExportFormat, [SUBTITLE_DATA_CONSENT_KEY]: consent }) => {
  await languageReady;
  dataConsentGranted = hasSubtitleDataConsent(consent);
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
  if (!dataConsentGranted) openDataConsent();
  else {
    updateDataConsentUi();
    if (pendingConsentFilePicker) {
      pendingConsentFilePicker = false;
      if (ui.dataConsentDialog.open) ui.dataConsentDialog.close();
      ui.subtitleFileInput.click();
    }
  }
});
void send("SUBTITLE_SESSION_SUPPORT").then(response => {
  subtitleStorageSupported = response?.supported === true;
  syncNewSettings();
}).catch(() => {
  subtitleStorageSupported = false;
  syncNewSettings();
});
render();
