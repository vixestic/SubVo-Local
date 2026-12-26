/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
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
  if (localActionError) return result("action-error", "error", localActionError);

  if (page?.integrationStatus === "outdated") {
    return result("reload-required", "action", "Перезагрузите вкладку YouTube, чтобы применить обновление.", page.error);
  }
  if (page?.integrationStatus === "unavailable") {
    const details = String(page.error ?? "");
    if (/не является youtube|откройте.*youtube/i.test(details)) {
      return result("open-youtube", "action", "Откройте страницу видео YouTube.", details);
    }
    return result("connect-youtube", "action", "Не удалось подключиться к YouTube. Перезагрузите вкладку.", details);
  }
  if (page?.error) return result("page-error", "error", page.error);
  if (page?.voiceRestoring) return result("voice-restoring", "processing", "Восстанавливаем озвучку этого видео…");

  const modelRelevant = !model?.voiceId || !selectedVoiceId || model.voiceId === selectedVoiceId;
  if (modelRelevant && model?.status === "error") {
    return result("model-error", "error", "Не удалось подготовить голос Piper. Повторите загрузку модели.", model.error);
  }

  if (notification) return notification;
  if (page?.subtitleStorageNotice) return result("subtitle-storage", "warning", page.subtitleStorageNotice);

  if (localActionStatus) return result("local-action", "processing", localActionStatus);
  if (!page) return result("connecting", "processing", "Подключаемся к текущей вкладке…");
  if (page.videoFound !== true) return result("open-video", "action", "Откройте видео YouTube, чтобы начать.");

  const trackAvailable = page.trackFound === true && page.trackPending !== true;
  if (!trackAvailable && page.trackPending !== true) {
    if (page.source === "youtube" && page.subtitleSourceNeedsCaptions) {
      return result("enable-youtube-captions", "action", "Включите субтитры в плеере YouTube и дождитесь загрузки дорожки.");
    }
    return page.source === "file"
      ? result("file-required", "action", "Загрузите и выберите файл субтитров для этого видео.")
      : result("track-required", "action", "Выберите дорожку YouTube и дождитесь загрузки её данных.");
  }

  const modelStatus = modelRelevant ? model?.status : "checking";
  const modelReady = modelStatus === "ready";
  if (!modelReady && !["downloading", "checking", "verifying"].includes(modelStatus)) {
    return result("model-required", "action", "Загрузите локальную модель Piper, чтобы начать озвучку.");
  }

  if (page.trackPending) return result("track-loading", "processing", "Получаем данные выбранной дорожки…");
  if (voicePreviewPending) return result("voice-preview", "processing", "Воспроизводится проверочная фраза.");
  if (modelStatus === "downloading") return result("model-downloading", "processing", "Загружаем голос Piper…");
  if (["checking", "verifying"].includes(modelStatus)) return result("model-checking", "processing", "Проверяем готовность голоса Piper…");
  if (page.enabled && page.userPaused) return result("video-paused", "processing", "Видео на паузе. Озвучка продолжится после нажатия Play.");
  if (page.enabled && page.pausedForBuffer) return result("buffer-wait", "processing", "Готовим ближайшие фразы для озвучки…");
  if (page.enabled && page.scheduleWarning === true) return result("speech-lag", "warning", "Озвучка отстаёт от видео.");
  if (page.enabled) return result("speech-working", "normal", "Озвучка работает.");
  return result("ready", "normal", "Субтитры готовы. Включите озвучку, когда будете готовы.");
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
