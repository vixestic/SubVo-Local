/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { message as uiMessage, messageKey } from "../shared/ui-message.js";
import { prepareTrackSpeech, resumeSpeech } from "./speech-track.js";
import { DuckingController } from "../audio/ducking.js";
import { CONTENT_SCRIPT_STATE_VERSION, MESSAGE, LIMITS, normalizePlaybackRate, normalizePiperLengthScale, normalizeSettings } from "../shared/protocol.js";
import { hasSubtitleDataConsent, SUBTITLE_DATA_CONSENT_KEY, SUBTITLE_DATA_CONSENT_MESSAGE, SUBTITLE_DATA_CONSENT_VERSION } from "../shared/data-consent.js";
import { parseCaptions } from "../parser/captions.js";
import { segmentCues } from "../parser/segmenter.js";
import { normalizeSpeechCues } from "../parser/subtitle-normalization.js";
import { parseSubtitleFile, validateSubtitleDuration } from "../parser/subtitle-file.js";
import { isTimedTextPayloadWithinLimit, MIN_VALID_TRACK_PHRASES, timedTextFailureMessage } from "./timed-text.js";
import { indexAtTime, isJump } from "../sync/timeline.js";
import { preparedPrefixEnd, shouldResumePreparedPause } from "../sync/prepared-ahead.js";
import { shouldResumeVoicePreview } from "./voice-preview-policy.js";
import { SubtitleSources } from "./subtitle-sources.js";
import { ACCENT_THEMES } from "../popup/themes.js";
import { VoiceResumeGate } from "./voice-resume-gate.js";
import { canDispatchSubtitleQueue, hasPlayableSubtitles, readCaptionVisibility } from "./subtitle-playback-policy.js";
import { shouldOfferSubtitleReloadHint } from "./subtitle-reload-policy.js";
import { isSupportedYouTubeUrl, youtubeVideoId } from "../shared/youtube-target.js";
import { normalizeTrackLanguages } from "../shared/subtitle-language.js";
import { LagWarningController, predictLagAtMinimumRate } from "../sync/lag-warning.js";
import { SpokenPhraseCounter } from "./spoken-phrase-counter.js";
import {
  calculateRequiredVideoRate,
  PlaybackRateController,
  VIDEO_RATE_QUEUED_SPEECH_WINDOW_SECONDS
} from "../sync/video-rate.js";

const scope = "SubVoLocal";
const bridgeChannel = "subvo-local.caption-bridge.v1";
const VOICE_PREVIEW_TIMEOUT_MS = 30_000;

