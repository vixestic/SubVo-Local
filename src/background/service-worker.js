/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { message as uiMessage, messageKey } from "../shared/ui-message.js";
import { DEFAULT_VOICE_ID, MESSAGE, VOICE_MODELS, normalizeSettings } from "../shared/protocol.js";
import { getContentScriptReadiness } from "../shared/content-script-readiness.js";
import { isSupportedYouTubeUrl } from "../shared/youtube-target.js";
import { youtubeVideoId } from "../shared/youtube-target.js";
import { hasSubtitleDataConsent, SUBTITLE_DATA_CONSENT_KEY, SUBTITLE_DATA_CONSENT_MESSAGE } from "../shared/data-consent.js";
import { SubtitleSessionStore } from "./subtitle-session-store.js";
import { VoiceIntentStore } from "./voice-intent-store.js";

const scope = "SubVoLocal";
const offscreenPath = "offscreen.html";
const offscreenUrl = chrome.runtime.getURL(offscreenPath);
const activeSessionKey = "activeSession";
const sessionStore = chrome.storage.session ?? chrome.storage.local;
const hasEphemeralSessionStorage = Boolean(chrome.storage.session);
const subtitleSessions = new SubtitleSessionStore(chrome.storage.session);
const voiceIntents = new VoiceIntentStore(chrome.storage.session);
let subtitlePersistenceAllowed = true;
let offscreenCreation = null;
const voicePreviewTabs = new Map();

const stateKey = (tabId) => "tabState-" + String(tabId);
const modelStateKey = (voiceId) => "modelState-" + String(voiceId);

async function getDataConsentRecord() {
  const stored = await chrome.storage.local.get(SUBTITLE_DATA_CONSENT_KEY);
  const record = stored?.[SUBTITLE_DATA_CONSENT_KEY];
  return hasSubtitleDataConsent(record) ? record : null;
}

async function hasDataConsent() {
  return Boolean(await getDataConsentRecord());
}

function consentToken(record) {
  return record ? { version: record.version, acceptedAt: record.acceptedAt } : null;
}

function sameConsentToken(record, token) {
  return Boolean(record && token && record.version === token.version && record.acceptedAt === token.acceptedAt);
}

function consentRequired() {
  return { ok: false, consentRequired: true, error: SUBTITLE_DATA_CONSENT_MESSAGE };
}

async function offscreenIsOpen() {
  if (typeof chrome.runtime.getContexts === "function") {
    try {
      const contexts = await chrome.runtime.getContexts({ documentUrls: [offscreenUrl] });
      if (contexts.length > 0) return true;
    } catch {
      // Older Chromium forks can expose getContexts without all filters.
    }
  }
  if (typeof self !== "undefined" && typeof self.clients?.matchAll === "function") {
    try {
      const clients = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
      if (clients.some((client) => client.url === offscreenUrl)) return true;
    } catch {
      // Fall through to the explicit extension-page fallback if client discovery is unavailable.
    }
  }
  return false;
}

async function openFallbackRuntimeTab() {
  if (typeof chrome.tabs?.create !== "function") {
    throw new Error(uiMessage("m149"));
  }
  await chrome.tabs.create({ url: offscreenUrl, active: false });
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await chrome.runtime.sendMessage({
        scope,
        target: "offscreen",
        type: "PING",
        payload: { fallbackProbe: true }
      });
      if (response?.runtimeReady === true) return;
    } catch {
      // The extension page has not registered its listener yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(uiMessage("m150"));
}

async function ensureOffscreen() {
  if (await offscreenIsOpen()) return;
  if (!offscreenCreation) {
    offscreenCreation = (async () => {
      let apiError = null;
      if (typeof chrome.offscreen?.createDocument === "function") {
        try {
          await chrome.offscreen.createDocument({
            url: offscreenPath,
            reasons: ["WORKERS", "AUDIO_PLAYBACK"],
            justification:
              "Постоянный локальный Piper worker синтезирует фразы и хранит небольшой аудиобуфер вне popup."
          });
          return;
        } catch (error) {
          apiError = error;
        }
      }
      try {
        await openFallbackRuntimeTab();
      } catch (fallbackError) {
        const apiDetail = apiError ? uiMessage("m152") + String(apiError.message ?? apiError) : "";
        throw new Error(String(fallbackError?.message ?? fallbackError) + apiDetail);
      }
    })().finally(() => {
      offscreenCreation = null;
    });
  }
  await offscreenCreation;
}

