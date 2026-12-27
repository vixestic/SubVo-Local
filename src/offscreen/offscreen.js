/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { message as uiMessage, messageKey } from "../shared/ui-message.js";
import { DEFAULT_VOICE_ID, getVoiceModel, getVoicePreviewText, isBufferSize, LIMITS, MESSAGE, VOICE_MODELS, normalizePlaybackRate, normalizeSettings, normalizePiperLengthScale } from "../shared/protocol.js";
import { PcmQueue, pcmCacheKey } from "../audio/pcm-queue.js";
import { AudioContextGate } from "../audio/audio-context-gate.js";
import { scheduleSpeechEnvelope } from "../audio/speech-envelope.js";
import { scheduleSpeechVolume } from "../audio/speech-volume.js";
import { audioOffsetForCue } from "../audio/seek-offset.js";
import { earliestScheduledCue, shouldPauseForBuffer } from "../sync/timeline.js";
import { hasSubtitleDataConsent, SUBTITLE_DATA_CONSENT_MESSAGE } from "../shared/data-consent.js";
import {
  choosePiperLengthScaleForMeasuredPcm,
  choosePiperLengthScaleForCue,
  updateSpeechDurationCalibration
} from "../sync/speech-speed.js";

const scope = "SubVoLocal";
const VOICE_PREVIEW_TIMEOUT_MS = 30_000;
const MAX_PCM_SPEED_CORRECTIONS = 2;

function emptyModelState(model, status = "checking") {
  return { status, loaded: 0, total: model.sizeBytes, percent: 0 };
}

function sameConsentToken(record, token) {
  return Boolean(record && token && record.version === token.version && record.acceptedAt === token.acceptedAt);
}

function throwIfAborted(signal) {
  if (!signal?.aborted) return;
  const error = new Error(uiMessage("m246"));
  error.name = "AbortError";
  throw error;
}

function consentRevokedError() {
  const error = new Error(SUBTITLE_DATA_CONSENT_MESSAGE);
  error.name = "ConsentRevokedError";
  return error;
}