class YouTubeController {
  constructor() {
    this.documentId = this.makeId();
    this.videoId = "";
    this.video = null;
    this.trackKey = "";
    this.trackVideoId = "";
    this.trackLabel = "";
    this.trackLanguages = null;
    this.latestTimedTextRequestId = 0;
    this.pendingTrackKey = "";
    this.pendingTrackLabel = "";
    this.pendingTrackLanguages = null;
    this.pendingTrackRequestId = 0;
    this.pendingTrackCues = new Map();
    this.pendingTrackSourceCues = new Map();
    this.trackPending = false;
    this.youtubeCaptionsVisible = null;
    this.cuesByKey = new Map();
    this.youtubeCues = [];
    this.sourceCuesByKey = new Map();
    this.phrases = [];
    this.spokenPhraseCounter = new SpokenPhraseCounter();
    this.subtitleSources = new SubtitleSources();
    this.subtitleIntent = 0;
    this.subtitleSaveTail = Promise.resolve();
    this.subtitleStorageNotice = "";
    this.videoMetadataId = "";
    this.enabled = false;
    this.dataConsent = false;
    this.consentChangeSeen = false;
    this.settingsLoaded = false;
    this.voiceResume = new VoiceResumeGate({
      check: intent => this.checkVoiceResume(intent),
      ready: intent => this.finishVoiceResume(intent),
      failed: (intent, message) => this.failVoiceResume(intent, message)
    });
    this.voiceIntentTail = Promise.resolve();
    this.userPaused = false;
    this.pauseOwner = "";
    this.resumeSignal = "";
    this.seeking = false;
    this.seekCompletePending = false;
    this.sessionActive = false;
    this.sessionReady = false;
    this.cueDispatchPending = false;
    this.cueDispatchGeneration = 0;
    this.sessionId = "";
    this.generation = 0;
    this.queueCursor = 0;
    this.lastQueuedId = "";
    this.settings = normalizeSettings();
    this.modelState = { status: "not_loaded", percent: 0 };
    this.error = "";
    this.scheduleWarning = false;
    this.lagWarning = new LagWarningController({
      onChange: (visible) => {
        if (this.scheduleWarning === visible) return;
        this.scheduleWarning = visible;
        this.pushState();
      }
    });
    this.queueCount = 0;
    this.pendingCount = 0;
    this.synthesizing = false;
    this.speaking = false;
    this.speakingCueId = "";
    this.speakingLengthScale = null;
    this.speakingCueEnd = NaN;
    this.speechTiming = null;
    this.tickSequence = 0;
    this.latestTickResponse = 0;
    this.preparedReadyCues = [];
    this.activePreparedCue = null;
    this.ducking = new DuckingController();
    this.playbackRate = new PlaybackRateController();
    this.lastTime = NaN;
    this.captionObserver = null;
    this.videoListeners = [];
    this.disposed = false;
    this.voicePreview = null;
    this.cancelledPreviewTokens = new Set();
    this.lastPublishedState = "";
    this.bridgeReady = false;
    this.reloadYouTubeHintTimer = null;
    this.reloadYouTubeRequired = false;
    this.bufferWaitElement = null;
    window.addEventListener("message", (event) => this.onPageMessage(event));
    window.addEventListener("yt-navigate-finish", () => this.onNavigation());
    window.addEventListener("yt-page-data-updated", () => this.onNavigation());
    window.addEventListener("popstate", () => this.onNavigation());
    window.addEventListener("hashchange", () => this.onNavigation());
    window.addEventListener("pagehide", () => this.dispose());

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.scope !== scope || message?.target !== "content") return;
      this.onExtensionMessage(message)
        .then((result) => sendResponse(result))
        .catch((error) => {
          this.error = String(error?.message ?? uiMessage("m173"));
          this.pushState();
          sendResponse({ ok: false, error: this.error });
        });
      return true;
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes[SUBTITLE_DATA_CONSENT_KEY]) {
        this.consentChangeSeen = true;
        if (hasSubtitleDataConsent(changes[SUBTITLE_DATA_CONSENT_KEY].newValue)) {
          this.acceptDataConsent({ restoreVoice: false });
        } else {
          void this.revokeDataConsent();
        }
      }
      if (changes.settings?.newValue) this.applySettings(changes.settings.newValue);
    });

    void chrome.storage.local.get(["settings", SUBTITLE_DATA_CONSENT_KEY]).then((stored) => {
      this.settingsLoaded = true;
      this.applySettings(stored.settings);
      if (!this.consentChangeSeen && hasSubtitleDataConsent(stored[SUBTITLE_DATA_CONSENT_KEY])) {
        this.acceptDataConsent({ restoreVoice: true });
      }
    });
    void this.sendBackground("TAB_READY", {
      documentId: this.documentId
    });
  }

  startPageObservers() {
    if (this.navigationObserver || this.disposed) return;
    this.navigationObserver = new MutationObserver((records) => {
      if (!this.dataConsent) return;
      const relevant = records.some((record) => {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;
        return !target?.closest("#ytp-caption-window-container, .ytp-caption-segment, .caption-window");
      });
      if (!relevant) return;
      if (!this.navigationCheckQueued) {
        this.navigationCheckQueued = true;
        queueMicrotask(() => {
          this.navigationCheckQueued = false;
          if (!this.dataConsent) return;
          this.syncPage();
          this.observeCaptionButton();
          this.syncBufferWaitIndicator();
        });
      }
    });
    this.navigationObserver.observe(document.documentElement, { childList: true, subtree: true });
    this.observeCaptionButton();
  }

  acceptDataConsent({ restoreVoice = false } = {}) {
    if (this.disposed || this.dataConsent) return;
    this.dataConsent = true;
    if (this.error === SUBTITLE_DATA_CONSENT_MESSAGE) this.error = "";
    this.consentPreviouslyGranted = restoreVoice;
    this.startPageObservers();
    this.bridgeReady = false;
    window.postMessage({
      channel: bridgeChannel,
      marker: "subvo-local",
      type: "BRIDGE_CONSENT",
      consentVersion: SUBTITLE_DATA_CONSENT_VERSION
    }, location.origin);
    this.bridgeCheckTimer = setTimeout(() => {
      if (this.disposed || !this.dataConsent || this.bridgeReady || !this.readVideoId()) return;
      this.error = uiMessage("m174");
      this.pushState();
    }, 2500);
    this.restoreVoiceAfterConsent = restoreVoice;
    this.syncPage();
    this.restoreVoiceAfterConsent = false;
  }

  async revokeDataConsent() {
    if (!this.dataConsent && !this.fileTrack && !this.sessionActive) return;
    this.dataConsent = false;
    this.clearYouTubeReloadHint();
    this.subtitleIntent = (this.subtitleIntent ?? 0) + 1;
    this.subtitleRestoreGeneration = (this.subtitleRestoreGeneration ?? 0) + 1;
    this.subtitleRestorePending = false;
    this.cancelVoiceResume(true);
    if (this.voicePreview) {
      await this.cancelVoicePreview(this.voicePreview.token, {
        resume: false,
        message: SUBTITLE_DATA_CONSENT_MESSAGE
      });
    }
    this.disable({ message: SUBTITLE_DATA_CONSENT_MESSAGE });
    await this.clearVoiceWork();
    this.unbindVideo();
    this.videoMetadataId = "";
    this.subtitleSources.resetForVideo();
    this.trackKey = "";
    this.trackVideoId = "";
    this.trackLabel = "";
    this.trackLanguages = null;
    this.pendingTrackKey = "";
    this.pendingTrackLabel = "";
    this.pendingTrackLanguages = null;
    this.pendingTrackRequestId = 0;
    this.pendingTrackCues.clear();
    this.pendingTrackSourceCues.clear();
    this.trackPending = false;
    this.cuesByKey.clear();
    this.youtubeCues = [];
    this.sourceCuesByKey.clear();
    this.phrases = [];
    this.queueCursor = 0;
    this.lastQueuedId = "";
    this.spokenPhraseCounter.select("");
    this.error = SUBTITLE_DATA_CONSENT_MESSAGE;
    this.bridgeReady = false;
    clearTimeout(this.bridgeCheckTimer);
    window.postMessage({ channel: bridgeChannel, marker: "subvo-local", type: "BRIDGE_REVOKE" }, location.origin);
    this.captionObserver?.disconnect();
    this.captionObserver = null;
    this.navigationObserver?.disconnect();
    this.navigationObserver = null;
    this.bufferWaitElement?.remove();
    this.bufferWaitElement = null;
    this.pushState();
  }

  makeId() {
    return globalThis.crypto?.randomUUID?.() ??
      "tab-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  }

  readVideoId() {
    return youtubeVideoId(location.href);
  }

  findVideo() {
    const main = document.querySelector("#movie_player video.html5-main-video");
    if (main?.isConnected) return main;
    const player = document.querySelector("#movie_player, ytd-player");
    const candidates = [...new Set([
      ...(player?.querySelectorAll("video") ?? []),
      ...document.querySelectorAll("#movie_player video, ytd-player video, video.html5-main-video")
    ])]
      .filter((video) => video.isConnected);
    const inPlayer =
      candidates.find((video) => !video.paused && video.readyState > 0) ??
      candidates.find((video) => video.readyState > 0);
    if (inPlayer) return inPlayer;
    if (!isSupportedYouTubeUrl(location.href) || location.pathname !== "/watch") return null;
    return [...document.querySelectorAll("video")]
      .filter((video) => video.isConnected && video.readyState > 0)
      .sort((left, right) => Number(right.classList.contains("html5-main-video")) - Number(left.classList.contains("html5-main-video")))[0] ?? null;
  }

  async sendBackground(type, payload = {}) {
    try {
      return await chrome.runtime.sendMessage({
        scope,
        from: "content",
        type,
        payload
      });
    } catch (error) {
      return {
        ok: false,
        error: String(error?.message ?? uiMessage("m175"))
      };
    }
  }

  async sendOffscreen(type, payload = {}) {
    return this.sendBackground(type, payload);
  }

  rememberCancelledPreview(token) {
    if (!token) return;
    this.cancelledPreviewTokens.add(token);
    while (this.cancelledPreviewTokens.size > 32) {
      this.cancelledPreviewTokens.delete(this.cancelledPreviewTokens.values().next().value);
    }
  }

  async startVoicePreview(payload = {}) {
    if (!this.dataConsent) return { ok: false, consentRequired: true, error: SUBTITLE_DATA_CONSENT_MESSAGE };
    const token = String(payload.token ?? "").slice(0, 120);
    if (!token) return { ok: false, error: uiMessage("m166") };
    if (this.cancelledPreviewTokens.delete(token)) return { ok: false, cancelled: true, error: uiMessage("m177") };
    if (this.voicePreview) return { ok: false, error: uiMessage("m178") };
    this.syncPage();
    const video = this.video;
    const videoId = this.videoId;
    if (!video || !videoId) return { ok: false, error: uiMessage("m179") };

    const voiceId = this.settings.voiceId;
    let modelState;
    try {
      modelState = await this.sendOffscreen("GET_MODEL_STATE", { voiceId });
    } catch (error) {
      return { ok: false, error: String(error?.message ?? uiMessage("m180")) };
    }
    if (this.cancelledPreviewTokens.delete(token)) return { ok: false, cancelled: true, error: uiMessage("m177") };
    if (modelState?.status !== "ready") {
      return { ok: false, error: uiMessage("m182") };
    }
    if (this.disposed || this.video !== video || this.videoId !== videoId) {
      return { ok: false, cancelled: true, error: uiMessage("m183") };
    }

    const preview = {
      token,
      video,
      videoId,
      voiceId,
      wasPlaying: !video.paused && !video.ended,
      ownsPause: false,
      userIntentChanged: false,
      allowResume: true,
      cancelTimer: null,
      cancelResolve: null,
      cancelPromise: null
    };
    preview.cancelPromise = new Promise((resolve) => { preview.cancelResolve = resolve; });
    this.voicePreview = preview;
    preview.cancelTimer = setTimeout(() => {
      void this.cancelVoicePreview(token, { message: uiMessage("m184") });
    }, VOICE_PREVIEW_TIMEOUT_MS);

    if (preview.wasPlaying) {
      preview.ownsPause = true;
      this.userPaused = true;
      this.resumeSignal = "voice-preview-pause";
      void this.sendTick("user");
      video.pause();
      this.pushState();
    }

    let result;
    try {
      const work = this.sendOffscreen("VOICE_PREVIEW", {
        token,
        voiceId,
        speechVolume: Number(payload.speechVolume ?? this.settings.speechVolume),
        sessionId: this.sessionActive ? this.sessionId : "",
        generation: this.sessionActive ? this.generation : 0,
        videoId
      });
      result = await Promise.race([work, preview.cancelPromise]);
      if (!result?.ok && !result?.cancelled) {
        result = { ok: false, error: result?.error || uiMessage("m082") };
      }
    } catch (error) {
      result = { ok: false, error: String(error?.message ?? uiMessage("m082")) };
    } finally {
      await this.finishVoicePreview(preview);
    }
    return result;
  }

  async cancelVoicePreview(token, { resume = true, message = uiMessage("m177") } = {}) {
    const id = String(token ?? "").slice(0, 120);
    const preview = this.voicePreview;
    if (!preview || preview.token !== id) {
      this.rememberCancelledPreview(id);
      return { ok: true, cancelled: true };
    }
    preview.allowResume = resume;
    if (!resume) preview.userIntentChanged = true;
    preview.cancelResolve?.({ ok: false, cancelled: true, error: message });
    void this.sendOffscreen("VOICE_PREVIEW_CANCEL", { token: id });
    return { ok: true, cancelled: true };
  }

  async finishVoicePreview(preview) {
    if (this.voicePreview !== preview) return;
    if (preview.cancelTimer !== null) clearTimeout(preview.cancelTimer);
    const sameVideo = !this.disposed && this.video === preview.video && this.videoId === preview.videoId && preview.video.isConnected;
    const shouldResume = shouldResumeVoicePreview({
      sameVideo,
      ownsPause: preview.ownsPause,
      allowResume: preview.allowResume,
      userIntentChanged: preview.userIntentChanged,
      videoPaused: preview.video.paused,
      videoEnded: preview.video.ended
    });
    this.voicePreview = null;
    if (this.resumeSignal === "voice-preview-pause" || this.resumeSignal === "voice-preview-guard") {
      this.resumeSignal = "";
    }
    if (shouldResume) {
      this.resumeSignal = "voice-preview-resume";
      try {
        await preview.video.play();
      } catch {
        this.resumeSignal = "";
        this.userPaused = true;
        void this.sendTick("user");
      }
    } else if (sameVideo && preview.ownsPause && preview.video.paused) {
      this.userPaused = true;
      void this.sendTick("user");
    }
    if (!sameVideo && this.resumeSignal.startsWith("voice-preview")) this.resumeSignal = "";
    this.pushState();
  }

  async onExtensionMessage(message) {
    if (message.type === "GET_STATUS") return this.dataConsent
      ? { ok: true, state: this.snapshot() }
      : { ok: true, consentRequired: true, state: { consentRequired: true, enabled: false } };
    if (message.type === "DATA_CONSENT_REVOKED") {
      await this.revokeDataConsent();
      return { ok: true };
    }
    const payload = message.payload ?? {};
    if (!this.dataConsent && ["IMPORT_SUBTITLE_FILE", "SELECT_SUBTITLE_SOURCE", "EXPORT_SUBTITLES", "VOICE_PREVIEW"].includes(message.type)) {
      return { ok: false, consentRequired: true, error: SUBTITLE_DATA_CONSENT_MESSAGE };
    }
    if (message.type === "IMPORT_SUBTITLE_FILE") return this.importSubtitleFile(payload);
    if (message.type === "SELECT_SUBTITLE_SOURCE") return this.selectSubtitleSource(payload.source);
    if (message.type === "EXPORT_SUBTITLES") {
      const state = this.snapshot();
      if (!state.trackFound) {
        return { ok: false, error: uiMessage("m188") };
      }
      const originalCues = payload.originalCues === true;
      const duration = this.videoMetadataId === this.videoId && this.video?.readyState >= 1
        ? this.video.duration : undefined;
      const source = originalCues ? this.sourceCues : payload.normalize === true
        ? normalizeSpeechCues(this.playbackCues ?? [], this.settings, duration)
        : this.sourcePhrases;
      const cues = source.map(({ start, end, text, rawText }) => ({
        start,
        end,
        text: originalCues ? (rawText ?? text) : text
      }));
      if (!cues.length) return { ok: false, error: uiMessage("m189") };
      return {
        ok: true,
        videoTitle: state.videoTitle,
        trackLabel: state.trackLabel,
        cues,
        includeTimestamps: payload.includeTimestamps === true
      };
    }
    if (message.type === "VOICE_PREVIEW") return this.startVoicePreview(payload);
    if (message.type === "VOICE_PREVIEW_CANCEL") return this.cancelVoicePreview(payload.token);
    if (message.type === "CONTROL") {
      if (payload.action === "enable") return this.enable();
      if (payload.action === "disable") return this.disable();
      if (payload.action === "retry_model") return this.retryModel();
      return { ok: false };
    }
    if (message.type === "SETTINGS") {
      this.applySettings(payload.settings ?? payload);
      return { ok: true, state: this.snapshot() };
    }
    if (message.type === "SESSION_REPLACED") {
      this.disable({ message: uiMessage("m190") });
      return { ok: true };
    }
    if (message.type === MESSAGE.MODEL_STATUS) {
      if (payload.voiceId && payload.voiceId !== this.settings.voiceId) return { ok: true };
      this.modelState = payload.modelState ?? payload;
      this.error = payload.error ?? this.error;
      this.pushState();
      return { ok: true };
    }
    if (message.type === MESSAGE.STATUS) {
      this.acceptOffscreenStatus(payload);
      this.updateVideoRate();
      return { ok: true };
    }
    if (message.type === MESSAGE.SPEECH_START) {
      if (!this.isCurrentSpeechPayload(payload)) return { ok: true };
      this.acceptOffscreenStatus(payload);
      this.speaking = true;
      this.speakingCueId = payload.cueId ?? "";
      this.speakingLengthScale = Number.isFinite(Number(payload.lengthScale))
        ? normalizePiperLengthScale(payload.lengthScale)
        : null;
      this.speakingCueEnd = Number(payload.end);
      this.speechTiming = {
        cueId: this.speakingCueId,
        nextStart: Number(payload.nextStart),
        remainingAudioSeconds: Math.max(0, Number(payload.audioRemainingSeconds) || 0)
      };
      this.ducking.start(this.video);
      this.updateVideoRate();
      if (this.pauseOwner) this.resumeOwnedPause();
      this.pushState();
      return { ok: true };
    }
    if (message.type === MESSAGE.SPEECH_END) {
      if (!this.isCurrentSpeechPayload(payload)) return { ok: true };
      if (this.speaking && this.speakingCueId && payload.cueId && payload.cueId !== this.speakingCueId) {
        return { ok: true };
      }
      this.acceptOffscreenStatus(payload);
      if (payload.natural === true) {
        this.spokenPhraseCounter.complete(payload.cueId);
        this.lastFinishedId = payload.cueId;
      }
      this.speaking = false;
      this.speakingCueId = "";
      this.speakingLengthScale = null;
      this.speakingCueEnd = NaN;
      this.speechTiming = null;
      this.ducking.restore({ delayMs: payload.natural === true ? 110 : 0 });
      this.updateVideoRate();
      if (this.pauseOwner && payload.resumeVideo === true) {
        this.resumeOwnedPause();
      }
      this.queueMore();
      this.pushState();
      return { ok: true };
    }
    if (message.type === MESSAGE.BUFFER_WAIT) {
      this.pauseForBuffer(payload.reason);
      return { ok: true };
    }
    if (message.type === MESSAGE.BUFFER_RESUME) {
      if (
        this.isCurrentSpeechPayload(payload) &&
        (this.pauseOwner === "buffer" || this.pauseOwner === "catchup")
      ) this.resumeOwnedPause();
      return { ok: true };
    }
    if (message.type === MESSAGE.ERROR) {
      if (!this.isCurrentSpeechPayload(payload)) return { ok: true };
      this.error = payload.error ?? uiMessage("m191");
      if (payload.errorKind === "synthesis") this.lastSynthesisError = this.error;
      this.errorId = payload.errorId ?? (this.errorId ?? 0) + 1;
      this.ducking.restore();
      this.playbackRate.restore();
      this.speaking = false;
      this.speakingCueId = "";
      this.speakingLengthScale = null;
      this.speakingCueEnd = NaN;
      this.speechTiming = null;
      if (this.pauseOwner) this.pauseOwner = "error";
      this.pushState();
      return { ok: true };
    }
    return { ok: false };
  }

  get activeSource() { return this.subtitleSources.active; }
  set activeSource(value) { this.subtitleSources.active = value; }
  get fileTrack() { return this.subtitleSources.file; }
  set fileTrack(value) {
    if (value === null) this.subtitleSources.file = null;
    else this.subtitleSources.replaceFile(value);
  }

  applySettings(value) {
    const previousSettings = this.settings;
    const oldBuffer = this.settings.bufferSize;
    const oldVoiceId = this.settings.voiceId;
    const oldSpeechVolume = this.settings.speechVolume;
    const oldMinimumVideoRate = this.settings.minimumVideoRate;
    const oldLagWarningThreshold = this.settings.lagWarningThresholdSeconds;
    const next = normalizeSettings(value);
    const preparationChanged = ["normalizeSubtitles", "omitSquareBrackets", "omitRoundBrackets"]
      .some(key => previousSettings[key] !== next[key]);
    if (preparationChanged && this.sessionActive) this.rememberFinishedPosition();
    this.settings = next;
    if (previousSettings.rememberSubtitles !== next.rememberSubtitles) {
      this.subtitleStorageNotice = "";
      if (next.rememberSubtitles && this.fileTrack) this.persistSubtitleSession();
    }
    if (preparationChanged) this.rebuildSpeechTracks();
    this.ducking.configure({
      enabled: this.settings.duckingEnabled,
      level: this.settings.duckLevel / 100
    });
    if (oldMinimumVideoRate !== this.settings.minimumVideoRate) this.playbackRate.setMinimumRate(this.settings.minimumVideoRate);
    if (this.sessionActive && (oldVoiceId !== this.settings.voiceId || preparationChanged)) {
      this.resetForCurrentTime(preparationChanged ? "phrase-preparation-change" : "voice-change");
    } else if (this.sessionActive && (oldBuffer !== this.settings.bufferSize ||
      previousSettings.prepareWhilePaused !== this.settings.prepareWhilePaused ||
      oldSpeechVolume !== this.settings.speechVolume || oldMinimumVideoRate !== this.settings.minimumVideoRate)) {
      const sessionId = this.sessionId;
      const generation = this.generation;
      void this.sendOffscreen("SESSION_SETTINGS", this.sessionPayload())
        .then((result) => {
          if (!this.sessionActive || this.sessionId !== sessionId || this.generation !== generation) return;
          if (result?.ok === false) {
            this.error = result.error || uiMessage("m192");
          } else {
            this.queueMore();
          }
          this.pushState();
        })
        .catch((error) => {
          if (this.sessionId === sessionId && this.generation === generation) {
            this.error = String(error?.message ?? uiMessage("m192"));
            this.pushState();
          }
        });
    } else if (oldSpeechVolume !== this.settings.speechVolume) {
      void this.sendOffscreen("SPEECH_VOLUME", { speechVolume: this.settings.speechVolume });
    }
    if (oldLagWarningThreshold !== this.settings.lagWarningThresholdSeconds || previousSettings.minimumVideoRate !== this.settings.minimumVideoRate) this.updateVideoRate();
    this.pushState();
  }

  acceptOffscreenStatus(payload) {
    if (payload.sessionId && this.sessionId && payload.sessionId !== this.sessionId) return;
    if (Number.isInteger(payload.generation) && payload.generation !== this.generation) return;
    this.queueCount = Math.max(0, Number(payload.queueCount) || 0);
    this.pendingCount = Math.max(0, Number(payload.pendingCount) || 0);
    this.synthesizing = payload.synthesizing === true;
    this.speaking = payload.speaking === true;
    const activeScale = Number(payload.activeCue?.lengthScale);
    this.speakingLengthScale = this.speaking && Number.isFinite(activeScale)
      ? normalizePiperLengthScale(activeScale)
      : null;
    if (payload.modelState && (!payload.voiceId || payload.voiceId === this.settings.voiceId)) {
      this.modelState = payload.modelState;
    }
    if (Object.hasOwn(payload, "synthesisError")) {
      if (this.lastSynthesisError && this.error === this.lastSynthesisError && !payload.synthesisError) {
        this.error = "";
        if (this.pauseOwner === "error") this.pauseOwner = "buffer";
      }
      this.lastSynthesisError = payload.synthesisError?.text ?? "";
      if (this.lastSynthesisError) this.error = this.lastSynthesisError;
      this.errorId = payload.synthesisError?.id ?? this.errorId;
    }
    if (payload.error) this.error = payload.error;
    if (this.isCurrentSpeechPayload(payload)) {
      this.preparedReadyCues = Array.isArray(payload.readyCues) ? payload.readyCues : [];
      this.activePreparedCue = payload.activeCue ?? null;
      if (this.video) {
        const readyEnd = preparedPrefixEnd(
          this.playbackPhrases,
          this.video.currentTime,
          this.activePreparedCue,
          this.preparedReadyCues,
          this.video.duration
        );
        if (shouldResumePreparedPause({
          enabled: this.enabled,
          pauseOwner: this.pauseOwner,
          userPaused: this.userPaused,
          seeking: this.seeking,
          currentTime: this.video.currentTime,
          preparedEnd: readyEnd
        })) {
          this.resumeOwnedPause();
        }
      }
    }
    this.pushState();
  }

  isCurrentSpeechPayload(payload) {
    return Boolean(
      this.sessionActive && payload &&
      payload.sessionId === this.sessionId &&
      payload.generation === this.generation &&
      payload.videoId === this.videoId &&
      payload.trackKey === this.activeTrackKey
    );
  }

  get sourcePhrases() {
    return this.activeSource === "file" ? (this.fileTrack?.phrases ?? []) : this.phrases;
  }

  get sourceCues() {
    if (this.activeSource === "file") return this.fileTrack?.sourceCues ?? this.fileTrack?.phrases ?? [];
    return [...(this.sourceCuesByKey ?? this.cuesByKey).values()]
      .sort((a, b) => a.start - b.start || a.end - b.end);
  }

  get playbackCues() {
    return this.activeSource === "file" ? this.fileTrack?.cues : this.youtubeCues;
  }

  speechFor(phrases, cues) {
    const settings = this.settings ?? normalizeSettings();
    const key = `${settings.normalizeSubtitles}:${settings.omitSquareBrackets}:${settings.omitRoundBrackets}`;
    this.speechCache ??= new WeakMap();
    const cached = this.speechCache.get(phrases);
    if (cached?.key === key) return cached.playback;
    const duration = this.videoMetadataId === this.videoId && this.video?.readyState >= 1
      ? this.video.duration : undefined;
    const playback = prepareTrackSpeech(cues ?? [], phrases, settings, duration);
    this.speechCache.set(phrases, { key, playback });
    return playback;
  }

  rebuildSpeechTracks() {
    if (this.phrases.length) this.speechFor(this.phrases, this.youtubeCues);
    if (this.fileTrack) this.speechFor(this.fileTrack.phrases, this.fileTrack.cues);
  }

  acceptVideoMetadata() {
    if (this.readVideoId() !== this.videoId || this.video?.readyState < 1) return;
    this.videoMetadataId = this.videoId;
    const duration = this.video?.duration;
    if (!this.settings.normalizeSubtitles || !Number.isFinite(duration) || duration <= 0) return;
    // Captions can arrive before the video duration. Only rebuild a track
    // whose previously unbounded times actually need clipping.
    for (const [phrases, cues] of [[this.phrases, this.youtubeCues], [this.fileTrack?.phrases, this.fileTrack?.cues]]) {
      const cached = this.speechCache?.get(phrases);
      if (!cached?.playback.some(part => part.end > duration)) continue;
      const active = this.sessionActive && phrases === this.sourcePhrases;
      if (active) this.rememberFinishedPosition();
      this.speechCache.delete(phrases);
      const next = this.speechFor(phrases, cues);
      if (active && queuedTextChanged(cached.playback, next, this.queueCursor + this.settings.bufferSize)) {
        this.resetForCurrentTime("phrase-preparation-change");
      }
    }
  }

  get playbackPhrases() {
    return this.speechFor(this.sourcePhrases, this.playbackCues);
  }

  rememberFinishedPosition() {
    if (!this.lastFinishedId) return;
    const finished = this.playbackPhrases.find(cue => cue.id === this.lastFinishedId);
    if (finished) this.completedPosition = finished.sourceEnd;
    this.lastFinishedId = "";
  }

  clearSpeechPosition() {
    this.lastFinishedId = "";
    this.completedPosition = null;
    this.partialCue = null;
  }

  get activeTrackKey() {
    return this.activeSource === "file" && this.fileTrack
      ? `file:${this.videoId}:${this.fileTrack.id}`
      : this.trackKey;
  }

  get activeTrackLabel() {
    return this.activeSource === "file" ? (this.fileTrack?.filename ?? "") : this.trackLabel;
  }

  get activeTrackAvailable() {
    return hasPlayableSubtitles({
      source: this.activeSource,
      videoId: this.videoId,
      trackVideoId: this.trackVideoId,
      trackKey: this.trackKey,
      trackPending: this.trackPending,
      cuesByKey: this.cuesByKey,
      phrases: this.phrases,
      minimumPhraseCount: MIN_VALID_TRACK_PHRASES,
      fileTrack: this.fileTrack
    });
  }

  get captionsVisible() {
    return this.youtubeCaptionsVisible === true;
  }

  readCurrentCaptionVisibility() {
    return readCaptionVisibility(globalThis.document?.querySelector("#movie_player .ytp-subtitles-button"));
  }

  async selectSubtitleSource(source, { restoring = false } = {}) {
    if (!this.dataConsent) return { ok: false, consentRequired: true, error: SUBTITLE_DATA_CONSENT_MESSAGE };
    if (!restoring) {
      this.subtitleIntent = (this.subtitleIntent ?? 0) + 1;
      if (this.voiceResume?.pending) this.cancelVoiceResume(true);
    }
    const previousSource = this.activeSource;
    const selection = this.subtitleSources.validate(source, this.videoId);
    if (!selection.ok) return selection;
    if (source === previousSource) return { ok: true, state: this.snapshot() };
    const targetVideoId = this.videoId;
    const stopped = await this.stopForSubtitleChange(targetVideoId);
    if (!stopped.ok) return stopped;
    this.syncPage();
    if (this.disposed || targetVideoId !== this.videoId) {
      return { ok: false, error: uiMessage("m194") };
    }
    const switched = this.subtitleSources.select(source, targetVideoId);
    if (!switched.ok) {
      if (this.enabled && this.activeTrackAvailable) this.startFreshSession();
      return switched;
    }
    this.error = "";
    this.subtitleSourceNeedsCaptions = false;
    this.queueCursor = indexAtTime(this.playbackPhrases, this.video?.currentTime ?? 0);
    this.lastQueuedId = "";
    if (previousSource === "file" && source === "youtube" && !this.activeTrackAvailable &&
      this.readCurrentCaptionVisibility() === false) {
      this.subtitleSourceNeedsCaptions = true;
      if (this.enabled) this.disable();
    } else if (this.enabled && this.activeTrackAvailable) this.startFreshSession();
    this.pushState();
    if (!restoring) this.persistSubtitleSession();
    if (!restoring && this.enabled) this.saveVoiceIntent();
    return { ok: true, state: this.snapshot() };
  }

  async stopForSubtitleChange(videoId) {
    try {
      const result = await this.clearVoiceWork();
      if (result?.ok !== false) return { ok: true };
      throw new Error(result.error || uiMessage("m195"));
    } catch (error) {
      console.error("SubVo: subtitle source transition failed", error);
      if (!this.disposed && this.videoId === videoId && this.enabled && this.activeTrackAvailable) {
        this.startFreshSession();
      }
      return { ok: false, error: uiMessage("m196") };
    }
  }

  async importSubtitleFile(payload = {}, { restoring = false } = {}) {
    if (!this.dataConsent) return { ok: false, consentRequired: true, error: SUBTITLE_DATA_CONSENT_MESSAGE };
    if (!restoring) this.subtitleIntent = (this.subtitleIntent ?? 0) + 1;
    this.syncPage();
    if (!this.video || !this.videoId) return { ok: false, error: uiMessage("m197") };
    if (!payload.videoId || payload.videoId !== this.videoId) {
      return { ok: false, error: uiMessage("m198") };
    }
    try {
      const { cues, sourceCues } = parseSubtitleFile({
        filename: payload.filename,
        text: payload.text,
        byteSize: payload.byteSize
      });
      const phrases = segmentCues(cues);
      if (!phrases.length) return { ok: false, error: uiMessage("m199") };
      const durationIsCurrent = this.videoMetadataId === this.videoId && this.video.readyState >= 1;
      let durationChecked = false;
      if (durationIsCurrent) {
        durationChecked = validateSubtitleDuration(cues, this.video.duration).checked;
      }
      // Prepare before publishing the replacement or touching the active queue.
      const prepared = this.speechFor(phrases, cues);
      const filename = String(payload.filename ?? "Субтитры")
        .replace(/[\\/\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "Субтитры";
      const replacement = {
        id: this.makeId(),
        videoId: this.videoId,
        filename,
        cueCount: cues.length,
        cues,
        sourceCues: sourceCues.map(({ start, end, text, rawText }) => ({ start, end, text: rawText ?? text })),
        phrases,
        originalFile: { filename: String(payload.filename), text: payload.text }
      };
      const targetVideoId = this.videoId;
      const shouldRestart = this.activeSource === "file";
      if (shouldRestart) {
        const stopped = await this.stopForSubtitleChange(targetVideoId);
        if (!stopped.ok) return stopped;
      }
      if (this.disposed || targetVideoId !== this.videoId) {
        return { ok: false, error: uiMessage("m202") };
      }
      this.subtitleSources.replaceFile(replacement);
      let selectedFile = false;
      if (shouldRestart) {
        this.queueCursor = indexAtTime(this.playbackPhrases, this.video.currentTime);
        this.lastQueuedId = "";
        if (this.enabled) this.startFreshSession();
      } else if (!restoring && this.activeSource === "youtube") {
        const selected = await this.selectSubtitleSource("file");
        if (!selected.ok) return selected;
        selectedFile = true;
      }
      if (this.activeSource === "youtube") this.error = "";
      this.pushState();
      if (!restoring && !selectedFile) this.persistSubtitleSession();
      return {
        ok: true,
        durationChecked,
        state: this.snapshot(),
        message: durationChecked
          ? uiMessage("m203", {p0: filename, p1: prepared.length})
          : uiMessage("m204", {p0: filename})
      };
    } catch (error) {
      console.error("SubVo: subtitle import failed", error);
      return { ok: false, error: error instanceof Error ? error.message : uiMessage("m205") };
    }
  }

  persistSubtitleSession() {
    if (!this.dataConsent || !this.settings?.rememberSubtitles || !this.videoId || !this.fileTrack?.originalFile) return;
    const videoId = this.videoId;
    const file = this.fileTrack.originalFile;
    const source = this.activeSource;
    const work = async () => {
      if (this.disposed || !this.dataConsent || this.videoId !== videoId || !this.settings.rememberSubtitles) return;
      const response = await this.sendBackground("SUBTITLE_SESSION_SAVE", { videoId, file, source });
      if (this.disposed || !this.dataConsent || this.videoId !== videoId || !this.settings.rememberSubtitles) return;
      const notice = (response?.supported && !response.saved) || response?.ok === false
        ? uiMessage("m206")
        : "";
      if (notice !== this.subtitleStorageNotice) {
        this.subtitleStorageNotice = notice;
        this.pushState();
      }
    };
    this.subtitleSaveTail = (this.subtitleSaveTail ?? Promise.resolve()).then(work).catch(error => {
      console.error("SubVo: subtitle session save failed", error);
    });
  }

  async restoreSubtitleSession(videoId) {
    if (!this.dataConsent || !videoId) return;
    const intent = this.subtitleIntent ?? 0;
    const current = () => !this.disposed && this.dataConsent && this.settings.rememberSubtitles && this.videoId === videoId &&
      this.readVideoId() === videoId && (this.subtitleIntent ?? 0) === intent;
    const response = await this.sendBackground("SUBTITLE_SESSION_RESTORE", { videoId });
    if (!current()) return;
    if (response?.invalid || response?.ok === false && !response?.stale) {
      this.subtitleStorageNotice = uiMessage("m207");
      this.pushState();
      return;
    }
    if (!response?.record) return;
    const record = response.record;
    if (record.videoId !== videoId || !["youtube", "file"].includes(record.source)) return;
    const imported = await this.importSubtitleFile({ ...record.file, videoId }, { restoring: true });
    if (!current()) return;
    if (!imported.ok) {
      await this.sendBackground("SUBTITLE_SESSION_DISCARD", { videoId });
      if (!current()) return;
      this.subtitleStorageNotice = uiMessage("m208");
      this.pushState();
      return;
    }
    if (record.source === "file") {
      const selected = await this.selectSubtitleSource("file", { restoring: true });
      if (!selected.ok && current()) {
        this.subtitleStorageNotice = uiMessage("m209");
        this.pushState();
      }
    }
  }

  resetPreparedReadiness() {
    this.preparedReadyCues = [];
    this.activePreparedCue = null;
  }

  snapshot() {
    const hasVideo = Boolean(this.video && this.videoId);
    const trackAvailable = this.activeTrackAvailable;
    const speechPhraseCount = trackAvailable ? this.playbackPhrases.length : null;
    this.spokenPhraseCounter.select(`${this.videoId}:${this.activeSource}:${this.activeTrackKey}:${this.settings.omitSquareBrackets}:${this.settings.omitRoundBrackets}:${this.settings.normalizeSubtitles}`);
    return {
      contentScriptStateVersion: CONTENT_SCRIPT_STATE_VERSION,
      videoFound: hasVideo,
      dataConsentGranted: this.dataConsent,
      bridgeReady: this.bridgeReady,
      videoId: this.videoId,
      videoDuration: this.videoMetadataId === this.videoId && this.video?.readyState >= 1 && Number.isFinite(this.video.duration)
        ? this.video.duration : null,
      videoTitle: this.dataConsent ? (document.querySelector("h1.ytd-watch-metadata")?.textContent ?? "").trim() : "",
      videoPlaying: Boolean(this.video && !this.video.paused && !this.video.ended),
      userPaused: this.userPaused,
      source: this.activeSource,
      fileAvailable: Boolean(this.fileTrack && this.fileTrack.videoId === this.videoId),
      fileName: this.fileTrack?.filename ?? "",
      subtitleStorageNotice: this.subtitleStorageNotice ?? "",
      subtitleSourceNeedsCaptions: this.subtitleSourceNeedsCaptions === true && !trackAvailable,
      subtitlesFound: trackAvailable,
      subtitlesVisible: this.captionsVisible,
      reloadYouTubeRequired: this.reloadYouTubeRequired,
      trackFound: trackAvailable,
      trackPending: this.activeSource === "youtube" && this.trackPending,
      trackLabel: this.activeTrackLabel,
      trackLanguages: this.activeSource === "youtube" && trackAvailable ? this.trackLanguages : null,
      cueCount: speechPhraseCount ?? 0,
      sourceCueCount: trackAvailable
        ? (this.activeSource === "file"
          ? this.fileTrack?.sourceCues?.length ?? this.fileTrack?.cueCount ?? null
          : this.sourceCuesByKey.size)
        : null,
      speechPhraseCount,
      completedSpeechPhraseCount: this.spokenPhraseCounter.count,
      playbackRate: hasVideo && Number.isFinite(Number(this.video.playbackRate)) ? Number(this.video.playbackRate) : null,
      enabled: this.enabled || this.voiceResume?.pending === true,
      voiceRestoring: this.voiceResume?.pending === true,
      speaking: this.speaking,
      speakingCueId: this.speakingCueId,
      speakingLengthScale: this.speaking && Number.isFinite(Number(this.speakingLengthScale))
        ? this.speakingLengthScale
        : null,
      pausedForBuffer: Boolean(this.pauseOwner && this.pauseOwner !== "error"),
      queueCount: this.queueCount,
      pendingCount: this.pendingCount,
      queueLimit: this.settings.bufferSize,
      modelState: this.modelState,
      voiceId: this.settings.voiceId,
      scheduleWarning: this.scheduleWarning,
      error: this.error,
      errorId: this.errorId ?? 0
    };
  }

  pushState() {
    if (this.disposed || !this.dataConsent) return;
    this.voiceResume?.kick();
    this.syncBufferWaitIndicator();
    const state = this.snapshot();
    const signature = JSON.stringify(state);
    if (signature === this.lastPublishedState) return;
    this.lastPublishedState = signature;
    void this.sendBackground("PAGE_STATE", state);
  }

  syncPage() {
    if (!this.dataConsent) return;
    const id = this.readVideoId();
    const video = this.findVideo();
    const changedVideo = id !== this.videoId;
    const changedElement = video && this.video && video !== this.video;

    if (changedVideo || changedElement) {
      this.resetPage(id, video);
    } else if (video && video !== this.video) {
      this.bindVideo(video);
    } else if (!video && this.video) {
      this.unbindVideo();
    }
    if (id && video && !this.video) this.bindVideo(video);
    if (id && this.video && this.subtitleRestorePending) this.beginSubtitleRestore(id);
    this.checkCaptionButton();
    this.syncBufferWaitIndicator();
    this.pushState();
  }

  syncBufferWaitIndicator() {
    const player = document.querySelector("#movie_player");
    const host = player;
    if (!host?.isConnected) {
      this.bufferWaitElement?.remove();
      this.bufferWaitElement = null;
      return;
    }

    if (!this.bufferWaitElement || !this.bufferWaitElement.isConnected || this.bufferWaitElement.parentElement !== host) {
      this.bufferWaitElement?.remove();
      let indicator = host.querySelector("#subvo-buffer-wait-indicator");
      if (!indicator) {
        indicator = document.createElement("div");
        indicator.id = "subvo-buffer-wait-indicator";
        indicator.className = "subvo-buffer-wait-indicator";
        indicator.setAttribute("aria-hidden", "true");
        for (let index = 0; index < 3; index += 1) {
          const dot = document.createElement("span");
          dot.className = "subvo-buffer-wait-dot";
          indicator.append(dot);
        }
        host.append(indicator);
      }
      this.bufferWaitElement = indicator;
    }
    const visible = Boolean(
      this.enabled &&
      this.video?.paused &&
      !this.userPaused &&
      !this.seeking &&
      (this.pauseOwner === "buffer" || this.pauseOwner === "catchup")
    );
    this.bufferWaitElement.style.setProperty("--subvo-wait-accent",
      (ACCENT_THEMES[this.settings.accentColor] ?? ACCENT_THEMES.purple)[2]);
    this.bufferWaitElement.classList.toggle("subvo-buffer-wait-visible", visible);
  }

  resetPage(id, video) {
    this.clearYouTubeReloadHint();
    this.subtitleSourceNeedsCaptions = false;
    const oldVideoId = this.videoId;
    this.cancelVoiceResume(false);
    if (oldVideoId && oldVideoId !== id) {
      this.enabled = false;
      if (id) this.clearVoiceIntent(oldVideoId);
    }
    this.subtitleRestoreGeneration = (this.subtitleRestoreGeneration ?? 0) + 1;
    this.subtitleRestorePending = Boolean(this.dataConsent && id && this.settings.rememberSubtitles);
    this.subtitleStorageNotice = "";
    if (this.voicePreview && (this.voicePreview.videoId !== id || this.voicePreview.video !== video)) {
      void this.cancelVoicePreview(this.voicePreview.token, { resume: false, message: uiMessage("m210") });
    }
    this.clearVoiceWork();
    this.seekCompletePending = false;
    this.pauseOwner = "";
    this.resumeSignal = "";
    this.userPaused = Boolean(video?.paused);
    this.videoId = id;
    this.videoMetadataId = "";
    this.subtitleSources.resetForVideo();
    this.trackKey = "";
    this.trackVideoId = "";
    this.trackLabel = "";
    this.trackLanguages = null;
    this.latestTimedTextRequestId = 0;
    this.pendingTrackKey = "";
    this.pendingTrackLabel = "";
    this.pendingTrackLanguages = null;
    this.pendingTrackRequestId = 0;
    this.pendingTrackCues.clear();
    this.pendingTrackSourceCues.clear();
    this.trackPending = false;
      this.youtubeCaptionsVisible = null;
    this.cuesByKey.clear();
    this.youtubeCues = [];
    this.sourceCuesByKey.clear();
    this.phrases = [];
    this.queueCursor = 0;
    this.lastQueuedId = "";
    this.sessionId = this.makeId() + ":" + id;
    this.generation += 1;
    this.lastTime = NaN;
    this.unbindVideo();
    if (id && video) this.bindVideo(video);
    this.observeCaptionButton();
    if (this.sessionActive) {
      void this.sendOffscreen("SESSION_DISABLE", { sessionId: this.sessionId });
      this.sessionActive = false;
    }
    this.error = "";
    this.lagWarning.reset();
    this.pushState();
    if (id && !video && this.dataConsent && this.settings.rememberSubtitles) {
      void this.sendBackground("SUBTITLE_SESSION_CHECK_VIDEO", { videoId: id });
    }
    if (this.subtitleRestorePending && video) this.beginSubtitleRestore(id);
    if (id && !this.enabled && (this.restoreVoiceAfterConsent || this.consentPreviouslyGranted)) {
      void this.lookupVoiceIntent(id).catch(error => console.error("SubVo: voice restore lookup failed", error));
    }
    this.restoreVoiceAfterConsent = false;
  }

  beginSubtitleRestore(id) {
    if (!this.dataConsent || !this.subtitleRestorePending || this.subtitleRestoreRunning === this.subtitleRestoreGeneration) return;
    const generation = this.subtitleRestoreGeneration;
    this.subtitleRestoreRunning = generation;
    void this.restoreSubtitleSession(id)
      .catch(error => console.error("SubVo: subtitle session restore failed", error))
      .finally(() => {
        if (this.disposed || this.subtitleRestoreGeneration !== generation) return;
        this.subtitleRestorePending = false;
        if (this.enabled && !this.sessionActive && this.activeTrackAvailable) this.startFreshSession();
      });
  }

  onNavigation() {
    queueMicrotask(() => this.syncPage());
  }

  bindVideo(video) {
    if (this.video === video) return;
    this.unbindVideo();
    this.video = video;
    const onPlay = () => this.onPlay();
    const onPause = () => this.onPause();
    const onSeekStart = () => this.onSeeking();
    const onSeekEnd = () => this.onSeeked();
    const onTime = () => this.onTimeUpdate();
    const onEnded = () => this.onEnded();
    const onError = () => this.onVideoError();
    const onLoadedMetadata = () => {
      this.acceptVideoMetadata();
      this.pushState();
    };
    const onVolume = () => this.ducking.onVolumeChange(video);
    const onRate = () => {
      const previousBaseRate = this.playbackRate.baseRate;
      this.playbackRate.onRateChange(video);
      if (this.playbackRate.baseRate !== previousBaseRate) this.sendTick();
      this.updateVideoRate();
      this.pushState();
    };
    const listeners = [
      ["play", onPlay],
      ["pause", onPause],
      ["seeking", onSeekStart],
      ["seeked", onSeekEnd],
      ["timeupdate", onTime],
      ["ended", onEnded],
      ["error", onError],
      ["loadedmetadata", onLoadedMetadata],
      ["volumechange", onVolume],
      ["ratechange", onRate]
    ];
    for (const [type, handler] of listeners) video.addEventListener(type, handler);
    this.videoListeners = listeners;
    this.lastTime = video.currentTime;
    if (video.readyState >= 1) this.acceptVideoMetadata();
  }

  unbindVideo() {
    this.ducking.restore();
    this.playbackRate.restore();
    if (this.video) {
      for (const [type, handler] of this.videoListeners) {
        this.video.removeEventListener(type, handler);
      }
    }
    this.videoListeners = [];
    this.video = null;
  }

  observeCaptionButton() {
    this.captionObserver?.disconnect();
    const player = document.querySelector("#movie_player");
    if (!player) return;
    this.captionObserver = new MutationObserver(() => this.checkCaptionButton());
    this.captionObserver.observe(player, {
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-pressed"]
    });
  }

  checkCaptionButton() {
    const button = document.querySelector("#movie_player .ytp-subtitles-button");
    const visible = readCaptionVisibility(button);
    if (visible === null) {
      const changed = this.youtubeCaptionsVisible !== null;
      this.youtubeCaptionsVisible = null;
      this.clearYouTubeReloadHint();
      if (changed) this.pushState();
      return;
    }
    if (this.youtubeCaptionsVisible === visible) {
      this.scheduleYouTubeReloadHint();
      return;
    }
    this.youtubeCaptionsVisible = visible;
    if (visible) this.subtitleSourceNeedsCaptions = false;
    this.scheduleYouTubeReloadHint();
    this.pushState();
  }

  clearYouTubeReloadHint() {
    if (this.reloadYouTubeHintTimer !== null) clearTimeout(this.reloadYouTubeHintTimer);
    this.reloadYouTubeHintTimer = null;
    this.reloadYouTubeRequired = false;
  }

  scheduleYouTubeReloadHint() {
    const canOffer = shouldOfferSubtitleReloadHint({
      dataConsentGranted: this.dataConsent,
      supportedPage: isSupportedYouTubeUrl(location.href),
      videoFound: Boolean(this.video && this.videoId),
      videoId: this.videoId,
      source: this.activeSource,
      bridgeReady: this.bridgeReady,
      subtitlesVisible: this.youtubeCaptionsVisible,
      trackFound: this.activeTrackAvailable,
      trackPending: this.trackPending,
      error: this.error
    });
    if (!canOffer) {
      this.clearYouTubeReloadHint();
      return;
    }
    if (this.reloadYouTubeRequired || this.reloadYouTubeHintTimer !== null) return;
    const expectedVideoId = this.videoId;
    this.reloadYouTubeHintTimer = setTimeout(() => {
      this.reloadYouTubeHintTimer = null;
      if (expectedVideoId !== this.videoId || !shouldOfferSubtitleReloadHint({
        dataConsentGranted: this.dataConsent,
        supportedPage: isSupportedYouTubeUrl(location.href),
        videoFound: Boolean(this.video && this.videoId),
        videoId: this.videoId,
        source: this.activeSource,
        bridgeReady: this.bridgeReady,
        subtitlesVisible: this.youtubeCaptionsVisible,
        trackFound: this.activeTrackAvailable,
        trackPending: this.trackPending,
        error: this.error
      })) return;
      this.reloadYouTubeRequired = true;
      this.pushState();
    }, 1800);
  }

  onPageMessage(event) {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (
      data?.channel === bridgeChannel &&
      data.marker === "subvo-local" &&
      data.type === "BRIDGE_READY" && this.dataConsent &&
      data.consentVersion === SUBTITLE_DATA_CONSENT_VERSION
    ) {
      this.bridgeReady = true;
      clearTimeout(this.bridgeCheckTimer);
      if (messageKey(this.error) === "m174") this.error = "";
      this.checkCaptionButton();
      this.scheduleYouTubeReloadHint();
      this.pushState();
      return;
    }
    if (
      !data || typeof data !== "object" ||
      !this.dataConsent ||
      data.channel !== bridgeChannel || data.marker !== "subvo-local" ||
      !["TRACK_REQUESTED", "TIMED_TEXT", "TIMED_TEXT_ERROR"].includes(data.type) ||
      data.videoId !== this.readVideoId() ||
      typeof data.trackKey !== "string" || data.trackKey.length > 240 ||
      typeof data.trackLabel !== "string" || data.trackLabel.length > 160 ||
      typeof data.format !== "string" || data.format.length > 24 ||
      !Number.isSafeInteger(data.requestId) || data.requestId < 1
    ) return;
    if (data.type === "TIMED_TEXT") {
      if (!isTimedTextPayloadWithinLimit(data.payload)) return;
    }
    if (data.videoId !== this.videoId) this.syncPage();
    if (data.videoId !== this.videoId) return;
    if (data.type === "TRACK_REQUESTED") this.beginTrackRequest(data);
    else if (data.type === "TIMED_TEXT_ERROR") this.failTrackResponse(data);
    else this.acceptCaptions(data);
  }

  beginTrackRequest(data) {
    this.clearYouTubeReloadHint();
    if (data.requestId <= this.latestTimedTextRequestId) return;
    this.latestTimedTextRequestId = data.requestId;
    const requestedKey = data.trackKey;
    const currentRequestedKey = this.trackPending ? this.pendingTrackKey : this.trackKey;
    if (requestedKey === currentRequestedKey) {
      if (this.trackPending) {
        this.pendingTrackLabel = this.normalizeTrackLabel(data.trackLabel);
        this.pendingTrackLanguages = normalizeTrackLanguages(data.trackLanguages?.source, data.trackLanguages?.target ?? "");
        this.pendingTrackRequestId = data.requestId;
      }
      if (this.activeSource === "youtube") this.error = "";
      this.pushState();
      return;
    }

    // Keep the YouTube cache separate while a file source is active.
    if (this.activeSource === "youtube") {
      this.clearVoiceWork();
      this.generation += 1;
      this.cueDispatchPending = false;
      this.cueDispatchGeneration = this.generation;
      this.resumeOwnedPause({ allowDisabled: true });
    }
    this.trackKey = "";
    this.trackVideoId = "";
    this.trackLabel = this.normalizeTrackLabel(data.trackLabel);
    this.trackLanguages = null;
    this.pendingTrackKey = requestedKey;
    this.pendingTrackLabel = this.trackLabel;
    this.pendingTrackLanguages = normalizeTrackLanguages(data.trackLanguages?.source, data.trackLanguages?.target ?? "");
    this.pendingTrackRequestId = data.requestId;
    this.pendingTrackCues.clear();
    this.pendingTrackSourceCues.clear();
    this.trackPending = true;
    if (this.activeSource === "youtube") {
      this.queueCursor = 0;
      this.lastQueuedId = "";
      if (this.activeSource === "youtube") this.error = "";
    }
    this.pushState();
  }

  failTrackResponse(data) {
    if (
      data.requestId !== this.latestTimedTextRequestId ||
      (this.trackPending && data.trackKey !== this.pendingTrackKey) ||
      (!this.trackPending && data.trackKey !== this.trackKey)
    ) return;
    if (this.trackPending) {
      this.trackPending = false;
      this.pendingTrackKey = "";
      this.pendingTrackLabel = "";
      this.pendingTrackLanguages = null;
      this.pendingTrackRequestId = 0;
      this.pendingTrackCues.clear();
      this.pendingTrackSourceCues.clear();
    }
    const status = Number.isInteger(data.status) ? Math.max(0, Math.min(599, data.status)) : 0;
    if (this.activeSource === "youtube") this.error = timedTextFailureMessage({ code: data.code, status });
    this.pushState();
  }

  mergeParsedCues(target, parsed) {
    const timingOrdinals = new Map();
    for (const cue of parsed.slice(0, LIMITS.captionCount)) {
      const baseKey = cue.start.toFixed(3) + "|" + cue.end.toFixed(3) + "|" + cue.speaker;
      const ordinal = timingOrdinals.get(baseKey) ?? 0;
      timingOrdinals.set(baseKey, ordinal + 1);
      const key = baseKey + "|" + ordinal;
      const prior = target.get(key);
      if (!prior) target.set(key, cue);
      else if (
        prior.text !== cue.text ||
        prior.normalizationText !== cue.normalizationText ||
        prior.normalizationMarks !== cue.normalizationMarks ||
        prior.rawText !== cue.rawText ||
        JSON.stringify(prior.sourceSegments) !== JSON.stringify(cue.sourceSegments) ||
        prior.speaker !== cue.speaker
      ) {
        target.set(key, cue);
      }
    }
  }

  acceptCaptions(data) {
    if (!this.dataConsent ||
      data.requestId !== this.latestTimedTextRequestId ||
      (this.trackPending && data.trackKey !== this.pendingTrackKey) ||
      (!this.trackPending && data.trackKey !== this.trackKey)
    ) return;
    let parsed;
    let sourceParsed;
    try {
      parsed = parseCaptions(data.payload, data.format);
      sourceParsed = parseCaptions(data.payload, data.format, { retainSourceText: true, preserveDuplicates: true });
    } catch (error) {
      const message = String(error?.message ?? "");
      const code = messageKey(message) === "m326"
        ? "html"
        : ["m241", "m328"].includes(messageKey(message))
          ? "unsupported"
          : "parse";
      if (this.trackPending) {
        this.trackPending = false;
        this.pendingTrackKey = "";
        this.pendingTrackLabel = "";
        this.pendingTrackLanguages = null;
        this.pendingTrackRequestId = 0;
        this.pendingTrackCues.clear();
        this.pendingTrackSourceCues.clear();
      }
      if (this.activeSource === "youtube") {
        this.error = code === "parse"
          ? uiMessage("m212")
          : timedTextFailureMessage({ code });
      }
      this.pushState();
      return;
    }

    if (!parsed.length) {
      if (this.trackPending) {
        this.trackPending = false;
        this.pendingTrackKey = "";
        this.pendingTrackLabel = "";
        this.pendingTrackLanguages = null;
        this.pendingTrackRequestId = 0;
        this.pendingTrackCues.clear();
        this.pendingTrackSourceCues.clear();
      }
      if (this.activeSource === "youtube") this.error = timedTextFailureMessage({ code: "empty" });
      this.pushState();
      return;
    }

    if (this.trackPending && data.trackKey === this.pendingTrackKey) {
      this.mergeParsedCues(this.pendingTrackCues, parsed);
      this.mergeParsedCues(this.pendingTrackSourceCues, sourceParsed);
      const candidateCues = [...this.pendingTrackCues.values()].sort((a, b) => a.start - b.start || a.end - b.end);
      const candidatePhrases = segmentCues(candidateCues);
      if (candidatePhrases.length < MIN_VALID_TRACK_PHRASES) {
        if (this.activeSource === "youtube") this.error = "";
        this.pushState();
        return;
      }
      this.trackKey = this.pendingTrackKey;
      this.trackVideoId = this.videoId;
      this.trackLabel = this.pendingTrackLabel;
      this.trackLanguages = this.pendingTrackLanguages;
      this.cuesByKey = this.pendingTrackCues;
      this.sourceCuesByKey = this.pendingTrackSourceCues;
      this.pendingTrackCues = new Map();
      this.pendingTrackSourceCues = new Map();
      this.pendingTrackKey = "";
      this.pendingTrackLabel = "";
      this.pendingTrackLanguages = null;
      this.pendingTrackRequestId = 0;
      this.trackPending = false;
      this.phrases = candidatePhrases;
      this.youtubeCues = candidateCues;
      this.subtitleSourceNeedsCaptions = false;
      const prepared = this.speechFor(this.phrases, this.youtubeCues);
      if (this.activeSource === "youtube") {
        this.queueCursor = indexAtTime(prepared, this.video?.currentTime ?? 0);
        this.lastQueuedId = "";
        this.error = "";
      }
      if (this.activeSource === "youtube" && this.enabled && this.activeTrackAvailable) this.startFreshSession();
      this.pushState();
      return;
    }

    if (!this.trackKey || data.trackKey !== this.trackKey) return;
    const current = this.activeSource === "youtube" && this.sessionActive && this.settings.normalizeSubtitles
      ? this.playbackPhrases : null;
    if (current) this.rememberFinishedPosition();
    this.mergeParsedCues(this.cuesByKey, parsed);
    this.mergeParsedCues(this.sourceCuesByKey, sourceParsed);
    this.youtubeCues = [...this.cuesByKey.values()].sort((a, b) => a.start - b.start || a.end - b.end);
    this.phrases = segmentCues(this.youtubeCues);
    const prepared = this.speechFor(this.phrases, this.youtubeCues);

    if (current && queuedTextChanged(current, prepared, this.queueCursor + this.settings.bufferSize)) {
      this.resetForCurrentTime("phrase-preparation-change");
      return;
    }
    if (this.activeSource === "youtube" && this.lastQueuedId) {
      const previous = prepared.findIndex((phrase) => phrase.id === this.lastQueuedId);
      if (previous >= 0) this.queueCursor = Math.max(this.queueCursor, previous + 1);
    } else if (this.activeSource === "youtube" && !this.sessionActive) {
      this.queueCursor = indexAtTime(prepared, this.video?.currentTime ?? 0);
    }
    if (this.activeSource === "youtube") this.error = "";
    if (this.activeSource === "youtube" && this.enabled && this.activeTrackAvailable) {
      if (!this.sessionActive) this.startFreshSession();
      else this.queueMore();
    }
    this.pushState();
  }

  normalizeTrackLabel(value) {
    const clean = String(value)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean) return "Дорожка YouTube";
    if (/^ru(?:-|$)/i.test(clean)) return "Русский";
    return clean.slice(0, 96);
  }

  queueVoiceIntent(type, payload) {
    const work = () => this.sendBackground(type, payload);
    this.voiceIntentTail = (this.voiceIntentTail ?? Promise.resolve()).then(work).catch(() => null);
  }

  saveVoiceIntent() {
    if (!this.videoId || !["file", "youtube"].includes(this.activeSource)) return;
    this.voiceIntentVideoId = this.videoId;
    this.queueVoiceIntent("VOICE_INTENT_SET", { videoId: this.videoId, source: this.activeSource });
  }

  clearVoiceIntent(videoId = this.voiceIntentVideoId) {
    if (!videoId) return;
    this.queueVoiceIntent("VOICE_INTENT_CLEAR", { videoId });
    if (this.voiceIntentVideoId === videoId) this.voiceIntentVideoId = "";
  }

  cancelVoiceResume(clear = false) {
    this.voiceResumeLookupGeneration = (this.voiceResumeLookupGeneration ?? 0) + 1;
    this.voiceResume?.cancel();
    if (clear) this.clearVoiceIntent(this.voiceIntentVideoId || this.videoId);
  }

  async lookupVoiceIntent(videoId) {
    if (!this.dataConsent) return;
    const generation = this.voiceResumeLookupGeneration = (this.voiceResumeLookupGeneration ?? 0) + 1;
    const response = await this.sendBackground("VOICE_INTENT_GET", { videoId });
    if (this.disposed || generation !== this.voiceResumeLookupGeneration || this.enabled ||
      this.videoId !== videoId || this.readVideoId() !== videoId) return;
    const intent = response?.intent;
    if (!intent || intent.enabled !== true || intent.videoId !== videoId ||
      !["file", "youtube"].includes(intent.source) || !this.voiceResume) return;
    this.voiceIntentVideoId = videoId;
    this.voiceResume.start(intent);
    this.pushState();
  }

  async checkVoiceResume(intent) {
    if (!this.dataConsent) return "failed";
    if (this.disposed || this.videoId !== intent.videoId || this.readVideoId() !== intent.videoId) return "failed";
    if (!this.settingsLoaded || !this.video || this.video.isConnected === false ||
      this.video.readyState < 1 || this.subtitleRestorePending) return "wait";
    if (this.activeSource !== intent.source) {
      return intent.source === "file" && !this.fileTrack ? "failed" : "wait";
    }
    if (!this.activeTrackAvailable || !this.playbackPhrases.length) {
      return intent.source === "file" ? "failed" : "wait";
    }
    if (intent.source === "youtube" && !this.bridgeReady) return "wait";
    const voiceId = this.settings.voiceId;
    const model = await this.sendOffscreen("GET_MODEL_STATE", { voiceId });
    if (voiceId !== this.settings.voiceId) return "wait";
    if (model?.status === "ready") {
      this.modelState = model;
      return "ready";
    }
    return ["checking", "verifying", "downloading"].includes(model?.status) ? "wait" : "failed";
  }

  finishVoiceResume(intent) {
    if (!this.dataConsent || this.disposed || this.videoId !== intent.videoId || this.readVideoId() !== intent.videoId ||
      this.activeSource !== intent.source || !this.activeTrackAvailable || !this.video) return;
    this.enabled = true;
    this.userPaused = Boolean(this.video.paused);
    this.pausePreparationPending = false;
    this.error = "";
    if (!this.sessionActive) this.startFreshSession();
    this.pushState();
  }

  failVoiceResume(intent, message) {
    this.clearVoiceIntent(intent.videoId);
    if (!this.disposed && this.videoId === intent.videoId) {
      this.error = message;
      this.pushState();
    }
  }

  async enable() {
    if (!this.dataConsent) return { ok: false, consentRequired: true, error: SUBTITLE_DATA_CONSENT_MESSAGE };
    this.syncPage();
    this.cancelVoiceResume(true);
    if (!this.video || !this.videoId) {
      this.error = uiMessage("m215");
      this.pushState();
      return { ok: false, error: this.error };
    }
    if (!this.activeTrackAvailable) {
      this.error = this.activeSource === "file"
        ? uiMessage("m216")
        : this.trackPending
          ? uiMessage("m217")
          : uiMessage("m218");
      this.pushState();
      return { ok: false, error: this.error };
    }
    this.enabled = true;
    this.saveVoiceIntent();
    this.userPaused = Boolean(this.video.paused);
    this.error = "";
    this.startFreshSession();
    this.pushState();
    return { ok: true, state: this.snapshot() };
  }

  disable({ message = "" } = {}) {
    this.cancelVoiceResume(true);
    const extensionPausedVideo = Boolean(this.pauseOwner && this.video?.paused);
    this.enabled = false;
    this.seekCompletePending = false;
    this.userPaused = Boolean(this.video?.paused && !this.pauseOwner);
    this.generation += 1;
    this.ducking.restore();
    this.playbackRate.restore();
    this.speaking = false;
    this.speakingCueId = "";
    this.speakingCueEnd = NaN;
    this.speechTiming = null;
    this.resetPreparedReadiness();
    this.lagWarning.reset();
    this.pauseOwner = "";
    this.resumeSignal = "";
    this.queueCount = 0;
    this.pendingCount = 0;
    this.synthesizing = false;
    if (this.sessionActive) {
      void this.sendOffscreen("SESSION_DISABLE", { sessionId: this.sessionId });
      this.sessionActive = false;
    }
    this.error = message;
    if (extensionPausedVideo) {
      this.pauseOwner = "buffer";
      this.resumeOwnedPause({ allowDisabled: true });
    }
    this.pushState();
    return { ok: true, state: this.snapshot() };
  }

  async retryModel() {
    if (!this.sessionActive && this.enabled && this.activeTrackAvailable) {
      this.startFreshSession();
    }
    const result = await this.sendOffscreen("MODEL_DOWNLOAD", {
      sessionId: this.sessionId,
      generation: this.generation,
      voiceId: this.settings.voiceId
    });
    this.pushState();
    return result ?? { ok: false };
  }

  startFreshSession() {
    if (!this.dataConsent) return;
    if (this.sessionActive || this.subtitleRestorePending || !this.enabled || !this.video || !this.activeTrackAvailable) return;
    this.clearSpeechPosition();
    this.error = "";
    this.seekCompletePending = false;
    this.generation += 1;
    this.sessionId = this.makeId() + ":" + this.videoId;
    this.sessionActive = true;
    this.playbackRate.start(this.video);
    this.resetPreparedReadiness();
    this.sessionReady = false;
    this.cueDispatchPending = false;
    this.userPaused = Boolean(this.video.paused);
    this.pausePreparationPending = false;
    this.queueCount = 0;
    this.pendingCount = 0;
    this.synthesizing = false;
    this.speaking = false;
    this.speakingCueId = "";
    this.speakingCueEnd = NaN;
    this.speechTiming = null;
    this.pauseOwner = "";
    this.lagWarning.reset();
    this.lastQueuedId = "";
      this.queueCursor = indexAtTime(this.playbackPhrases, this.video.currentTime);
    const sessionId = this.sessionId;
    const generation = this.generation;
    void this.sendOffscreen("SESSION_START", this.sessionPayload())
      .then((result) => {
        if (!this.sessionActive || this.sessionId !== sessionId || this.generation !== generation) return;
        if (result?.ok === false) {
          this.error = result.error || uiMessage("m219");
          this.enabled = false;
          this.sessionActive = false;
          this.cancelVoiceResume(true);
          this.pushState();
          return;
        }
        this.sessionReady = true;
        this.sendTick();
        this.queueMore();
      })
      .catch((error) => {
        if (this.sessionId !== sessionId || this.generation !== generation) return;
        this.error = String(error?.message ?? uiMessage("m219"));
        this.enabled = false;
        this.sessionActive = false;
        this.cancelVoiceResume(true);
        this.pushState();
      });
    this.pushState();
  }

  resetForCurrentTime(reason = "seek") {
    if (!this.sessionActive || !this.video || !this.enabled) return;
    this.seekCompletePending = false;
    this.resetPreparedReadiness();
    this.generation += 1;
    this.sessionReady = false;
    this.cueDispatchPending = false;
    this.cueDispatchGeneration = this.generation;
    this.ducking.restore();
    this.playbackRate.restore();
    this.speaking = false;
    this.speakingCueId = "";
    this.speakingCueEnd = NaN;
    this.speechTiming = null;
    this.queueCount = 0;
    this.pendingCount = 0;
    this.synthesizing = false;
    this.lastQueuedId = "";
    const resume = resumeSpeech(this.playbackPhrases, this.video.currentTime, this.completedPosition, this.playbackCues, this.settings);
    this.queueCursor = resume.index;
    this.partialCue = resume.partial;
    this.userPaused = Boolean(this.video.paused && !this.pauseOwner);
    this.pausePreparationPending = false;
    this.error = "";
    this.lagWarning.reset();
    const sessionId = this.sessionId;
    const generation = this.generation;
    void this.sendOffscreen("SESSION_RESET", {
      ...this.sessionPayload(),
      reason
    }).then((result) => {
      if (!this.sessionActive || this.sessionId !== sessionId || this.generation !== generation) return;
      if (result?.ok === false) {
        this.error = result.error || uiMessage("m221");
        this.pushState();
        return;
      }
      this.sessionReady = true;
      this.sendTick();
      this.queueMore();
    }).catch((error) => {
      if (this.sessionId === sessionId && this.generation === generation) {
        this.error = String(error?.message ?? uiMessage("m221"));
        this.pushState();
      }
    });
    this.pushState();
  }

  sessionPayload() {
    return {
      sessionId: this.sessionId,
      generation: this.generation,
      videoId: this.videoId,
      trackKey: this.activeTrackKey,
      trackLabel: this.activeTrackLabel,
      voiceId: this.settings.voiceId,
      speechVolume: this.settings.speechVolume,
      minimumVideoRate: this.settings.minimumVideoRate,
      baselineVideoRate: this.getBaselineVideoRate(),
      cueCount: this.playbackPhrases.length,
      currentTime: Math.max(0, Number(this.video?.currentTime) || 0),
      playing: Boolean(this.video && !this.video.paused && !this.video.ended),
      userPaused: this.userPaused,
      prepareWhilePaused: this.settings.prepareWhilePaused,
      bufferLimit: this.settings.bufferSize,
      autoSpeedEnabled: true
    };
  }

  getBaselineVideoRate() {
    return normalizePlaybackRate(this.playbackRate.baseRate ?? this.video?.playbackRate);
  }

  queueMore() {
    if (!this.dataConsent) return;
    if (this.userPaused && this.pausePreparationPending) return;
    if (!canDispatchSubtitleQueue({
      sessionActive: this.sessionActive,
      sessionReady: this.sessionReady,
      cueDispatchPending: this.cueDispatchPending,
      seeking: this.seeking,
      seekCompletePending: this.seekCompletePending,
      enabled: this.enabled,
      hasVideo: Boolean(this.video),
      userPaused: this.userPaused,
      prepareWhilePaused: this.settings.prepareWhilePaused,
      trackAvailable: this.activeTrackAvailable,
      phraseCount: this.playbackPhrases.length
    })) return;
    const occupied =
      this.queueCount +
      this.pendingCount +
      Number(this.synthesizing) +
      Number(this.speaking);
    const capacity = Math.max(0, this.settings.bufferSize - occupied);
    if (!capacity) return;
    const cues = this.playbackPhrases.slice(this.queueCursor, this.queueCursor + capacity).map((cue, offset) => ({
      ...(this.partialCue?.id === cue.id ? this.partialCue : cue),
      nextStart: this.playbackPhrases[this.queueCursor + offset + 1]?.start ?? cue.end
    }));
    if (!cues.length) return;
    const sessionId = this.sessionId;
    const generation = this.generation;
    const startCursor = this.queueCursor;
    this.cueDispatchPending = true;
    this.cueDispatchGeneration = generation;
    void this.sendOffscreen("SESSION_CUES", {
      sessionId,
      generation,
      cueCount: this.playbackPhrases.length,
      cues
    }).then((result) => {
      if (!this.sessionActive || this.sessionId !== sessionId || this.generation !== generation) return;
      const accepted = Math.max(0, Math.min(cues.length, Number(result?.acceptedCount) || 0));
      if (result && Number.isFinite(Number(result.queueCount))) {
        this.queueCount = Math.max(0, Number(result.queueCount));
        this.pendingCount = Math.max(0, Number(result.pendingCount) || 0);
        this.synthesizing = result.synthesizing === true;
        this.speaking = result.speaking === true;
      }
      if (accepted > 0) {
        this.partialCue = null;
        this.queueCursor = startCursor + accepted;
        this.lastQueuedId = cues[accepted - 1].id;
      }
      if (result?.ok === false) {
        this.error = result.error || uiMessage("m223");
      }
      this.pushState();
    }).catch((error) => {
      if (this.sessionId === sessionId && this.generation === generation) {
        this.error = String(error?.message ?? uiMessage("m223"));
        this.pushState();
      }
    }).finally(() => {
      if (this.sessionId === sessionId && this.generation === generation && this.cueDispatchGeneration === generation) {
        this.cueDispatchPending = false;
      }
    });
  }

  onPlay() {
    this.pausePreparationPending = false;
    if (this.resumeSignal === "voice-preview-resume") {
      this.resumeSignal = "";
    } else if (this.voicePreview) {
      this.voicePreview.userIntentChanged = true;
      this.userPaused = true;
      this.resumeSignal = "voice-preview-guard";
      void this.sendTick("user");
      const preview = this.voicePreview;
      queueMicrotask(() => {
        if (this.voicePreview === preview && this.video === preview.video && !preview.video.paused) {
          preview.video.pause();
        }
      });
      this.pushState();
      return;
    }
    if (this.resumeSignal === "extension") {
      this.resumeSignal = "";
      this.pauseOwner = "";
      this.userPaused = false;
      this.sendTick();
      this.updateVideoRate();
      this.pushState();
      return;
    }
    const wasUserPaused = this.userPaused;
    this.userPaused = false;
    this.pauseOwner = "";
    if (wasUserPaused && this.enabled && this.activeTrackAvailable) {
      if (this.speaking) this.ducking.start(this.video);
      this.sendTick();
      this.queueMore();
    } else if (this.enabled && this.activeTrackAvailable) {
      if (!this.sessionActive) this.startFreshSession();
      else {
        this.queueMore();
        this.sendTick();
      }
    }
    this.updateVideoRate();
    this.pushState();
  }

  onPause() {
    if (this.resumeSignal === "voice-preview-guard") {
      this.resumeSignal = "";
      this.userPaused = true;
      this.pushState();
      return;
    }
    if (this.resumeSignal === "voice-preview-pause") this.resumeSignal = "";
    if (this.resumeSignal === "extension") return;
    if (this.seeking) return;
    if (this.pauseOwner) {
      this.sendTick("extension");
      this.pushState();
      return;
    }
    this.userPaused = true;
    this.pausePreparationPending = true;
    this.ducking.restore({ durationMs: 100 });
    this.updateVideoRate();
    if (this.sessionActive) {
      void this.sendTick("user");
    }
    this.pushState();
  }

  onSeeking() {
    if (!this.video || !this.enabled) return;
    this.clearSpeechPosition();
    this.seeking = true;
    this.seekCompletePending = true;
    this.ducking.restore();
    this.playbackRate.restore();
    this.speaking = false;
    this.speakingCueId = "";
    this.speakingCueEnd = NaN;
    this.speechTiming = null;
    this.generation += 1;
    this.sessionReady = false;
    this.cueDispatchPending = false;
    this.cueDispatchGeneration = this.generation;
    this.lastQueuedId = "";
    this.queueCursor = indexAtTime(this.playbackPhrases, this.video.currentTime);
    this.userPaused = Boolean(this.video.paused && !this.pauseOwner);
    this.pausePreparationPending = false;
    this.error = "";
    this.lagWarning.reset();
    const sessionId = this.sessionId;
    const generation = this.generation;
    void this.sendOffscreen("SESSION_SEEK", {
      ...this.sessionPayload(),
      generation: this.generation,
      currentTime: this.video.currentTime,
      seeking: true
    }).then((result) => {
      if (!this.sessionActive || this.sessionId !== sessionId || this.generation !== generation) return;
      this.sessionReady = result?.ok !== false;
      if (this.seeking && Number.isFinite(Number(result?.readyCount))) {
        this.queueCount = Math.max(0, Number(result.readyCount));
        this.pendingCount = 0;
        this.synthesizing = false;
        this.speaking = false;
      }
      if (!this.sessionReady) this.error = result.error || uiMessage("m225");
      if (!this.seeking) this.queueMore();
      this.pushState();
    }).catch((error) => {
      if (this.sessionId === sessionId && this.generation === generation) {
        this.error = String(error?.message ?? uiMessage("m225"));
        this.pushState();
      }
    });
    this.pushState();
  }

  onSeeked() {
    if (!this.video || !this.enabled) return;
    this.seeking = false;
    this.seekCompletePending = true;
    this.lastTime = this.video.currentTime;
    this.queueCursor = indexAtTime(this.playbackPhrases, this.video.currentTime);
    const sessionId = this.sessionId;
    const generation = this.generation;
    const priorityCues = this.playbackPhrases
      .slice(this.queueCursor, this.queueCursor + this.settings.bufferSize)
      .map((phrase, offset) => ({
        ...phrase,
        nextStart: this.playbackPhrases[this.queueCursor + offset + 1]?.start ?? phrase.end
      }));
    void this.sendOffscreen("SESSION_SEEK_COMPLETE", {
      ...this.sessionPayload(),
      generation,
      currentTime: this.video.currentTime,
      priorityCues,
      seeking: false
    }).then((result) => {
      if (!this.sessionActive || this.sessionId !== sessionId || this.generation !== generation) return;
      this.seekCompletePending = false;
      this.sessionReady = result?.ok !== false;
      if (!this.sessionReady) this.error = result.error || uiMessage("m227");
      else {
        if (Number.isFinite(Number(result?.readyCount))) {
          this.queueCount = Math.max(0, Number(result.readyCount));
          this.pendingCount = Math.max(0, Number(result.pendingCount) || 0);
          this.synthesizing = result.synthesizing === true;
          this.speaking = result.speaking === true;
        }
        this.sendTick();
        this.queueMore();
        const readyEnd = preparedPrefixEnd(
          this.playbackPhrases,
          this.video.currentTime,
          this.activePreparedCue,
          this.preparedReadyCues,
          this.video.duration
        );
        if (shouldResumePreparedPause({
          enabled: this.enabled,
          pauseOwner: this.pauseOwner,
          userPaused: this.userPaused,
          seeking: this.seeking,
          currentTime: this.video.currentTime,
          preparedEnd: readyEnd
        })) {
          this.resumeOwnedPause();
        }
      }
      this.pushState();
    }).catch((error) => {
      if (this.sessionId === sessionId && this.generation === generation) {
        this.seekCompletePending = false;
        this.error = String(error?.message ?? uiMessage("m227"));
        this.pushState();
      }
    });
  }

  onTimeUpdate() {
    if (!this.video) return;
    const currentTime = this.video.currentTime;
    if (!this.seeking && isJump(this.lastTime, currentTime)) {
      this.seeking = true;
      this.onSeeking();
      this.seeking = false;
      this.onSeeked();
    }
    this.lastTime = currentTime;
    if (this.enabled && this.sessionActive) {
      this.sendTick();
      this.queueMore();
    }
    this.updateVideoRate();
  }

  onEnded() {
    this.disable();
    this.error = uiMessage("m229");
    this.pushState();
  }

  onVideoError() {
    this.cancelVoiceResume(true);
    this.seekCompletePending = false;
    this.ducking.restore();
    this.playbackRate.restore();
    this.error = uiMessage("m230");
    if (this.sessionActive) {
      void this.sendOffscreen("SESSION_DISABLE", { sessionId: this.sessionId });
      this.sessionActive = false;
    }
    this.enabled = false;
    this.pushState();
  }

  sendTick(pauseReason = "") {
    if (!this.dataConsent || !this.sessionActive || !this.video) return;
    const sessionId = this.sessionId;
    const generation = this.generation;
    const tickId = ++this.tickSequence;
    if (pauseReason === "user") this.pausePreparationTick = tickId;
    void this.sendOffscreen("SESSION_TICK", {
      sessionId,
      generation,
      tickId,
      currentTime: this.video.currentTime,
      baselineVideoRate: this.getBaselineVideoRate(),
      playing: !this.video.paused && !this.video.ended,
      pauseReason
    }).then((result) => {
      if (this.sessionActive && this.sessionId === sessionId && this.generation === generation &&
        pauseReason === "user" && this.userPaused && this.pausePreparationTick === tickId &&
        result?.ok !== false) {
        this.pausePreparationPending = false;
        if (this.settings.prepareWhilePaused) this.queueMore();
      }
      if (
        !this.sessionActive || this.sessionId !== sessionId ||
        this.generation !== generation || tickId < this.latestTickResponse
      ) return;
      this.latestTickResponse = tickId;
      if (result?.ok === false) {
        if (result.code === "NO_SESSION" && this.enabled && this.video && !this.userPaused) {
          this.error = uiMessage("m231");
          this.sessionActive = false;
          this.pushState();
          this.startFreshSession();
          return;
        }
        this.error = result.error || uiMessage("m232");
        this.pushState();
        return;
      }
      const progress = result?.audioProgress;
      if (
        progress?.sessionId === sessionId &&
        progress?.generation === generation &&
        progress?.videoId === this.videoId &&
        progress?.trackKey === this.activeTrackKey &&
        progress?.cueId === this.speakingCueId &&
        Number.isFinite(Number(progress.remainingAudioSeconds))
      ) {
        this.speechTiming = {
          cueId: progress.cueId,
          nextStart: Number(progress.nextStart),
          remainingAudioSeconds: Math.max(0, Number(progress.remainingAudioSeconds))
        };
        this.updateVideoRate();
      }
    }).catch((error) => {
      if (this.sessionId === sessionId && this.generation === generation) {
        this.error = String(error?.message ?? uiMessage("m232"));
        this.pushState();
      }
    });
  }

  updateVideoRate() {
    if (!this.enabled || !this.sessionActive || !this.video) {
      this.lagWarning.update({ thresholdSeconds: this.settings.lagWarningThresholdSeconds, eligible: false });
      return;
    }
    const speechTiming = this.speechTiming?.cueId === this.speakingCueId
      ? this.speechTiming
      : null;
    const userRate = this.playbackRate.baseRate ?? (Number(this.video.playbackRate) || 1);
    const requiredRate = speechTiming && Number.isFinite(speechTiming.nextStart)
      ? calculateRequiredVideoRate({
          currentTime: this.video.currentTime,
          nextStart: speechTiming.nextStart,
          remainingAudioSeconds: speechTiming.remainingAudioSeconds,
          userRate,
          minimumRate: this.settings.minimumVideoRate
        })
      : null;
    const minimumAllowedRate = Math.min(userRate, this.settings.minimumVideoRate);
    const warningEligible = Boolean(speechTiming && this.speaking && !this.userPaused && !this.video.paused);
    this.lagWarning.update({
      lagSeconds: warningEligible
        ? predictLagAtMinimumRate({
            currentTime: this.video.currentTime,
            nextStart: speechTiming.nextStart,
            remainingAudioSeconds: speechTiming.remainingAudioSeconds,
            minimumPlaybackRate: minimumAllowedRate
          })
        : null,
      thresholdSeconds: this.settings.lagWarningThresholdSeconds,
      eligible: warningEligible
    });
    const queueOccupied = this.queueCount > 0 || this.pendingCount > 0 || this.synthesizing;
    const nextPhrase = this.playbackPhrases[indexAtTime(this.playbackPhrases, this.video.currentTime)];
    const nextPhraseDistance = nextPhrase
      ? Math.max(0, nextPhrase.start - this.video.currentTime)
      : Number.POSITIVE_INFINITY;
    const speechQueued = queueOccupied &&
      nextPhraseDistance <= VIDEO_RATE_QUEUED_SPEECH_WINDOW_SECONDS;
    this.playbackRate.update(this.video, {
      speechActive: this.speaking && Boolean(speechTiming) && !this.userPaused && !this.video.paused,
      speechQueued,
      requiredRate
    });
  }

  pauseForBuffer(reason) {
    if (!this.video || this.video.paused || this.userPaused || this.speaking || !this.enabled) return;
    this.pauseOwner = reason === "speech_catchup" ? "catchup" : "buffer";
    this.video.pause();
    this.pushState();
  }

  resumeOwnedPause({ allowDisabled = false } = {}) {
    if (!this.pauseOwner || this.userPaused || !this.video || (!this.enabled && !allowDisabled)) return;
    if (this.pauseOwner === "error") return;
    if (!this.video.paused) {
      this.pauseOwner = "";
      return;
    }
    this.resumeSignal = "extension";
    const promise = this.video.play();
    if (promise?.catch) {
      promise.catch((error) => {
        this.resumeSignal = "";
        this.pauseOwner = "error";
        this.error =
          error?.name === "NotAllowedError"
            ? uiMessage("m234")
            : uiMessage("m235");
        this.pushState();
      });
    }
  }

  clearVoiceWork() {
    this.seekCompletePending = false;
    this.ducking.restore();
    this.playbackRate.restore();
    this.speaking = false;
    this.speakingCueId = "";
    this.speakingCueEnd = NaN;
    this.speechTiming = null;
    this.resetPreparedReadiness();
    this.lagWarning.reset();
    this.queueCount = 0;
    this.pendingCount = 0;
    this.synthesizing = false;
    let disablePromise = Promise.resolve();
    if (this.sessionActive) {
      disablePromise = this.sendOffscreen("SESSION_DISABLE", { sessionId: this.sessionId });
      this.sessionActive = false;
    }
    return disablePromise;
  }

  async sendTickWithResponse(pauseReason) {
    if (!this.sessionActive || !this.video) return;
    return this.sendOffscreen("SESSION_TICK", {
      sessionId: this.sessionId,
      generation: this.generation,
      currentTime: this.video.currentTime,
      baselineVideoRate: this.getBaselineVideoRate(),
      playing: !this.video.paused && !this.video.ended,
      pauseReason
    });
  }

  async dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.clearYouTubeReloadHint();
    this.cancelVoiceResume(false);
    this.lagWarning.dispose();
    if (this.voicePreview) {
      const preview = this.voicePreview;
      preview.allowResume = false;
      preview.userIntentChanged = true;
      preview.cancelResolve?.({ ok: false, cancelled: true, error: uiMessage("m236") });
      await this.sendOffscreen("VOICE_PREVIEW_CANCEL", { token: preview.token });
      await this.finishVoicePreview(preview);
    }
    this.resetPreparedReadiness();
    this.ducking.restore();
    this.playbackRate.restore();
    this.bufferWaitElement?.remove();
    this.bufferWaitElement = null;
    this.captionObserver?.disconnect();
    this.navigationObserver?.disconnect();
    this.unbindVideo();
    if (this.sessionActive) {
      await this.sendOffscreen("SESSION_DISABLE", { sessionId: this.sessionId });
      this.sessionActive = false;
    }
  }
}

function queuedTextChanged(before, after, end) {
  for (let i = 0; i < Math.min(before.length, end); i++) {
    if (before[i].id !== after[i]?.id || before[i].text !== after[i].text ||
        before[i].start !== after[i].start || before[i].end !== after[i].end) return true;
  }
  return false;
}

const controller = new YouTubeController();