async function sendToOffscreen(type, payload = {}) {
  await ensureOffscreen();
  return chrome.runtime.sendMessage({
    scope,
    target: "offscreen",
    type,
    payload
  });
}

async function sendToTab(tabId, type, payload = {}) {
  if (!Number.isInteger(tabId)) return;
  try {
    await chrome.tabs.sendMessage(tabId, { scope, target: "content", type, payload });
  } catch {
    // The YouTube page may have navigated or the tab may have closed.
  }
}

async function saveTabState(tabId, payload) {
  if (!Number.isInteger(tabId)) return;
  await sessionStore.set({ [stateKey(tabId)]: { ...payload, tabId } });
}

async function routeContent(message, sender) {
  const tabId = sender.tab?.id;
  if (!Number.isInteger(tabId)) return { ok: false };
  const payload = { ...(message.payload ?? {}), tabId };

  if (message.type === "DATA_CONSENT_REVOKED") {
    await sendToOffscreen("SESSION_REPLACED", { tabId });
    return { ok: true };
  }
  const modelDownloadConsent = message.type === "MODEL_DOWNLOAD" ? await getDataConsentRecord() : null;
  if (message.type === "MODEL_DOWNLOAD" && !modelDownloadConsent) return consentRequired();
  if (["PAGE_STATE", "VOICE_INTENT_GET", "VOICE_INTENT_SET", "SUBTITLE_SESSION_RESTORE", "SUBTITLE_SESSION_SAVE", "SUBTITLE_SESSION_CHECK_VIDEO",
    "IMPORT_SUBTITLE_FILE", "SELECT_SUBTITLE_SOURCE", "EXPORT_SUBTITLES", "VOICE_PREVIEW"].includes(message.type) && !await hasDataConsent()) {
    return consentRequired();
  }

  if (["VOICE_INTENT_GET", "VOICE_INTENT_SET", "VOICE_INTENT_CLEAR"].includes(message.type)) {
    if (message.type === "VOICE_INTENT_CLEAR") {
      if (typeof payload.videoId === "string" && payload.videoId) await voiceIntents.remove(tabId, payload.videoId);
      return { ok: true };
    }
    const tab = typeof chrome.tabs.get === "function" ? await chrome.tabs.get(tabId).catch(() => null) : sender.tab;
    const liveId = youtubeVideoId(tab?.url ?? "");
    if (!liveId || liveId !== payload.videoId) return { ok: false, stale: true };
    if (message.type === "VOICE_INTENT_GET") return { ok: true, intent: await voiceIntents.get(tabId, liveId) };
    return { ok: true, saved: await voiceIntents.set(tabId, liveId, payload.source) };
  }

  if (["SUBTITLE_SESSION_RESTORE", "SUBTITLE_SESSION_SAVE", "SUBTITLE_SESSION_DISCARD", "SUBTITLE_SESSION_CHECK_VIDEO"].includes(message.type)) {
    const tab = typeof chrome.tabs.get === "function" ? await chrome.tabs.get(tabId).catch(() => null) : sender.tab;
    const liveId = youtubeVideoId(tab?.url ?? "");
    if (!liveId || liveId !== payload.videoId) return { ok: false, stale: true };
    const { settings } = await chrome.storage.local.get("settings");
    const enabled = normalizeSettings(settings).rememberSubtitles;
    try {
      if (message.type === "SUBTITLE_SESSION_DISCARD") {
        await subtitleSessions.remove(tabId);
        return { ok: true };
      }
      if (message.type === "SUBTITLE_SESSION_CHECK_VIDEO") {
        await subtitleSessions.restore(tabId, liveId, enabled);
        return { ok: true };
      }
      if (message.type === "SUBTITLE_SESSION_RESTORE") {
        return { ok: true, ...await subtitleSessions.restore(tabId, liveId, enabled) };
      }
      return { ok: true, supported: await subtitleSessions.probe(),
        ...await subtitleSessions.save(tabId, liveId, payload.file, payload.source, () => enabled && subtitlePersistenceAllowed) };
    } catch (error) {
      return { ok: false, error: String(error?.message ?? error) };
    }
  }

  if (message.type === "TAB_READY") {
    const { activeSession } = await sessionStore.get(activeSessionKey);
    if (activeSession?.tabId === tabId) {
      await sendToOffscreen("SESSION_REPLACED", { tabId });
      await sessionStore.remove(activeSessionKey);
    }
    if (await hasDataConsent()) await saveTabState(tabId, payload);
    return { ok: true };
  }

  if (message.type === "PAGE_STATE") {
    await saveTabState(tabId, payload);
    return { ok: true };
  }

  if (message.type === "GET_STATUS") {
    const stored = await sessionStore.get([
      stateKey(tabId),
      "modelState"
    ]);
    return {
      ok: true,
      state: stored[stateKey(tabId)] ?? payload,
      modelState: stored.modelState ?? { status: "not_loaded", percent: 0 }
    };
  }

  const offscreenTypes = new Set([
    "SESSION_START",
    "SESSION_CUES",
    "SESSION_RESET",
    "SESSION_SETTINGS",
    "SESSION_SEEK",
    "SESSION_SEEK_COMPLETE",
    "SESSION_TICK",
    "SESSION_LIMIT",
    "SESSION_DISABLE",
    "MODEL_DOWNLOAD",
    "GET_MODEL_STATE",
    "VOICE_PREVIEW",
    "VOICE_PREVIEW_CANCEL",
    "SPEECH_VOLUME"
  ]);
  if (!offscreenTypes.has(message.type)) return { ok: false };

  if (["SESSION_START", "SESSION_CUES", "SESSION_RESET", "SESSION_SETTINGS", "SESSION_SEEK", "SESSION_SEEK_COMPLETE", "SESSION_TICK", "SESSION_LIMIT", "VOICE_PREVIEW", "SPEECH_VOLUME"].includes(message.type) &&
    !await hasDataConsent()) return consentRequired();

  if (message.type === "SESSION_START") {
    const { activeSession } = await sessionStore.get(activeSessionKey);
    if (activeSession && activeSession.tabId !== tabId) {
      await sendToOffscreen("SESSION_REPLACED", { tabId: activeSession.tabId });
      await sendToTab(activeSession.tabId, "SESSION_REPLACED", {
        reason: "another_tab"
      });
    }
    await sessionStore.set({
      [activeSessionKey]: {
        tabId,
        sessionId: payload.sessionId,
        videoId: payload.videoId
      }
    });
  }

  if (message.type === "SESSION_DISABLE") {
    const { activeSession } = await sessionStore.get(activeSessionKey);
    if (activeSession?.tabId === tabId) await sessionStore.remove(activeSessionKey);
  }

  if (message.type === "MODEL_DOWNLOAD") {
    const latestConsent = await getDataConsentRecord();
    if (!sameConsentToken(latestConsent, consentToken(modelDownloadConsent))) return consentRequired();
    payload.consentToken = consentToken(modelDownloadConsent);
  }
  const response = await sendToOffscreen(message.type, payload);
  return response ?? { ok: true };
}