class OffscreenRuntime {
  constructor() {
    this.audioContext = new AudioContext({ latencyHint: "interactive" });
    this.audioContextGate = new AudioContextGate(this.audioContext);
    this.speechOutput = this.audioContext.createGain();
    this.speechOutput.gain.value = 1;
    this.speechOutput.connect(this.audioContext.destination);
    this.speechVolume = 100;
    this.queue = new PcmQueue({
      limit: LIMITS.defaultBuffer,
      maxBytes: LIMITS.audioBufferBytes
    });
    this.session = null;
    this.selectedVoiceId = DEFAULT_VOICE_ID;
    this.modelStates = new Map(
      Object.values(VOICE_MODELS).map((model) => [model.id, emptyModelState(model)])
    );
    this.modelCheckPromises = new Map();
    this.downloadPromises = new Map();
    this.downloadControllers = new Map();
    this.deletingModels = new Set();
    this.secondsPerSpeechUnit = new Map();
    this.worker = null;
    this.workerVoiceId = "";
    this.workerGeneration = 0;
    this.workerReady = false;
    this.workerReadyPromise = null;
    this.resolveWorkerReady = null;
    this.rejectWorkerReady = null;
    this.synthesizing = false;
    this.synthesizingCue = null;
    this.synthesisBlockedByQueue = false;
    this.activeSource = null;
    this.activeGain = null;
    this.activeBuffer = null;
    this.activeCue = null;
    this.activeAudioStartTime = null;
    this.activeAudioOffsetSeconds = 0;
    this.voicePreview = null;
    this.pendingIds = new Set();
    this.seekReplayTarget = null;
    this.lastWaitReason = "";
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.scope !== scope || message?.target !== "offscreen") return;
      Promise.resolve(this.handle(message))
        .then((result) => sendResponse(result))
        .catch((error) => {
          const text = error?.name === "QuotaExceededError"
            ? uiMessage("m247")
            : String(error?.message ?? error).slice(0, 360);
          const voiceId = getVoiceModel(message?.payload?.voiceId ?? this.session?.voiceId).id;
          if (["MODEL_DOWNLOAD", "GET_MODEL_STATE", "SESSION_START", "SESSION_RESET"].includes(message?.type)) {
            this.setModelState(voiceId, {
              ...emptyModelState(getVoiceModel(voiceId), "error"),
              error: text
            });
          }
          const errorKind = ["MODEL_DOWNLOAD", "GET_MODEL_STATE", "SESSION_START", "SESSION_RESET"].includes(message?.type)
            ? "model"
            : "synthesis";
          this.reportError(text, errorKind);
          sendResponse({ ok: false, error: text });
        });
      return true;
    });

    void this.inspectModel(DEFAULT_VOICE_ID);
  }

  get snapshot() {
    const voiceId = this.session?.voiceId ?? this.selectedVoiceId;
    return {
      tabId: this.session?.tabId ?? null,
      sessionId: this.session?.sessionId ?? "",
      generation: this.session?.generation ?? 0,
      enabled: this.session?.enabled ?? false,
      voiceId,
      videoId: this.session?.videoId ?? "",
      trackKey: this.session?.trackKey ?? "",
      videoFound: Boolean(this.session?.videoId),
      trackFound: Boolean(this.session?.trackKey),
      trackLabel: this.session?.trackLabel ?? "",
      cueCount: this.session?.cueCount ?? 0,
      queueCount: this.queue.readyCount,
      queueLimit: this.queue.limit,
      readyCues: this.queue.items.map(({ id, start, end, timingEstimated }) => ({
        id, start, end, timingEstimated
      })),
      activeCue: this.activeSource && this.audioContextGate.hasStarted(this.activeSource) && this.activeCue
        ? {
            id: this.activeCue.id,
            start: this.activeCue.start,
            end: this.activeCue.end,
            lengthScale: normalizePiperLengthScale(this.activeCue.lengthScale),
            timingEstimated: this.activeCue.timingEstimated === true
          }
        : null,
      pendingCount: this.session?.pending.length ?? 0,
      synthesisError: this.synthesisError ?? null,
      synthesizing: this.synthesizing,
      speaking: Boolean(this.activeSource && this.audioContextGate.hasStarted(this.activeSource)),
      pausedForBuffer: Boolean(this.lastWaitReason),
      scheduleWarning: this.session?.scheduleWarning ?? false,
      modelState: this.getModelStateSync(voiceId)
    };
  }

  publish(type = MESSAGE.STATUS, extra = {}) {
    void chrome.runtime
      .sendMessage({
        scope,
        from: "offscreen",
        type,
        payload: { ...this.snapshot, ...extra }
      })
      .catch(() => {});
  }

  setSpeechVolume(value) {
    this.speechVolume = scheduleSpeechVolume(this.speechOutput, this.audioContext, value);
    return this.speechVolume;
  }

  reportError(message, errorKind = "synthesis") {
    const text =
      typeof message === "string" && message.length <= 360
        ? message
        : uiMessage("m248");
    if (errorKind === "synthesis") this.synthesisError = { text, id: (this.errorSequence = (this.errorSequence ?? 0) + 1) };
    this.publish(MESSAGE.ERROR, { error: text, errorKind, errorId: this.synthesisError?.id });
  }

  getModelStateSync(voiceId = this.session?.voiceId ?? this.selectedVoiceId) {
    const model = getVoiceModel(voiceId);
    return this.modelStates.get(model.id) ?? emptyModelState(model);
  }

  setModelState(voiceId, state) {
    const model = getVoiceModel(voiceId);
    const nextState = { ...state, voiceId: model.id };
    this.modelStates.set(model.id, nextState);
    this.publish(MESSAGE.MODEL_STATUS, { voiceId: model.id, modelState: nextState });
    return nextState;
  }

  async readDataConsent() {
    let response;
    try {
      response = await chrome.runtime.sendMessage({ scope, target: "background", type: "DATA_CONSENT_CHECK" });
    } catch {
      // Offscreen documents only have runtime; storage is read by the service worker.
    }
    if (response?.ok === true) {
      if (response.consentToken === null) return null;
      if (hasSubtitleDataConsent(response.consentToken)) return response.consentToken;
    }
    throw new Error(uiMessage("m249"));
  }

  async assertDownloadAllowed(signal, consentToken) {
    throwIfAborted(signal);
    const record = await this.readDataConsent();
    throwIfAborted(signal);
    if (!hasSubtitleDataConsent(record) || (consentToken && !sameConsentToken(record, consentToken))) {
      throw consentRevokedError();
    }
    return record;
  }

  async cancelModelDownloads(consentToken = null) {
    const pending = [];
    for (const [voiceId, controller] of this.downloadControllers) {
      if (consentToken && controller.consentToken && !sameConsentToken(controller.consentToken, consentToken)) continue;
      controller.abort();
      const promise = this.downloadPromises.get(voiceId);
      if (promise) pending.push(promise);
    }
    await Promise.allSettled(pending);
    return { ok: true, cancelled: pending.length };
  }

  async handle(message) {
    const payload = message.payload ?? {};
    switch (message.type) {
      case "PING":
        return { ok: true, runtimeReady: true };
      case "MODEL_DOWNLOAD":
        return this.downloadModel(payload.voiceId, payload.consentToken);
      case "MODEL_DOWNLOADS_CANCEL":
        return this.cancelModelDownloads(payload.consentToken);
      case "MODEL_DELETE":
        return this.deleteModel(payload.voiceId);
      case "GET_MODEL_STATE":
        return this.getModelState(payload.voiceId);
      case "VOICE_PREVIEW":
        return this.startVoicePreview(payload);
      case "VOICE_PREVIEW_CANCEL":
        return this.cancelVoicePreview(payload.token);
      case "SPEECH_VOLUME":
        this.setSpeechVolume(payload.speechVolume);
        if (this.session) this.session.speechVolume = this.speechVolume;
        this.publish(MESSAGE.STATUS);
        return { ok: true, speechVolume: this.speechVolume };
      case "SESSION_START":
        return this.startSession(payload);
      case "SESSION_CUES":
        return this.addCues(payload);
      case "SESSION_RESET":
        this.resetSession(payload);
        return { ok: true };
      case "SESSION_SETTINGS":
        return this.updateSessionSettings(payload);
      case "SESSION_SEEK":
        return this.seekSession(payload, false);
      case "SESSION_SEEK_COMPLETE":
        return this.seekSession(payload, true);
      case "SESSION_TICK":
        this.tick(payload);
        if (!this.session || payload.sessionId !== this.session.sessionId) {
          return {
            ok: false,
            code: "NO_SESSION",
            error: uiMessage("m250")
          };
        }
        return {
          ok: true,
          tickId: payload.tickId,
          sessionId: this.session.sessionId,
          generation: this.session.generation,
          audioProgress: this.getSpeechProgress()
        };
      case "SESSION_LIMIT":
        this.setLimit(payload.bufferLimit);
        return { ok: true };
      case "SESSION_DISABLE":
        if (this.session?.sessionId === payload.sessionId) this.stopSession();
        return { ok: true };
      case "SESSION_REPLACED":
        if (this.session?.tabId === payload.tabId) this.stopSession();
        return { ok: true };
      default:
        return { ok: false };
    }
  }

  async getModelState(voiceId) {
    const model = getVoiceModel(voiceId);
    const state = this.getModelStateSync(model.id);
    return state.status === "checking" ? this.inspectModel(model.id) : state;
  }

  inspectModel(voiceId) {
    const model = getVoiceModel(voiceId);
    const existing = this.modelCheckPromises.get(model.id);
    if (existing) return existing.then(() => this.getModelStateSync(model.id));
    const promise = this.checkStoredModel(model.id).finally(() => {
      if (this.modelCheckPromises.get(model.id) === promise) {
        this.modelCheckPromises.delete(model.id);
      }
    });
    this.modelCheckPromises.set(model.id, promise);
    return promise.then(() => this.getModelStateSync(model.id));
  }

  async checkStoredModel(voiceId) {
    const model = getVoiceModel(voiceId);
    try {
      const root = await navigator.storage.getDirectory();
      const directory = await root.getDirectoryHandle("piper", { create: true });
      const file = await directory
        .getFileHandle(model.fileName)
        .then((handle) => handle.getFile());
      if (file.size !== model.sizeBytes) {
        return this.setModelState(model.id, emptyModelState(model, "not_loaded"));
      }
      const bytes = await file.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const checksum = [...new Uint8Array(digest)]
        .map((value) => value.toString(16).padStart(2, "0"))
        .join("");
      new Uint8Array(bytes).fill(0);
      return checksum === model.sha256
        ? this.setModelState(model.id, { status: "ready", loaded: file.size, total: model.sizeBytes, percent: 100 })
        : this.setModelState(model.id, {
            ...emptyModelState(model, "error"),
            error: uiMessage("m251")
          });
    } catch {
      return this.setModelState(model.id, emptyModelState(model, "not_loaded"));
    }
  }

  downloadModel(voiceId, expectedConsentToken = null) {
    const model = getVoiceModel(voiceId);
    if (this.deletingModels.has(model.id)) {
      return Promise.reject(new Error(uiMessage("m252")));
    }
    const existing = this.downloadPromises.get(model.id);
    if (existing) {
      const existingController = this.downloadControllers.get(model.id);
      if (existingController?.signal.aborted ||
          (expectedConsentToken && !sameConsentToken(existingController?.consentToken, expectedConsentToken))) {
        existingController?.abort();
        return existing.catch(() => {}).then(() => this.downloadModel(model.id, expectedConsentToken));
      }
      return existing;
    }
    const controller = new AbortController();
    controller.consentToken = expectedConsentToken;
    this.downloadControllers.set(model.id, controller);
    const promise = (async () => {
      const consent = await this.readDataConsent();
      throwIfAborted(controller.signal);
      if (!hasSubtitleDataConsent(consent) ||
          (expectedConsentToken && !sameConsentToken(consent, expectedConsentToken))) {
        return { ok: false, consentRequired: true, error: SUBTITLE_DATA_CONSENT_MESSAGE };
      }
      controller.consentToken = { version: consent.version, acceptedAt: consent.acceptedAt };
      throwIfAborted(controller.signal);
      const localState = await this.checkStoredModel(model.id);
      await this.assertDownloadAllowed(controller.signal, controller.consentToken);
      if (localState.status === "ready") {
        if (this.session?.enabled && this.session.voiceId === model.id && (!this.session.userPaused || this.session.prepareWhilePaused)) {
          await this.assertDownloadAllowed(controller.signal, controller.consentToken);
          await this.ensureWorker(model.id);
          await this.assertDownloadAllowed(controller.signal, controller.consentToken);
          if (this.session?.enabled && this.session.voiceId === model.id) this.pumpSynthesis();
        }
        return localState;
      }
      return this.downloadModelFile(model.id, controller.signal, controller.consentToken);
    })()
      .catch((error) => {
        if (controller.signal.aborted || error?.name === "AbortError" || error?.name === "ConsentRevokedError") {
          const current = this.getModelStateSync(model.id);
          const modelState = current.status === "ready"
            ? current
            : this.setModelState(model.id, emptyModelState(model, "not_loaded"));
          return { ok: false, cancelled: true, modelState };
        }
        const text = error?.name === "QuotaExceededError"
          ? uiMessage("m247")
          : String(error?.message ?? error).slice(0, 360);
        const state = this.setModelState(model.id, {
          ...emptyModelState(model, "error"),
          error: text
        });
        if (this.session?.voiceId === model.id) {
          this.publish(MESSAGE.MODEL_STATUS, { voiceId: model.id, modelState: state });
        }
        throw error;
      })
      .finally(() => {
        if (this.downloadPromises.get(model.id) === promise) this.downloadPromises.delete(model.id);
        if (this.downloadControllers.get(model.id) === controller) this.downloadControllers.delete(model.id);
      });
    this.downloadPromises.set(model.id, promise);
    return promise;
  }

  async deleteModel(voiceId) {
    const model = VOICE_MODELS[String(voiceId)];
    if (!model) return { ok: false, error: uiMessage("m254") };
    if (this.deletingModels.has(model.id)) {
      return { ok: false, error: uiMessage("m255") };
    }
    if (this.downloadPromises.has(model.id)) {
      return { ok: false, error: uiMessage("m256") };
    }
    if (this.voicePreview?.voiceId === model.id ||
      (this.session?.enabled && this.session.voiceId === model.id) ||
      (this.synthesizing && this.workerVoiceId === model.id)) {
      return { ok: false, error: uiMessage("m257") };
    }

    this.deletingModels.add(model.id);
    try {
      if (this.workerVoiceId === model.id) this.terminateWorker();
      const root = await navigator.storage.getDirectory();
      let directory = null;
      try {
        directory = await root.getDirectoryHandle("piper");
      } catch (error) {
        if (error?.name !== "NotFoundError") throw error;
      }
      if (directory) {
        for (const name of [model.fileName, model.fileName + ".part"]) {
          try {
            await directory.removeEntry(name);
          } catch (error) {
            if (error?.name !== "NotFoundError") throw error;
          }
        }
      }
      const state = this.setModelState(model.id, emptyModelState(model, "not_loaded"));
      return { ok: true, ...state };
    } catch {
      const state = this.setModelState(model.id, {
        ...emptyModelState(model, "error"),
        error: uiMessage("m258")
      });
      return { ok: false, error: state.error, modelState: state };
    } finally {
      this.deletingModels.delete(model.id);
    }
  }

  async downloadModelFile(voiceId, signal = null, consentToken = null) {
    const model = getVoiceModel(voiceId);
    await this.assertDownloadAllowed(signal, consentToken);
    this.setModelState(model.id, emptyModelState(model, "downloading"));

    try {
      if (navigator.storage.persist && !(await navigator.storage.persisted?.())) {
        await navigator.storage.persist();
      }
    } catch {
      // OPFS remains the model store even if the browser declines a persistence hint.
    }
    await this.assertDownloadAllowed(signal, consentToken);
    const root = await navigator.storage.getDirectory();
    const directory = await root.getDirectoryHandle("piper", { create: true });
    const temporaryName = model.fileName + ".part";
    await this.assertDownloadAllowed(signal, consentToken);
    await directory.removeEntry(temporaryName).catch(() => {});
    try {
      await this.assertDownloadAllowed(signal, consentToken);
      const response = await fetch(model.modelUrl, { cache: "no-store", redirect: "follow", ...(signal ? { signal } : {}) });
      if (!response.ok || !response.body) {
        throw new Error(uiMessage("m259"));
      }
      const responseSize = Number(response.headers.get("Content-Length"));
      if (responseSize && responseSize !== model.sizeBytes) {
        await response.body.cancel().catch(() => {});
        throw new Error(uiMessage("m260"));
      }

      const temporary = await directory.getFileHandle(temporaryName, { create: true });
      const writable = await temporary.createWritable({ keepExistingData: false });
      const reader = response.body.getReader();
      let loaded = 0;
      let lastPercent = -1;
      try {
        while (true) {
          const part = await reader.read();
          await this.assertDownloadAllowed(signal, consentToken);
          if (part.done) break;
          loaded += part.value.byteLength;
          if (loaded > model.sizeBytes) throw new Error(uiMessage("m261"));
          await writable.write(part.value);
          const percent = Math.floor((loaded / model.sizeBytes) * 100);
          if (percent !== lastPercent) {
            lastPercent = percent;
            this.setModelState(model.id, { status: "downloading", loaded, total: model.sizeBytes, percent });
          }
        }
        await writable.close();
        await this.assertDownloadAllowed(signal, consentToken);
      } catch (error) {
        await reader.cancel().catch(() => {});
        await writable.abort().catch(() => {});
        throw error;
      }

      this.setModelState(model.id, {
        status: "verifying", loaded: model.sizeBytes, total: model.sizeBytes, percent: 100
      });
      const downloaded = await temporary.getFile();
      if (downloaded.size !== model.sizeBytes) {
        throw new Error(uiMessage("m262"));
      }
      await this.assertDownloadAllowed(signal, consentToken);
      const bytes = await downloaded.arrayBuffer();
      let digest;
      try { digest = await crypto.subtle.digest("SHA-256", bytes); }
      finally { new Uint8Array(bytes).fill(0); }
      await this.assertDownloadAllowed(signal, consentToken);
      const checksum = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
      if (checksum !== model.sha256) throw new Error(uiMessage("m263"));

      // OPFS move avoids a second full-size file where the browser supports it.
      await this.assertDownloadAllowed(signal, consentToken);
      let moved = false;
      if (typeof temporary.move === "function") {
        try { await temporary.move(model.fileName); moved = true; }
        catch (error) {
          if (!["NotSupportedError", "InvalidModificationError"].includes(error?.name)) throw error;
        }
      }
      if (!moved) {
        const finalHandle = await directory.getFileHandle(model.fileName, { create: true });
        const finalWriter = await finalHandle.createWritable({ keepExistingData: false });
        try {
          await finalWriter.write(downloaded);
          await this.assertDownloadAllowed(signal, consentToken);
          await finalWriter.close();
        }
        catch (error) { await finalWriter.abort().catch(() => {}); throw error; }
      }
      await this.assertDownloadAllowed(signal, consentToken);
    } finally {
      // Also clean up after quota errors, failed opens, interrupted streams and failed verification.
      await directory.removeEntry(temporaryName).catch(() => {});
    }
    await this.assertDownloadAllowed(signal, consentToken);
    const state = this.setModelState(model.id, {
      status: "ready",
      loaded: model.sizeBytes,
      total: model.sizeBytes,
      percent: 100
    });
    if (this.session?.enabled && this.session.voiceId === model.id && (!this.session.userPaused || this.session.prepareWhilePaused)) {
      await this.assertDownloadAllowed(signal, consentToken);
      await this.ensureWorker(model.id);
      await this.assertDownloadAllowed(signal, consentToken);
      if (this.session?.enabled && this.session.voiceId === model.id) this.pumpSynthesis();
    }
    return state;
  }

  async startSession(payload) {
    const sessionId = String(payload.sessionId ?? "").slice(0, 180);
    const generation = Number(payload.generation) || 1;
    const voiceId = getVoiceModel(payload.voiceId).id;
    if (!sessionId) return { ok: false };
    this.selectedVoiceId = voiceId;
    if (!this.session || this.session.sessionId !== sessionId) {
      if (this.session) this.stopSession();
      this.session = {
        sessionId,
        voiceId,
        tabId: Number(payload.tabId),
        generation,
        videoId: String(payload.videoId ?? "").slice(0, 32),
        trackKey: String(payload.trackKey ?? "").slice(0, 240),
        trackLabel: String(payload.trackLabel ?? "").slice(0, 160),
        cueCount: Number(payload.cueCount) || 0,
        enabled: true,
        userPaused: payload.userPaused === true,
        prepareWhilePaused: payload.prepareWhilePaused === true,
        playing: payload.playing === true,
        seeking: false,
        completedSeekGeneration: -1,
        currentTime: Math.max(0, Number(payload.currentTime) || 0),
        baselineVideoRate: normalizePlaybackRate(payload.baselineVideoRate),
        pending: [],
        bufferLimit: normalizeSettings({ bufferSize: payload.bufferLimit }).bufferSize,
        minimumVideoRate: normalizeSettings({ minimumVideoRate: payload.minimumVideoRate }).minimumVideoRate,
        scheduleWarning: false
      };
      this.queue.begin(sessionId, generation);
      this.queue.setLimit(this.session.bufferLimit);
      this.pendingIds.clear();
    } else if (generation !== this.session.generation || voiceId !== this.session.voiceId) {
      this.clearPlayback();
      this.terminateWorker();
      this.queue.begin(sessionId, generation);
      this.session.generation = generation;
      this.session.voiceId = voiceId;
      this.session.pending = [];
      this.pendingIds.clear();
      this.synthesisBlockedByQueue = false;
    }
    this.session.tabId = Number(payload.tabId);
    this.session.voiceId = voiceId;
    this.session.playing = payload.playing === true;
    this.session.currentTime = Math.max(0, Number(payload.currentTime) || 0);
    this.session.baselineVideoRate = normalizePlaybackRate(payload.baselineVideoRate, this.session.baselineVideoRate);
    this.session.userPaused = payload.userPaused === true;
    this.session.prepareWhilePaused = payload.prepareWhilePaused === true;
    this.session.seeking = false;
    this.session.completedSeekGeneration = -1;
    this.seekReplayTarget = null;
    this.session.trackKey = String(payload.trackKey ?? this.session.trackKey).slice(0, 240);
    this.session.trackLabel = String(payload.trackLabel ?? this.session.trackLabel).slice(0, 160);
    this.session.speechVolume = this.setSpeechVolume(payload.speechVolume);
    this.session.minimumVideoRate = normalizeSettings({ minimumVideoRate: payload.minimumVideoRate }).minimumVideoRate;
    this.session.cueCount = Number(payload.cueCount) || 0;
    this.session.bufferLimit = normalizeSettings({ bufferSize: payload.bufferLimit }).bufferSize;
    this.queue.setLimit(this.session.bufferLimit);

    this.prepareSessionVoice(voiceId);
    this.publish(MESSAGE.STATUS);
    return { ok: true };
  }

  prepareSessionVoice(voiceId) {
    const id = getVoiceModel(voiceId).id;
    const sessionId = this.session?.sessionId;
    const generation = this.session?.generation;
    void this.getModelState(id)
      .then((state) => {
        if (
          !this.session?.enabled || this.session.sessionId !== sessionId ||
          this.session.generation !== generation || this.session.voiceId !== id
        ) return;
        if (state.status === "ready") {
          if (this.session.userPaused && !this.session.prepareWhilePaused) return;
          return this.ensureWorker(id).then(() => {
            if (this.session?.sessionId === sessionId && this.session.generation === generation) {
              this.pumpSynthesis();
            }
          });
        }
        if (!this.session.userPaused || !this.session.prepareWhilePaused) return this.downloadModel(id);
      })
      .catch((error) => {
        if (this.session?.sessionId === sessionId && this.session.generation === generation) {
          this.reportError(String(error?.message ?? uiMessage("m264")).slice(0, 360));
        }
      });
  }

  resetSession(payload) {
    if (!this.session || payload.sessionId !== this.session.sessionId) return;
    const generation = Number(payload.generation) || this.session.generation + 1;
    const voiceId = getVoiceModel(payload.voiceId ?? this.session.voiceId).id;
    this.selectedVoiceId = voiceId;
    this.clearPlayback();
    this.terminateWorker();
    this.queue.begin(this.session.sessionId, generation);
    this.session.generation = generation;
    this.session.voiceId = voiceId;
    this.session.pending = [];
    this.session.scheduleWarning = false;
    this.session.bufferLimit = normalizeSettings({ bufferSize: payload.bufferLimit }).bufferSize;
    this.queue.setLimit(this.session.bufferLimit);
    this.session.currentTime = Math.max(0, Number(payload.currentTime) || 0);
    this.session.baselineVideoRate = normalizePlaybackRate(payload.baselineVideoRate, this.session.baselineVideoRate);
    this.session.trackKey = String(payload.trackKey ?? this.session.trackKey).slice(0, 240);
    this.session.trackLabel = String(payload.trackLabel ?? this.session.trackLabel).slice(0, 160);
    this.session.speechVolume = this.setSpeechVolume(payload.speechVolume);
    this.session.minimumVideoRate = normalizeSettings({ minimumVideoRate: payload.minimumVideoRate }).minimumVideoRate;
    this.session.cueCount = Number(payload.cueCount) || 0;
    this.session.playing = payload.playing === true;
    this.session.userPaused = payload.userPaused === true;
    this.session.prepareWhilePaused = payload.prepareWhilePaused === true;
    this.session.seeking = false;
    this.session.completedSeekGeneration = -1;
    this.pendingIds.clear();
    this.lastWaitReason = "";
    this.synthesisBlockedByQueue = false;
    this.prepareSessionVoice(voiceId);
    this.publish(MESSAGE.STATUS);
  }

  seekSession(payload, complete) {
    if (!this.session || payload.sessionId !== this.session.sessionId) return { ok: false };
    const generation = Number(payload.generation);
    if (!Number.isInteger(generation)) return { ok: false, error: uiMessage("m265") };
    if (generation < this.session.generation) return { ok: true, stale: true };
    if (!complete && this.session.completedSeekGeneration === generation) {
      return { ok: true, stale: true };
    }

    const currentTime = Math.max(0, Number(payload.currentTime) || 0);
    if (generation > this.session.generation) {
      this.stopPlaybackForSeek();
      this.seekReplayTarget = null;
      this.synthesisError = null;
      const wasSynthesizing = this.synthesizing;
      this.session.generation = generation;
      this.session.pending = [];
      this.synthesizing = false;
      this.synthesizingCue = null;
      this.synthesisBlockedByQueue = false;
      this.lastWaitReason = "";
      this.session.scheduleWarning = false;
      this.queue.rebase(this.session.sessionId, generation);
      if (wasSynthesizing) this.terminateWorker();
      else if (this.worker) {
        this.worker.postMessage({ type: "CANCEL", generation });
        this.workerGeneration = generation;
      }
      this.pendingIds = new Set([
        ...this.queue.items.map((item) => item.id),
        ...(this.queue.active ? [this.queue.active.id] : [])
      ]);
      this.session.completedSeekGeneration = -1;
    }

    this.session.currentTime = currentTime;
    this.session.baselineVideoRate = normalizePlaybackRate(payload.baselineVideoRate, this.session.baselineVideoRate);
    this.session.playing = payload.playing === true;
    this.session.userPaused = payload.userPaused === true;
    this.session.seeking = !complete;

    if (complete) {
      const hasPriorityWindow = Array.isArray(payload.priorityCues);
      const priorityCues = hasPriorityWindow
        ? payload.priorityCues.slice(0, this.session.bufferLimit).filter((cue) => this.isStableCue(cue))
        : [];
      const priorityIds = new Set(priorityCues.map((cue) => cue.id));
      const removed = this.queue.rebase(
        this.session.sessionId,
        generation,
        (item) => Number.isFinite(item.end) && item.end > currentTime &&
          (!hasPriorityWindow || priorityIds.has(item.id))
      );
      for (const id of removed) this.pendingIds.delete(id);
      if (!this.queue.active && this.activeCue) {
        this.zeroActiveBuffer();
        this.activeCue = null;
      }
      for (const item of this.queue.items) {
        const duration = item.audioBuffer?.duration ??
          (item.pcm instanceof Float32Array && item.sampleRate > 0
            ? item.pcm.length / item.sampleRate
            : 0);
        item.seekOffsetSeconds = currentTime >= item.start && currentTime < item.end
          ? audioOffsetForCue(item, currentTime, duration, item.audioBuffer?.sampleRate ?? item.sampleRate)
          : 0;
      }

      // Retain only ready PCM that belongs to the next buffer window after the
      // seek. Cues from the old playhead can be far ahead and otherwise occupy
      // every queue slot while the newly selected section is being prepared.
      const priorityCue = priorityCues[0] ??
        (!hasPriorityWindow && this.isStableCue(payload.priorityCue) ? payload.priorityCue : null);
      if (priorityCue) {
        const priorityAlreadyAvailable =
          this.queue.items.some((item) => item.id === priorityCue.id) ||
          this.queue.active?.id === priorityCue.id ||
          this.session.pending.some((item) => item.id === priorityCue.id) ||
          this.synthesizingCue?.id === priorityCue.id;
        if (!priorityAlreadyAvailable) {
          this.seekReplayTarget = {
            generation,
            cueId: priorityCue.id,
            currentTime
          };
        }
        while (
          !priorityAlreadyAvailable &&
          this.queue.count + this.session.pending.length + Number(this.synthesizing) >=
            this.session.bufferLimit
        ) {
          const farthest = [...this.queue.items]
            .reverse()
            .find((item) => item.id !== priorityCue.id);
          if (!farthest) break;
          this.pendingIds.delete(farthest.id);
          if (!this.queue.discardQueued(farthest.id)) break;
        }
      }
      this.session.completedSeekGeneration = generation;
    }

    this.publish(MESSAGE.STATUS);
    if (complete) {
      this.updatePlayback();
      this.pumpSynthesis();
    }
    return {
      ok: true,
      readyCount: this.queue.readyCount,
      pendingCount: this.session.pending.length,
      synthesizing: this.synthesizing,
      speaking: Boolean(this.activeSource),
      activeCueId: this.queue.active?.id ?? this.activeCue?.id ?? ""
    };
  }

  stopPlaybackForSeek() {
    const source = this.activeSource;
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // The source may have ended while the seek event was being handled.
      }
      source.disconnect();
    }
    this.activeGain?.disconnect();
    this.activeGain = null;
    this.activeSource = null;
    this.activeAudioStartTime = null;
    this.activeAudioOffsetSeconds = 0;
    if (this.activeCue && this.activeBuffer) {
      if (this.queue.requeueActiveBuffer(this.activeBuffer)) {
        this.activeBuffer = null;
        this.activeCue = null;
      } else {
        this.zeroActiveBuffer();
        this.activeCue = null;
      }
    }
  }

  addCues(payload) {
    if (
      !this.session ||
      payload.sessionId !== this.session.sessionId ||
      payload.generation !== this.session.generation
    ) {
      return { ok: false, acceptedCount: 0, error: uiMessage("m266") };
    }
    const cues = Array.isArray(payload.cues)
      ? payload.cues.slice(0, this.session.bufferLimit)
      : [];
    let acceptedCount = 0;
    for (const sourceCue of cues) {
      if (!this.isStableCue(sourceCue)) {
        return { ok: false, acceptedCount, error: uiMessage("m267") };
      }
      const secondsPerUnit = this.secondsPerSpeechUnit.get(this.session.voiceId) ?? 0.13;
      const cue = {
        ...sourceCue,
        lengthScale: choosePiperLengthScaleForCue(
          sourceCue,
          this.session.currentTime,
          secondsPerUnit,
          this.session.baselineVideoRate
        )
      };
      if (this.pendingIds.has(cue.id)) {
        acceptedCount += 1;
        continue;
      }
      if (
        this.queue.count + this.session.pending.length + Number(this.synthesizing) >=
        this.session.bufferLimit
      ) {
        break;
      }
      this.pendingIds.add(cue.id);
      const restored = this.queue.reuseCached(cue, {
        voiceId: this.session.voiceId,
        lengthScale: cue.lengthScale
      }, this.session.sessionId, this.session.generation);
      if (restored) {
        const restoredItem = restored.item;
        const seekReplayTarget = this.seekReplayTarget?.generation === this.session.generation &&
          this.seekReplayTarget.cueId === restoredItem.id
          ? this.seekReplayTarget
          : null;
        const restoredDuration = Number(restoredItem.audioBuffer?.duration) ||
          (restoredItem.pcm instanceof Float32Array && restoredItem.sampleRate > 0
            ? restoredItem.pcm.length / restoredItem.sampleRate
            : 0);
        const restoredSampleRate = Number(restoredItem.audioBuffer?.sampleRate) || restoredItem.sampleRate;
        restoredItem.seekOffsetSeconds =
          seekReplayTarget &&
          seekReplayTarget.currentTime >= restoredItem.start &&
          seekReplayTarget.currentTime < restoredItem.end
            ? audioOffsetForCue(
                restoredItem,
                seekReplayTarget.currentTime,
                restoredDuration,
                restoredSampleRate
              )
            : 0;
        if (seekReplayTarget) this.seekReplayTarget = null;
        acceptedCount += 1;
        continue;
      }
      this.session.pending.push(cue);
      acceptedCount += 1;
    }
    this.session.cueCount = Number(payload.cueCount) || this.session.cueCount;
    if (this.session.pending.length && (!this.session.userPaused ||
      (this.session.prepareWhilePaused && this.getModelStateSync(this.session.voiceId).status === "ready"))) {
      const session = this.session;
      const generation = session.generation;
      void this.ensureWorker(this.session.voiceId)
        .then(() => this.pumpSynthesis())
        .catch((error) => {
          if (this.session === session && this.session.generation === generation && this.getModelStateSync(session.voiceId).status === "ready") this.reportError(error.message);
        });
    }
    this.publish(MESSAGE.STATUS);
    this.updatePlayback();
    return {
      ok: true,
      acceptedCount,
      queueCount: this.queue.readyCount,
      pendingCount: this.session.pending.length,
      synthesizing: this.synthesizing,
      speaking: Boolean(this.activeSource)
    };
  }

  isStableCue(cue) {
    return (
      cue &&
      typeof cue.id === "string" &&
      cue.id.length <= 160 &&
      typeof cue.text === "string" &&
      cue.text.trim().length > 0 &&
      cue.text.length <= LIMITS.phraseChars + 80 &&
      Number.isFinite(cue.start) &&
      Number.isFinite(cue.end) &&
      cue.end > cue.start &&
      typeof cue.timingEstimated === "boolean"
    );
  }

  tick(payload) {
    if (!this.session || payload.sessionId !== this.session.sessionId) return;
    const wasPlaying = this.session.playing;
    this.session.currentTime = Math.max(0, Number(payload.currentTime) || 0);
    this.session.baselineVideoRate = normalizePlaybackRate(payload.baselineVideoRate, this.session.baselineVideoRate);
    this.session.playing = payload.playing === true;
    if (this.voicePreview && this.voicePreview.sessionId === this.session.sessionId) {
      this.session.userPaused = true;
      this.session.playing = false;
      this.publish(MESSAGE.STATUS);
      return;
    }
    if (this.session.playing && !wasPlaying) {
      this.lastWaitReason = "";
    }
    if (Number.isInteger(payload.generation) && payload.generation !== this.session.generation) {
      this.resetSession({
        ...payload,
        sessionId: this.session.sessionId,
        generation: payload.generation
      });
    }
    if (payload.pauseReason === "user") {
      this.session.userPaused = true;
      void this.audioContextGate.setPaused(true).catch((error) => {
        this.reportError(error?.message ?? uiMessage("m268"), "audio");
      });
      this.publish(MESSAGE.STATUS);
      return;
    }
    if (payload.playing === true && this.session.userPaused) {
      this.session.userPaused = false;
      if (!this.workerReady) this.prepareSessionVoice(this.session.voiceId);
      this.lastWaitReason = "";
      const sessionId = this.session.sessionId;
      const generation = this.session.generation;
      void this.audioContextGate.setPaused(false)
        .then(() => {
          if (
            !this.session ||
            this.session.sessionId !== sessionId ||
            this.session.generation !== generation ||
            this.session.userPaused
          ) return;
          if (this.activeSource && !this.audioContextGate.hasStarted(this.activeSource)) {
            this.startActiveSource(this.activeSource, this.activeCue);
          }
          this.updatePlayback();
          this.pumpSynthesis();
          this.publish(MESSAGE.STATUS);
        })
        .catch((error) => this.reportError(error?.message ?? uiMessage("m269"), "audio"));
      this.publish(MESSAGE.STATUS);
      return;
    } else if (payload.pauseReason !== "extension") {
      this.lastWaitReason = "";
    }
    this.updatePlayback();
  }

  setLimit(value) {
    if (!this.session) return;
    const limit = Number(value);
    if (!isBufferSize(limit)) return;
    this.session.bufferLimit = limit;
    this.queue.setLimit(limit);
    this.synthesisBlockedByQueue = false;
    while (
      this.queue.count + this.session.pending.length + Number(this.synthesizing) >
      limit
    ) {
      const removed = this.session.pending.pop();
      if (!removed) break;
      this.pendingIds.delete(removed.id);
    }
    this.publish(MESSAGE.STATUS);
    this.pumpSynthesis();
  }

  updateSessionSettings(payload) {
    if (!this.session || payload.sessionId !== this.session.sessionId) return { ok: false };
    if (Number(payload.generation) !== this.session.generation) return { ok: true, stale: true };

    const oldVoiceId = this.session.voiceId;
    const oldSpeechVolume = this.session.speechVolume ?? 100;
    const oldPrepareWhilePaused = this.session.prepareWhilePaused;
    const voiceId = getVoiceModel(payload.voiceId ?? oldVoiceId).id;
    this.session.voiceId = voiceId;
    this.selectedVoiceId = voiceId;
    this.session.playing = payload.playing === true;
    this.session.currentTime = Math.max(0, Number(payload.currentTime) || 0);
    this.session.baselineVideoRate = normalizePlaybackRate(payload.baselineVideoRate, this.session.baselineVideoRate);
    this.session.userPaused = payload.userPaused === true;
    this.session.prepareWhilePaused = payload.prepareWhilePaused === true;
    this.session.speechVolume = this.setSpeechVolume(payload.speechVolume ?? oldSpeechVolume);
    this.session.minimumVideoRate = normalizeSettings({ minimumVideoRate: payload.minimumVideoRate }).minimumVideoRate;
    const bufferLimit = Number(payload.bufferLimit);
    if (isBufferSize(bufferLimit)) {
      this.session.bufferLimit = bufferLimit;
      this.queue.setLimit(bufferLimit);
    }

    if (voiceId !== oldVoiceId) {
      this.clearPlayback();
      this.terminateWorker();
      this.queue.begin(this.session.sessionId, this.session.generation);
      this.session.pending = [];
      this.pendingIds.clear();
      this.synthesisBlockedByQueue = false;
      this.prepareSessionVoice(voiceId);
    }

    if (voiceId === oldVoiceId && !oldPrepareWhilePaused && this.session.prepareWhilePaused && this.session.userPaused) {
      this.prepareSessionVoice(voiceId);
    }

    this.pumpSynthesis();
    this.updatePlayback();
    this.publish(MESSAGE.STATUS);
    return { ok: true };
  }

  async ensureWorker(voiceId = this.session?.voiceId ?? this.selectedVoiceId, {
    allowWithoutSession = false,
    generation
  } = {}) {
    const session = this.session;
    const model = getVoiceModel(voiceId);
    if (this.deletingModels.has(model.id)) throw new Error(uiMessage("m270"));
    const workerGeneration = Number.isInteger(generation)
      ? generation
      : this.session?.generation ?? this.workerGeneration ?? 1;
    if (!allowWithoutSession && (
      !this.session?.enabled ||
      (this.session.userPaused && !this.session.prepareWhilePaused) ||
      this.session.voiceId !== model.id
    )) return false;
    if (allowWithoutSession && this.session?.enabled && this.session.voiceId !== model.id) {
      throw new Error(uiMessage("m271"));
    }
    if (this.getModelStateSync(model.id).status !== "ready") {
      throw new Error(uiMessage("m182"));
    }
    if (this.worker && this.workerVoiceId !== model.id) {
      if (this.synthesizing) throw new Error(uiMessage("m273"));
      this.terminateWorker();
    }
    if (this.workerReady && this.workerVoiceId === model.id) {
      if (this.workerGeneration !== workerGeneration) {
        if (this.synthesizing) return false;
        this.worker.postMessage({ type: "CANCEL", generation: workerGeneration });
        this.workerGeneration = workerGeneration;
      }
      return true;
    }
    if (this.workerReadyPromise && this.workerVoiceId === model.id) {
      const instance = this.worker;
      await this.workerReadyPromise;
      // A seek/replacement may finish while INIT is in flight. Never apply its old generation.
      if (this.worker !== instance || (!allowWithoutSession &&
        (this.session !== session || this.session?.generation !== workerGeneration || !this.session?.enabled))) return false;
      if (this.worker !== null && this.workerVoiceId === model.id && this.workerGeneration !== workerGeneration) {
        if (this.synthesizing) return false;
        this.worker.postMessage({ type: "CANCEL", generation: workerGeneration });
        this.workerGeneration = workerGeneration;
      }
      return this.workerReady;
    }
    this.worker = new Worker(chrome.runtime.getURL("workers/piper-worker.js"), {
      name: "SubVo Piper"
    });
    const instance = this.worker;
    this.workerVoiceId = model.id;
    this.workerGeneration = workerGeneration;
    this.workerReady = false;
    this.workerReadyPromise = new Promise((resolve, reject) => {
      this.resolveWorkerReady = resolve;
      this.rejectWorkerReady = reject;
    });
    instance.onmessage = (event) => this.onWorkerMessage(instance, event.data);
    instance.onerror = (event) => {
      this.failWorker(instance, new Error(event.message || uiMessage("m274")));
    };
    instance.postMessage({
      type: "INIT",
      generation: workerGeneration,
      model: {
        id: model.id,
        fileName: model.fileName,
        configFile: model.configFile,
        sizeBytes: model.sizeBytes,
        sha256: model.sha256
      }
    });
    return this.workerReadyPromise;
  }

  isCurrentVoicePreview(preview) {
    return this.voicePreview === preview && !preview.cancelled;
  }

  async startVoicePreview(payload = {}) {
    const token = String(payload.token ?? "").slice(0, 120);
    if (!token) return { ok: false, error: uiMessage("m166") };
    if (this.voicePreview) return { ok: false, error: uiMessage("m178") };
    const voiceId = getVoiceModel(payload.voiceId ?? this.selectedVoiceId).id;
    if (this.deletingModels.has(voiceId)) return { ok: false, error: uiMessage("m277") };
    if (this.session && this.session.voiceId !== voiceId) {
      return { ok: false, error: uiMessage("m271") };
    }
    const preview = {
      token,
      cueId: "voice-preview:" + token,
      voiceId,
      sessionId: this.session?.sessionId ?? "voice-preview:" + token,
      generation: this.session?.generation ?? (this.worker ? this.workerGeneration : 1),
      previousContextState: this.audioContext.state,
      source: null,
      gain: null,
      buffer: null,
      cancelled: false,
      cancelTimer: null,
      resolveResult: null,
      resolveCancel: null,
      resultPromise: null,
      cancelPromise: null
    };
    preview.resultPromise = new Promise((resolve) => { preview.resolveResult = resolve; });
    preview.cancelPromise = new Promise((resolve) => { preview.resolveCancel = resolve; });
    this.voicePreview = preview;
    preview.cancelTimer = setTimeout(() => this.cancelVoicePreview(token, uiMessage("m184")), VOICE_PREVIEW_TIMEOUT_MS);

    try {
      return await Promise.race([
        this.runVoicePreview(preview, payload),
        preview.cancelPromise
      ]);
    } catch (error) {
      return { ok: false, error: String(error?.message ?? uiMessage("m082")).slice(0, 180) };
    } finally {
      if (preview.cancelTimer !== null) clearTimeout(preview.cancelTimer);
      this.stopPreviewOutput(preview);
      if (this.voicePreview === preview) this.voicePreview = null;
      try {
        if (this.session) await this.audioContextGate.setPaused(this.session.userPaused);
        else await this.audioContextGate.setPaused(preview.previousContextState === "suspended");
      } catch {
        // A closed or interrupted AudioContext must not keep the video paused.
      }
      this.publish(MESSAGE.STATUS);
    }
  }

  async runVoicePreview(preview, payload) {
    const modelState = await this.getModelState(preview.voiceId);
    if (!this.isCurrentVoicePreview(preview)) return { ok: false, cancelled: true, error: uiMessage("m177") };
    if (modelState?.status !== "ready") {
      throw new Error(uiMessage("m182"));
    }

    if (this.session) {
      this.session.userPaused = true;
      this.session.playing = false;
      await this.audioContextGate.setPaused(true);
      this.stopPlaybackForPreview();
      this.publish(MESSAGE.STATUS);
      const deadline = Date.now() + VOICE_PREVIEW_TIMEOUT_MS;
      while (this.synthesizing && this.isCurrentVoicePreview(preview) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      if (!this.isCurrentVoicePreview(preview)) return { ok: false, cancelled: true, error: uiMessage("m177") };
      if (this.synthesizing) throw new Error(uiMessage("m284"));
    }

    await this.ensureWorker(preview.voiceId, {
      allowWithoutSession: true,
      generation: preview.generation
    });
    if (!this.isCurrentVoicePreview(preview)) return { ok: false, cancelled: true, error: uiMessage("m177") };
    this.setSpeechVolume(payload.speechVolume ?? this.speechVolume);
    await this.audioContextGate.setPaused(false);
    if (!this.isCurrentVoicePreview(preview)) return { ok: false, cancelled: true, error: uiMessage("m177") };
    this.worker.postMessage({
      type: "SYNTHESIZE",
      sessionId: preview.sessionId,
      generation: preview.generation,
      cue: {
        id: preview.cueId,
        start: 0,
        end: 2,
        lengthScale: 1,
        text: getVoicePreviewText(preview.voiceId),
        speaker: "",
        timingEstimated: true
      }
    });
    return preview.resultPromise;
  }

  stopPlaybackForPreview() {
    const source = this.activeSource;
    if (source) {
      const duration = this.activeBuffer?.duration ?? 0;
      const elapsed = this.audioContextGate.hasStarted(source) && Number.isFinite(this.activeAudioStartTime)
        ? Math.max(0, this.audioContext.currentTime - this.activeAudioStartTime)
        : 0;
      const offset = Math.min(duration, Math.max(0, this.activeAudioOffsetSeconds + elapsed));
      source.onended = null;
      try { source.stop(); } catch { /* The source may have ended while the test started. */ }
      source.disconnect();
      this.activeGain?.disconnect();
      this.activeGain = null;
      this.activeSource = null;
      this.activeAudioStartTime = null;
      this.activeAudioOffsetSeconds = 0;

      const cueId = this.activeCue?.id;
      if (this.activeCue && this.activeBuffer && duration - offset > 0.025) {
        const queued = this.queue.requeueActiveBuffer(this.activeBuffer);
        if (queued) {
          queued.seekOffsetSeconds = offset;
          this.activeBuffer = null;
          this.activeCue = null;
        } else {
          this.zeroActiveBuffer();
          this.activeCue = null;
        }
      } else {
        if (cueId) {
          this.queue.finish(cueId);
          this.pendingIds.delete(cueId);
        }
        this.zeroActiveBuffer();
        this.activeCue = null;
      }
      this.publish(MESSAGE.SPEECH_END, { cueId: cueId ?? "", natural: false, resumeVideo: false });
    }
  }

  receiveVoicePreviewPcm(preview, message) {
    const samples = message.pcm instanceof ArrayBuffer ? new Float32Array(message.pcm) : null;
    const sampleRate = Number(message.sampleRate);
    if (!samples?.length || samples.byteLength > LIMITS.phraseAudioBytes || !Number.isFinite(sampleRate) || sampleRate <= 0) {
      samples?.fill(0);
      preview.resolveResult?.({ ok: false, error: uiMessage("m287") });
      return;
    }
    try {
      const buffer = this.audioContext.createBuffer(1, samples.length, sampleRate);
      buffer.copyToChannel(samples, 0);
      samples.fill(0);
      const source = this.audioContext.createBufferSource();
      const gain = this.audioContext.createGain();
      source.buffer = buffer;
      source.connect(gain);
      gain.connect(this.speechOutput);
      scheduleSpeechEnvelope(this.audioContext, gain, buffer.duration);
      preview.source = source;
      preview.gain = gain;
      preview.buffer = buffer;
      source.onended = () => {
        if (this.voicePreview !== preview || preview.cancelled) return;
        this.stopPreviewOutput(preview);
        preview.resolveResult?.({ ok: true });
      };
      void this.audioContextGate.setPaused(false).then(() => {
        if (!this.isCurrentVoicePreview(preview) || preview.source !== source) return;
        source.start();
      }).catch((error) => {
        if (this.voicePreview !== preview) return;
        this.stopPreviewOutput(preview);
        preview.resolveResult?.({ ok: false, error: String(error?.message ?? uiMessage("m288")) });
      });
    } catch (error) {
      samples.fill(0);
      preview.resolveResult?.({ ok: false, error: String(error?.message ?? uiMessage("m082")) });
    }
  }

  stopPreviewOutput(preview) {
    if (preview.source) {
      preview.source.onended = null;
      try { preview.source.stop(); } catch { /* The sample may already have finished. */ }
      preview.source.disconnect();
      preview.source = null;
    }
    preview.gain?.disconnect();
    preview.gain = null;
    if (preview.buffer) {
      try { preview.buffer.getChannelData(0).fill(0); } catch { /* The browser may have released the sample. */ }
      preview.buffer = null;
    }
  }

  cancelVoicePreview(token, message = uiMessage("m177")) {
    const preview = this.voicePreview;
    if (!preview || preview.token !== String(token ?? "")) return { ok: true, cancelled: true };
    preview.cancelled = true;
    this.stopPreviewOutput(preview);
    preview.resolveCancel?.({ ok: false, cancelled: true, error: message });
    preview.resolveResult?.({ ok: false, cancelled: true, error: message });
    return { ok: true, cancelled: true };
  }

  onWorkerMessage(instance, message) {
    if (instance !== this.worker || !message || typeof message !== "object") return;
    if (message.type === "READY") {
      this.workerReady = true;
      const resolve = this.resolveWorkerReady;
      this.resolveWorkerReady = null;
      this.rejectWorkerReady = null;
      this.workerReadyPromise = null;
      resolve?.();
      if (this.session?.enabled && this.session.voiceId === this.workerVoiceId) this.pumpSynthesis();
      this.publish(MESSAGE.MODEL_STATUS);
      return;
    }
    if (message.type === "PCM") {
      this.receivePcm(message);
      return;
    }
    if (message.type === "ERROR") {
      const text = String(message.message ?? uiMessage("m291")).slice(0, 360);
      const preview = this.voicePreview;
      if (
        preview && message.cueId === preview.cueId &&
        message.sessionId === preview.sessionId &&
        message.generation === preview.generation
      ) {
        preview.resolveResult?.({ ok: false, error: text });
        return;
      }
      if (this.workerReady && (!this.session || message.sessionId !== this.session.sessionId || message.generation !== this.session.generation)) return;
      this.synthesizing = false;
      this.synthesizingCue = null;
      if (!this.workerReady) {
        const voiceId = this.workerVoiceId;
        this.setModelState(voiceId, { ...this.getModelStateSync(voiceId), status: "error", error: text });
        this.failWorker(instance, new Error(text));
      } else if (
        this.session &&
        message.sessionId === this.session.sessionId &&
        message.generation === this.session.generation
      ) {
        this.synthesisBlockedByQueue = false;
        if (message.cueId) {
          this.session.pending = this.session.pending.filter((cue) => cue.id !== message.cueId);
          this.pendingIds.delete(message.cueId);
        }
        this.reportError(text, "synthesis");
        this.updatePlayback();
        this.pumpSynthesis();
      }
    }
  }

  failWorker(instance, error) {
    if (instance !== this.worker) return;
    instance.onmessage = null;
    instance.onerror = null;
    instance.terminate();
    this.worker = null;
    this.workerVoiceId = "";
    this.workerGeneration = 0;
    this.workerReady = false;
    this.synthesizing = false;
    this.synthesizingCue = null;
    const reject = this.rejectWorkerReady;
    this.rejectWorkerReady = null;
    this.resolveWorkerReady = null;
    this.workerReadyPromise = null;
    reject?.(error);
    this.reportError(error.message, "synthesis");
    this.publish(MESSAGE.MODEL_STATUS);
  }

  terminateWorker() {
    this.synthesisError = null;
    const instance = this.worker;
    this.worker = null;
    this.workerVoiceId = "";
    this.workerGeneration = 0;
    this.workerReady = false;
    this.synthesizing = false;
    this.synthesizingCue = null;
    this.workerReadyPromise = null;
    instance?.terminate();
    const resolve = this.resolveWorkerReady;
    this.resolveWorkerReady = null;
    this.rejectWorkerReady = null;
    resolve?.();
  }

  receivePcm(message) {
    const preview = this.voicePreview;
    if (preview && message.cue?.id === preview.cueId) {
      if (
        message.sessionId === preview.sessionId &&
        message.generation === preview.generation &&
        getVoiceModel(message.voiceId).id === preview.voiceId
      ) this.receiveVoicePreviewPcm(preview, message);
      else new Float32Array(message.pcm).fill(0);
      return;
    }
    if (
      !this.session ||
      message.sessionId !== this.session.sessionId ||
      message.generation !== this.session.generation
    ) {
      new Float32Array(message.pcm).fill(0);
      return;
    }
    const sourceCue = this.synthesizingCue?.id === message.cue?.id
      ? this.synthesizingCue
      : null;
    this.synthesizing = false;
    this.synthesizingCue = null;
    this.synthesisError = null;
    const pcm = new Float32Array(message.pcm);
    const basePcm = pcm;
    const source = {
      id: message.cue.id,
      start: message.cue.start,
      end: message.cue.end,
      sampleRate: Number(message.sampleRate) || 22050,
      lengthScale: normalizePiperLengthScale(
        sourceCue?.lengthScale ?? message.cue.lengthScale
      ),
      nextStart: Number.isFinite(Number(sourceCue?.nextStart))
        ? Number(sourceCue.nextStart)
        : Number(message.cue.nextStart)
    };
    const byteLength = pcm.byteLength;
    const voiceId = getVoiceModel(message.voiceId ?? this.session.voiceId).id;
    const text = sourceCue?.text ?? "";
    const actualDuration = basePcm.length / source.sampleRate;
    if (sourceCue && Number(sourceCue.speedAdjustmentAttempts || 0) < MAX_PCM_SPEED_CORRECTIONS) {
      const nextStart = Number.isFinite(Number(sourceCue.nextStart))
        ? Number(sourceCue.nextStart)
        : Number(sourceCue.end);
      const deadlineBase = Math.max(Number(sourceCue.start) || 0, this.session.currentTime);
      const availableSeconds = (nextStart - deadlineBase) / normalizePlaybackRate(this.session.baselineVideoRate);
      const correctedScale = choosePiperLengthScaleForMeasuredPcm(
        source.lengthScale,
        actualDuration,
        availableSeconds
      );
      if (correctedScale !== null) {
        pcm.fill(0);
        sourceCue.lengthScale = correctedScale;
        sourceCue.speedAdjustmentAttempts = Number(sourceCue.speedAdjustmentAttempts || 0) + 1;
        this.synthesizing = true;
        this.synthesizingCue = sourceCue;
        this.worker.postMessage({
          type: "SYNTHESIZE",
          sessionId: this.session.sessionId,
          generation: this.session.generation,
          cue: sourceCue
        });
        this.publish(MESSAGE.STATUS, { pendingCount: this.session.pending.length });
        return;
      }
    }
    const accepted = this.queue.enqueue(
      {
        ...source,
        text,
        cacheText: text,
        speaker: message.cue.speaker,
        timingEstimated: message.cue.timingEstimated,
        sampleRate: source.sampleRate,
        voiceId,
        cacheKey: text
          ? pcmCacheKey(text, voiceId, source.lengthScale)
          : "",
        basePcm,
        pcm
      },
      message.sessionId,
      message.generation
    );
    if (!accepted) {
      const waitingForSlot = this.queue.count >= this.session.bufferLimit;
      const waitingForMemory = byteLength <= this.queue.maxBytes &&
        byteLength > this.queue.maxBytes - this.queue.bytes;
      if (waitingForSlot || waitingForMemory) {
        if (sourceCue) this.session.pending.unshift(sourceCue);
        else this.pendingIds.delete(message.cue.id);
        this.synthesisBlockedByQueue = true;
        this.publish(MESSAGE.STATUS);
        this.updatePlayback();
        return;
      }
      this.pendingIds.delete(message.cue.id);
      this.reportError(uiMessage("m292"));
      return;
    }
    const currentCalibration = this.secondsPerSpeechUnit.get(voiceId) ?? 0.13;
    this.secondsPerSpeechUnit.set(voiceId, updateSpeechDurationCalibration(
      currentCalibration,
      text,
      actualDuration,
      source.lengthScale
    ));
    const queuedItem = this.queue.items.find((item) => item.id === message.cue.id);
    const seekReplayTarget = this.seekReplayTarget?.generation === this.session.generation &&
      this.seekReplayTarget.cueId === message.cue.id
      ? this.seekReplayTarget
      : null;
    if (queuedItem && seekReplayTarget) {
      const duration = queuedItem.pcm.length / queuedItem.sampleRate;
      queuedItem.seekOffsetSeconds = seekReplayTarget.currentTime >= queuedItem.start &&
        seekReplayTarget.currentTime < queuedItem.end
        ? audioOffsetForCue(
            queuedItem,
            seekReplayTarget.currentTime,
            duration,
            queuedItem.sampleRate
          )
        : 0;
      this.seekReplayTarget = null;
    }
    this.publish(MESSAGE.STATUS);
    this.updatePlayback();
    this.pumpSynthesis();
  }

  pumpSynthesis() {
    if (
      !this.session ||
      this.voicePreview ||
      !this.session.enabled ||
      this.session.seeking ||
      (this.session.userPaused && !this.session.prepareWhilePaused) ||
      this.synthesizing ||
      !this.workerReady ||
      this.workerGeneration !== this.session.generation ||
      !this.session.pending.length ||
      this.synthesisBlockedByQueue ||
      this.queue.count >= this.session.bufferLimit
    ) {
      return;
    }
    const cue = this.session.pending.shift();
    // A cue may have waited while the video advanced and earlier PCM taught
    // us this voice's real duration. Refresh its scale at dispatch time.
    const secondsPerUnit = this.secondsPerSpeechUnit.get(this.session.voiceId) ?? 0.13;
    cue.lengthScale = choosePiperLengthScaleForCue(
      cue,
      this.session.currentTime,
      secondsPerUnit,
      this.session.baselineVideoRate
    );
    this.synthesizing = true;
    this.synthesizingCue = cue;
    this.worker.postMessage({
      type: "SYNTHESIZE",
      sessionId: this.session.sessionId,
      generation: this.session.generation,
      cue
    });
    this.publish(MESSAGE.STATUS, { pendingCount: this.session.pending.length });
  }

  requestVideoWait(reason) {
    if (!this.session || this.lastWaitReason === reason) return;
    this.lastWaitReason = reason;
    this.publish(MESSAGE.BUFFER_WAIT, { reason });
  }

  updatePlayback() {
    if (!this.session || !this.session.enabled || this.session.seeking || this.voicePreview) return;
    const time = this.session.currentTime;
    const next = earliestScheduledCue(
      this.queue.items,
      this.session.pending,
      this.synthesizingCue
    );
    if (shouldPauseForBuffer({
      playing: this.session.playing,
      userPaused: this.session.userPaused,
      speechActive: Boolean(this.activeSource),
      nextCue: next,
      currentTime: time,
      readyDue: this.queue.hasDue(time)
    })) {
      this.requestVideoWait("phrase_not_ready");
    }
    if (!this.session.playing && !this.session.userPaused && !this.activeSource && this.lastWaitReason) {
      const readyAhead = this.queue.items.some((item) => item.end > time);
      if (readyAhead) {
        const reason = this.lastWaitReason;
        this.lastWaitReason = "";
        this.publish(MESSAGE.BUFFER_RESUME, { reason });
      }
    }
    this.playDueCue();
    this.pumpSynthesis();
  }

  playDueCue() {
    if (
      !this.session ||
      this.voicePreview ||
      this.session.seeking ||
      this.session.userPaused ||
      this.activeSource ||
      !this.queue.hasDue(this.session.currentTime)
    ) {
      return;
    }
    const item = this.queue.takeDue(this.session.currentTime);
    if (!item) return;
    this.activeCue = item;
    let buffer = item.audioBuffer ?? null;
    if (!buffer) {
      if (!(item.pcm instanceof Float32Array)) {
        this.activeCue = null;
        this.queue.finish(item.id);
        this.reportError(uiMessage("m293"));
        return;
      }
      buffer = this.audioContext.createBuffer(1, item.pcm.length, item.sampleRate);
      buffer.copyToChannel(item.pcm, 0);
      if (!this.queue.attachActiveAudioBuffer(buffer)) {
        for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
          buffer.getChannelData(channel).fill(0);
        }
        this.activeCue = null;
        this.queue.finish(item.id);
        this.reportError(uiMessage("m294"));
        return;
      }
    }
    this.activeBuffer = buffer;
    const source = this.audioContext.createBufferSource();
    source.buffer = buffer;
    const gain = this.audioContext.createGain();
    source.connect(gain);
    gain.connect(this.speechOutput);
    const offset = Math.max(0, Number(item.seekOffsetSeconds) || 0);
    scheduleSpeechEnvelope(this.audioContext, gain, Math.max(0, buffer.duration - offset));
    this.activeSource = source;
    this.activeGain = gain;
    source.onended = () => {
      if (this.activeSource !== source) return;
      const completedCue = this.activeCue;
      source.disconnect();
      gain.disconnect();
      if (this.activeGain === gain) this.activeGain = null;
      this.activeSource = null;
      this.activeAudioStartTime = null;
      this.activeAudioOffsetSeconds = 0;
      const id = this.activeCue?.id;
      const cached = id ? this.queue.cacheActive(id, this.activeBuffer) : false;
      if (cached) this.activeBuffer = null;
      else {
        this.zeroActiveBuffer();
        if (id) this.queue.finish(id);
      }
      this.activeCue = null;
      this.pendingIds.delete(id);
      this.synthesisBlockedByQueue = false;
      this.lastWaitReason = "";
      this.publish(MESSAGE.SPEECH_END, {
        cueId: id ?? "",
        natural: true,
        start: completedCue?.start,
        end: completedCue?.end,
        timingEstimated: completedCue?.timingEstimated === true,
        resumeVideo: false
      });
      this.publish(MESSAGE.STATUS);
      this.updatePlayback();
    };
    this.startActiveSource(source, item, Number(item.seekOffsetSeconds) || 0);
  }

  startActiveSource(source, item, offsetSeconds = 0) {
    if (!source || !item) return;
    void this.audioContextGate.startSource(
      source,
      () => this.activeSource === source && Boolean(this.session) && !this.session.userPaused,
      offsetSeconds
    ).then((started) => {
      if (!started || this.activeSource !== source) return;
      this.activeAudioStartTime = this.audioContext.currentTime;
      this.activeAudioOffsetSeconds = Math.max(0, Number(offsetSeconds) || 0);
      this.lastWaitReason = "";
      this.publish(MESSAGE.SPEECH_START, {
        cueId: item.id,
        start: item.start,
        end: item.end,
        nextStart: Number.isFinite(Number(item.nextStart)) ? Number(item.nextStart) : item.end,
        timingEstimated: item.timingEstimated,
        lengthScale: normalizePiperLengthScale(item.lengthScale),
        audioDurationSeconds: this.activeBuffer?.duration ?? 0,
        audioOffsetSeconds: this.activeAudioOffsetSeconds,
        audioRemainingSeconds: Math.max(0, (this.activeBuffer?.duration ?? 0) - this.activeAudioOffsetSeconds)
      });
    }).catch((error) => {
      if (this.activeSource !== source) return;
      this.clearPlayback();
      this.reportError(error?.message ?? uiMessage("m295"), "audio");
    });
  }

  zeroActiveBuffer() {
    if (this.activeBuffer) {
      try {
        this.activeBuffer.getChannelData(0).fill(0);
      } catch {
        // The audio buffer may already be detached by the browser.
      }
    }
    this.activeBuffer = null;
  }

  getSpeechProgress() {
    if (
      !this.session || !this.activeSource || !this.activeCue || !this.activeBuffer ||
      !this.audioContextGate.hasStarted(this.activeSource) ||
      !Number.isFinite(this.activeAudioStartTime)
    ) return null;
    const elapsed = Math.max(0, this.audioContext.currentTime - this.activeAudioStartTime);
    const played = Math.min(this.activeBuffer.duration, this.activeAudioOffsetSeconds + elapsed);
    return {
      sessionId: this.session.sessionId,
      generation: this.session.generation,
      videoId: this.session.videoId,
      trackKey: this.session.trackKey,
      cueId: this.activeCue.id,
      nextStart: Number.isFinite(Number(this.activeCue.nextStart))
        ? Number(this.activeCue.nextStart)
        : this.activeCue.end,
      remainingAudioSeconds: Math.max(0, this.activeBuffer.duration - played)
    };
  }

  clearPlayback() {
    if (this.activeSource) {
      this.activeSource.onended = null;
      try {
        this.activeSource.stop();
      } catch {
        // A source may have ended before the stop request.
      }
      this.activeSource.disconnect();
    }
    this.activeGain?.disconnect();
    this.activeGain = null;
    this.zeroActiveBuffer();
    const cueId = this.activeCue?.id;
    if (cueId) {
      this.queue.finish(cueId);
      this.pendingIds.delete(cueId);
    }
    this.activeSource = null;
    this.activeCue = null;
    this.activeAudioStartTime = null;
    this.activeAudioOffsetSeconds = 0;
    this.publish(MESSAGE.SPEECH_END, { cueId: cueId ?? "", natural: false });
  }

  stopSession() {
    if (!this.session) return;
    if (this.voicePreview?.sessionId === this.session.sessionId) {
      this.cancelVoicePreview(this.voicePreview.token, uiMessage("m296"));
    }
    this.seekReplayTarget = null;
    const tabId = this.session.tabId;
    this.session.enabled = false;
    this.clearPlayback();
    this.queue.clear();
    this.terminateWorker();
    this.session.pending = [];
    this.pendingIds.clear();
    this.session = null;
    this.synthesisBlockedByQueue = false;
    this.lastWaitReason = "";
    this.publish(MESSAGE.STATUS, { tabId, enabled: false });
  }
}

new OffscreenRuntime();
