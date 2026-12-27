/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { t, message, displayMessage, formatNumber, countLabel, getLocale, messageKey, voiceDisplayName } from "../shared/i18n.js";
function result(id, kind, text, details = "") {
  const fullText = String(text ?? "").trim();
  return {
    id: `${id}:${fullText}`,
    kind,
    text: fullText,
    details: String(details || "")
  };
}

export function chooseStatusMessage({
  page = null,
  model = null,
  localActionError = "",
  localActionStatus = "",
  notification = null,
  voicePreviewPending = false,
  selectedVoiceId = ""
} = {}) {
  if (localActionError) return result("action-error", "error", displayMessage(localActionError), localActionError);

  if (page?.integrationStatus === "outdated") {
    return result("reload-required", "action", t("m126"), page.error);
  }
  if (page?.integrationStatus === "unavailable") {
    const details = String(page.error ?? "");
    if (messageKey(details) === "m157") {
      return result("open-youtube", "action", t("m127"), details);
    }
    return result("connect-youtube", "action", t("m128"), details);
  }
  if (page?.error) return result("page-error", "error", displayMessage(page.error), page.error);
  if (page?.voiceRestoring) return result("voice-restoring", "processing", t("m129"));

  const modelRelevant = !model?.voiceId || !selectedVoiceId || model.voiceId === selectedVoiceId;
  if (modelRelevant && model?.status === "error") {
    return result("model-error", "error", t("m130"), model.error);
  }

  if (notification) return notification;
  if (page?.consentRequired === true) {
    return result("consent-required", "warning", t("m131"));
  }
  if (page?.subtitleStorageNotice) return result("subtitle-storage", "warning", displayMessage(page.subtitleStorageNotice));

  if (localActionStatus) return result("local-action", "processing", localActionStatus);
  if (!page) return result("connecting", "processing", t("m132"));
  if (page.videoFound !== true) return result("open-video", "action", t("m133"));

  const trackAvailable = page.trackFound === true && page.trackPending !== true;
  if (!trackAvailable && page.trackPending !== true) {
    if (page.source === "youtube" && page.reloadYouTubeRequired === true &&
        page.bridgeReady === true && page.subtitlesVisible === true && page.trackFound !== true &&
        page.trackPending !== true && !page.error) {
      return { ...result("reload-youtube-track", "action", t("m134")), action: "reload-youtube" };
    }
    if (page.source === "youtube" && page.subtitleSourceNeedsCaptions) {
      return result("enable-youtube-captions", "action", t("m135"));
    }
    return page.source === "file"
      ? result("file-required", "action", t("m136"))
      : result("track-required", "action", t("m137"));
  }

  const modelStatus = modelRelevant ? model?.status : "checking";
  const modelReady = modelStatus === "ready";
  if (!modelReady && !["downloading", "checking", "verifying"].includes(modelStatus)) {
    return result("model-required", "action", t("m138"));
  }

  if (page.trackPending) return result("track-loading", "processing", t("m139"));
  if (voicePreviewPending) return result("voice-preview", "processing", t("m140"));
  if (modelStatus === "downloading") return result("model-downloading", "processing", t("m141"));
  if (["checking", "verifying"].includes(modelStatus)) return result("model-checking", "processing", t("m142"));
  if (page.enabled && page.userPaused) return result("video-paused", "processing", t("m143"));
  if (page.enabled && page.pausedForBuffer) return result("buffer-wait", "processing", t("m144"));
  if (page.enabled && page.scheduleWarning === true) return result("speech-lag", "warning", t("m145"));
  if (page.enabled) return result("speech-working", "normal", t("m146"));
  return result("ready", "normal", t("m147"));
}

// Dismissal belongs only to this presentation; it never changes the audio session.
export class ErrorDismissal {
  update(message, context = "") {
    const key = `${context}:${message.id}:${message.details}`;
    if (key !== this.key) { this.key = key; this.dismissed = false; }
    this.isError = message.kind === "error";
    return !(this.isError && this.dismissed);
  }
  dismiss() { if (this.isError) this.dismissed = true; }
}

// Events have their own identity and lifetime. Rendering never starts a timer.
export class NotificationStore {
  constructor({ schedule = (callback, delay) => globalThis.setTimeout(callback, delay),
    cancel = (timer) => globalThis.clearTimeout(timer), onChange = () => {} } = {}) {
    this.schedule = schedule;
    this.cancel = cancel;
    this.onChange = onChange;
    this.current = null;
    this.sequence = 0;
    this.timer = null;
  }
  clear() {
    if (this.timer !== null) this.cancel(this.timer);
    this.timer = null;
    this.current = null;
  }
  publish({ type = "normal", text, details = "", lifetime = 5000, dismissible = type === "error", context = "" }) {
    this.clear();
    const id = ++this.sequence;
    this.current = { id: "notification-" + id, kind: type, text: String(text ?? ""), details: String(details), dismissible, context };
    if (lifetime > 0) this.timer = this.schedule(() => {
      if (this.current?.id !== "notification-" + id) return;
      this.clear();
      this.onChange();
    }, lifetime);
    this.onChange();
  }
  dismiss() {
    if (this.current?.dismissible) { this.clear(); this.onChange(); }
  }
}

// Only the newest operation in a context may update the popup.
export class OperationGuard {
  constructor() { this.generation = 0; this.context = ""; }
  setContext(context) {
    if (context !== this.context) { this.context = context; this.generation++; return true; }
    return false;
  }
  begin() { return ++this.generation; }
  valid(id) { return id === this.generation; }
  invalidate() { this.generation++; }
}