async function routeOffscreen(message, sender) {
  if (!sender.url?.startsWith(chrome.runtime.getURL(""))) return { ok: false };
  const payload = message.payload ?? {};
  if (message.type === "DATA_CONSENT_CHECK") {
    return { ok: true, consentToken: consentToken(await getDataConsentRecord()) };
  }
  if (Number.isInteger(payload.tabId) && message.type !== MESSAGE.MODEL_STATUS && !await hasDataConsent()) {
    return { ok: true, discarded: true };
  }
  if (message.type === MESSAGE.MODEL_STATUS) {
    const modelState = payload.modelState ?? payload;
    const voiceId = payload.voiceId ?? modelState.voiceId;
    if (voiceId) {
      await sessionStore.set({
        [modelStateKey(voiceId)]: modelState,
        ...(voiceId === DEFAULT_VOICE_ID ? { modelState } : {})
      });
    }
  }
  if (Number.isInteger(payload.tabId)) {
    await saveTabState(payload.tabId, payload);
    await sendToTab(payload.tabId, message.type, payload);
  }
  if (message.type === MESSAGE.STATUS && payload.enabled === false) {
    const { activeSession } = await sessionStore.get(activeSessionKey);
    if (activeSession?.tabId === payload.tabId) await sessionStore.remove(activeSessionKey);
  }
  return { ok: true };
}

async function routePopup(message, sender) {
  if (!sender.url?.startsWith(chrome.runtime.getURL("popup/"))) return { ok: false };
  const currentConsent = await getDataConsentRecord();
  const consentGranted = Boolean(currentConsent);
  if (message.type === "GET_STATUS" && !consentGranted) {
    return { ok: true, consentRequired: true, state: { consentRequired: true, enabled: false }, modelState: { status: "not_loaded", percent: 0 }, modelStates: {} };
  }
  if (!consentGranted && (message.type === "MODEL_DOWNLOAD" || message.type === "EXPORT_SUBTITLES" || message.type === "IMPORT_SUBTITLE_FILE" ||
      message.type === "SELECT_SUBTITLE_SOURCE" || message.type === "VOICE_PREVIEW" ||
      (message.type === "CONTROL" && message.payload?.action === "enable"))) return consentRequired();
  if (message.type === "SUBTITLE_SESSION_SUPPORT") {
    return { ok: true, supported: await subtitleSessions.probe() };
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (message.type === "GET_STATUS") {
    let liveModelState = null;
    let voiceId = DEFAULT_VOICE_ID;
    let runtimeError = "";
    try {
      const { settings } = await chrome.storage.local.get("settings");
      voiceId = normalizeSettings(settings ?? {}).voiceId;
      liveModelState = await sendToOffscreen("GET_MODEL_STATE", { voiceId });
    } catch (error) {
      runtimeError = uiMessage("m153") + String(error?.message ?? error).slice(0, 180);
    }
    const modelStateKeys = Object.values(VOICE_MODELS).map((model) => modelStateKey(model.id));
    const stored = await sessionStore.get([
      Number.isInteger(tab?.id) ? stateKey(tab.id) : "",
      "modelState",
      ...modelStateKeys
    ].filter(Boolean));
    let page = null;
    let pageError = "";
    let outdatedPageScript = false;
    if (Number.isInteger(tab?.id)) {
      try {
        page = await chrome.tabs.sendMessage(tab.id, {
          scope,
          target: "content",
          type: "GET_STATUS"
        });
        const readiness = getContentScriptReadiness(tab?.url, page);
        if (readiness === "unavailable") {
          pageError = uiMessage("m154");
        } else if (readiness === "outdated") {
          outdatedPageScript = true;
        }
        if (outdatedPageScript) {
          pageError = uiMessage("m155");
        }
      } catch {
        pageError = isSupportedYouTubeUrl(tab?.url)
          ? uiMessage("m156")
          : uiMessage("m157");
      }
    }
    const savedPage = stored[stateKey(tab?.id)];
    const state = outdatedPageScript
      ? { ...(page?.state ?? {}), integrationStatus: "outdated", error: pageError }
      : page?.state ?? (pageError
        ? { ...(savedPage ?? {}), integrationStatus: "unavailable", error: pageError }
        : savedPage ?? null);
    const modelState = liveModelState?.status
      ? liveModelState
      : stored.modelState ?? (runtimeError
        ? { status: "error", error: runtimeError, voiceId }
        : { status: "not_loaded", percent: 0 });
    const modelStates = Object.fromEntries(Object.values(VOICE_MODELS).map((model) => [
      model.id,
      model.id === voiceId && liveModelState?.status
        ? liveModelState
        : stored[modelStateKey(model.id)] ?? { status: "checking", voiceId: model.id }
    ]));
    modelStates[voiceId] = modelState;
    return {
      ok: true,
      tabId: tab?.id ?? null,
      state,
      modelState,
      modelStates
    };
  }
  if (message.type === "GET_MODEL_STATE") {
    return sendToOffscreen("GET_MODEL_STATE", {
      voiceId: message.payload?.voiceId ?? DEFAULT_VOICE_ID
    });
  }
  if (message.type === "RELOAD_YOUTUBE_PAGE") {
    if (!consentGranted) return consentRequired();
    const expectedVideoId = youtubeVideoId(tab?.url ?? "");
    if (!Number.isInteger(tab?.id) || !isSupportedYouTubeUrl(tab?.url) || !expectedVideoId) {
      return { ok: false, error: uiMessage("m158") };
    }
    try {
      const response = await chrome.tabs.sendMessage(tab.id, {
        scope,
        target: "content",
        type: "GET_STATUS"
      });
      const state = response?.state;
      if (state?.dataConsentGranted !== true || state?.videoFound !== true ||
          state?.videoId !== expectedVideoId || state?.source !== "youtube" ||
          state?.bridgeReady !== true || state?.subtitlesVisible !== true ||
          state?.trackFound === true || state?.trackPending === true ||
          state?.reloadYouTubeRequired !== true) {
        return { ok: false, error: uiMessage("m159") };
      }
      await chrome.tabs.reload(tab.id);
      return { ok: true };
    } catch {
      return { ok: false, error: uiMessage("m160") };
    }
  }
  if (message.type === "EXPORT_SUBTITLES") {
    if (!Number.isInteger(tab?.id) || !isSupportedYouTubeUrl(tab?.url)) {
      return { ok: false, error: uiMessage("m161") };
    }
    try {
      return await chrome.tabs.sendMessage(tab.id, {
        scope,
        target: "content",
        type: "EXPORT_SUBTITLES",
        payload: {
          format: message.payload?.format,
          includeTimestamps: message.payload?.includeTimestamps === true,
          originalCues: message.payload?.originalCues === true,
          normalize: message.payload?.normalize === true
        }
      });
    } catch {
      return { ok: false, error: uiMessage("m162") };
    }
  }
  if (message.type === "IMPORT_SUBTITLE_FILE" || message.type === "SELECT_SUBTITLE_SOURCE") {
    if (!Number.isInteger(tab?.id) || !isSupportedYouTubeUrl(tab?.url)) {
      return { ok: false, error: uiMessage("m163") };
    }
    try {
      return await chrome.tabs.sendMessage(tab.id, {
        scope,
        target: "content",
        type: message.type,
        payload: message.payload ?? {}
      });
    } catch {
      return { ok: false, error: uiMessage("m164") };
    }
  }
  if (message.type === "VOICE_PREVIEW") {
    if (!Number.isInteger(tab?.id) || !isSupportedYouTubeUrl(tab?.url)) {
      return { ok: false, error: uiMessage("m165") };
    }
    const token = String(message.payload?.token ?? "").slice(0, 120);
    if (!token) return { ok: false, error: uiMessage("m166") };
    voicePreviewTabs.set(token, tab.id);
    try {
      return await chrome.tabs.sendMessage(tab.id, {
        scope,
        target: "content",
        type: "VOICE_PREVIEW",
        payload: message.payload ?? {}
      });
    } catch {
      return { ok: false, error: uiMessage("m164") };
    } finally {
      if (voicePreviewTabs.get(token) === tab.id) voicePreviewTabs.delete(token);
    }
  }
  if (message.type === "VOICE_PREVIEW_CANCEL") {
    const token = String(message.payload?.token ?? "").slice(0, 120);
    const targetTabId = voicePreviewTabs.get(token) ?? tab?.id;
    if (token && Number.isInteger(targetTabId)) {
      try {
        await chrome.tabs.sendMessage(targetTabId, {
          scope,
          target: "content",
          type: "VOICE_PREVIEW_CANCEL",
          payload: { token }
        });
      } catch { /* The page may already have navigated or closed. */ }
      voicePreviewTabs.delete(token);
    }
    return { ok: true, cancelled: true };
  }
  if (message.type === "CONTROL" || message.type === "SETTINGS") {
    if (!Number.isInteger(tab?.id)) return { ok: false, error: uiMessage("m168") };
    try {
      return await chrome.tabs.sendMessage(tab.id, {
        scope,
        target: "content",
        type: message.type,
        payload: message.payload ?? {}
      });
    } catch {
      const error = isSupportedYouTubeUrl(tab?.url)
        ? uiMessage("m169")
        : uiMessage("m157");
      return { ok: false, error };
    }
  }
  if (message.type === "MODEL_DOWNLOAD") {
    const latestConsent = await getDataConsentRecord();
    if (!sameConsentToken(latestConsent, consentToken(currentConsent))) return consentRequired();
    return sendToOffscreen("MODEL_DOWNLOAD", {
      voiceId: message.payload?.voiceId ?? DEFAULT_VOICE_ID,
      consentToken: consentToken(currentConsent)
    });
  }
  if (message.type === "MODEL_DELETE") {
    const voiceId = String(message.payload?.voiceId ?? DEFAULT_VOICE_ID);
    const { settings } = await chrome.storage.local.get("settings");
    if (normalizeSettings(settings ?? {}).voiceId === voiceId) {
      return { ok: false, error: uiMessage("m030") };
    }
    return sendToOffscreen("MODEL_DELETE", { voiceId });
  }
  return { ok: false };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.scope !== scope) return;
  if (message.target === "offscreen" && !sender.url?.startsWith(offscreenUrl)) return;
  let work;
  if (sender.url === offscreenUrl || sender.url?.startsWith(offscreenUrl + "?")) {
    work = routeOffscreen(message, sender);
  } else if (sender.tab?.id !== undefined) {
    work = routeContent(message, sender);
  } else {
    work = routePopup(message, sender);
  }
  Promise.resolve(work)
    .then((result) => sendResponse(result))
    .catch((error) => {
      sendResponse({
        ok: false,
        error: String(error?.message ?? uiMessage("m172"))
      });
    });
  return true;
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await voiceIntents.remove(tabId);
  await subtitleSessions.remove(tabId).catch(() => {});
  const { activeSession } = await sessionStore.get(activeSessionKey);
  if (activeSession?.tabId === tabId) {
    await sendToOffscreen("SESSION_REPLACED", { tabId });
    await sessionStore.remove(activeSessionKey);
  }
  await sessionStore.remove(stateKey(tabId));
});

chrome.storage.onChanged?.addListener((changes, area) => {
  if (area === "local" && changes[SUBTITLE_DATA_CONSENT_KEY] &&
    !hasSubtitleDataConsent(changes[SUBTITLE_DATA_CONSENT_KEY].newValue)) {
    void (async () => {
      const revokedConsentToken = consentToken(changes[SUBTITLE_DATA_CONSENT_KEY].oldValue);
      if (await offscreenIsOpen()) {
        const cancelDownloads = sendToOffscreen("MODEL_DOWNLOADS_CANCEL", { consentToken: revokedConsentToken }).catch(() => {});
        const { activeSession } = await sessionStore.get(activeSessionKey);
        const stopSession = Number.isInteger(activeSession?.tabId)
          ? sendToOffscreen("SESSION_REPLACED", { tabId: activeSession.tabId }).catch(() => {})
          : Promise.resolve();
        await Promise.all([cancelDownloads, stopSession]);
      }
      if (chrome.storage.session?.clear) {
        const { activeSession } = await chrome.storage.session.get(activeSessionKey);
        await chrome.storage.session.clear();
      }
      else {
        const localValues = await chrome.storage.local.get(null);
        const keys = Object.keys(localValues).filter(key => key === activeSessionKey || key.startsWith("tabState-") || key.startsWith("voiceIntent-") || key.startsWith("subtitleSession-"));
        if (keys.length) await chrome.storage.local.remove(keys);
      }
      const tabs = await chrome.tabs.query({});
      await Promise.all(tabs.filter(tab => Number.isInteger(tab.id)).map(tab =>
        sendToTab(tab.id, "DATA_CONSENT_REVOKED", {})));
    })().catch(error => console.error("SubVo: failed to clear data after consent revocation", error));
  }
  if (area === "local" && changes.settings) {
    subtitlePersistenceAllowed = normalizeSettings(changes.settings.newValue).rememberSubtitles;
    if (!subtitlePersistenceAllowed) {
      void hasDataConsent().then(allowed => {
        if (allowed) return subtitleSessions.cleanup(new Set());
      }).catch(() => {});
    }
  }
});

// A worker can restart after tabs have already closed.
void (async () => {
  if (!await hasDataConsent()) return;
  if (!await subtitleSessions.probe() || typeof chrome.tabs.query !== "function") return;
  const tabs = await chrome.tabs.query({});
  const { settings } = await chrome.storage.local.get("settings");
  const openTabs = new Set(tabs.map(tab => tab.id));
  await voiceIntents.cleanup(openTabs);
  await subtitleSessions.cleanup(normalizeSettings(settings).rememberSubtitles ? openTabs : new Set());
})().catch(() => {});

async function clearFallbackSessionState() {
  if (hasEphemeralSessionStorage) return;
  if (!await hasDataConsent()) return;
  const values = await chrome.storage.local.get(null);
  const keys = Object.keys(values).filter((key) =>
    key === activeSessionKey || key === "modelState" || key.startsWith("tabState-")
  );
  if (keys.length) await chrome.storage.local.remove(keys);
}

if (!hasEphemeralSessionStorage) {
  chrome.runtime.onStartup?.addListener(() => {
    void clearFallbackSessionState();
  });
}
