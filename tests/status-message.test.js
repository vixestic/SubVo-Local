import { message as uiMessage, t } from "../src/shared/i18n.js";
/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { chooseStatusMessage, NotificationStore, OperationGuard } from "../src/popup/status-message.js";

const ready = {
  videoFound: true,
  videoId: "video-1",
  source: "youtube",
  trackFound: true,
  trackPending: false,
  enabled: true,
  speaking: true,
  userPaused: false,
  subtitlesVisible: true,
  scheduleWarning: false
};
const model = { voiceId: "voice-1", status: "ready" };

test("status priority puts errors and required actions before processing and lag", () => {
  assert.equal(chooseStatusMessage({ page: { ...ready, error: "Сбой дорожки", scheduleWarning: true }, model, selectedVoiceId: "voice-1" }).kind, "error");
  assert.equal(chooseStatusMessage({ page: { ...ready, trackFound: false, trackPending: false, scheduleWarning: true }, model, selectedVoiceId: "voice-1" }).id.startsWith("track-required"), true);
  assert.equal(chooseStatusMessage({ page: { ...ready, trackPending: true, scheduleWarning: true }, model, selectedVoiceId: "voice-1" }).id.startsWith("track-loading"), true);
  assert.equal(chooseStatusMessage({ page: { ...ready, scheduleWarning: true }, model, selectedVoiceId: "voice-1" }).kind, "warning");
  assert.equal(chooseStatusMessage({ page: ready, model, selectedVoiceId: "voice-1" }).text, "Озвучка работает.");
});

test("YouTube CC visibility does not change status when its track is already available", () => {
  for (const subtitlesVisible of [false, true]) {
    const message = chooseStatusMessage({
      page: { ...ready, subtitlesVisible }, model, selectedVoiceId: "voice-1"
    });
    assert.equal(message.text, "Озвучка работает.");
  }
});

test("a chosen file remains ready with YouTube CC off; missing YouTube data asks for a track", () => {
  const fileMessage = chooseStatusMessage({
    page: { ...ready, source: "file", subtitlesVisible: false }, model, selectedVoiceId: "voice-1"
  });
  assert.equal(fileMessage.text, "Озвучка работает.");

  const waiting = chooseStatusMessage({
    page: { ...ready, source: "youtube", trackFound: false, trackPending: false, subtitlesVisible: false },
    model,
    selectedVoiceId: "voice-1"
  });
  assert.equal(waiting.text, "Выберите дорожку YouTube и дождитесь загрузки её данных.");
});

test("consent-required status remains actionable and the YouTube reload hint is narrowly gated", () => {
  const consent = chooseStatusMessage({ page: { consentRequired: true } });
  assert.equal(consent.text, "Для работы SubVo нужно подтвердить описанную обработку данных.");
  assert.equal(chooseStatusMessage({ page: { consentRequired: true }, notification: {
    id: "notification-1", kind: "warning", text: "Для работы SubVo нужно подтвердить описанную обработку данных."
  } }).id, "notification-1");

  const eligible = {
    ...ready, source: "youtube", trackFound: false, trackPending: false,
    bridgeReady: true, subtitlesVisible: true, reloadYouTubeRequired: true
  };
  const reload = chooseStatusMessage({ page: eligible });
  assert.equal(reload.action, "reload-youtube");
  assert.match(reload.text, /выполните$/);
  for (const blocked of [
    { ...eligible, source: "file" },
    { ...eligible, trackFound: true },
    { ...eligible, trackPending: true },
    { ...eligible, subtitlesVisible: false },
    { ...eligible, subtitlesVisible: null },
    { ...eligible, bridgeReady: false },
    { ...eligible, reloadYouTubeRequired: false },
    { ...eligible, error: "Ошибка загрузки дорожки" }
  ]) {
    assert.notEqual(chooseStatusMessage({ page: blocked }).action, "reload-youtube");
  }
});

test("reload is requested only for an active YouTube page whose content script is outdated or missing", () => {
  const outdated = chooseStatusMessage({ page: { integrationStatus: "outdated", error: "details" } });
  assert.equal(outdated.id.startsWith("reload-required"), true);
  assert.match(outdated.text, /Перезагрузите вкладку/);

  const nonYoutube = chooseStatusMessage({
    page: { integrationStatus: "unavailable", error: uiMessage("m157") }
  });
  assert.equal(nonYoutube.id.startsWith("open-youtube"), true);
  assert.doesNotMatch(nonYoutube.text, /Перезагрузите/);
});

test("long error text stays compact and is available for expansion", () => {
  const details = "Причина ошибки. " + "Подробное объяснение. ".repeat(12);
  const message = chooseStatusMessage({ page: { ...ready, error: details }, model, selectedVoiceId: "voice-1" });
  assert.equal(message.text, t("error.unexpected"));
  assert.equal(message.details, details);
});

test("notifications replace styles, expire once and restore the current base status", () => {
  const timers = [];
  const cancelled = [];
  const store = new NotificationStore({
    schedule(fn, ms) { timers.push({ fn, ms }); return timers.length - 1; },
    cancel(id) { cancelled.push(id); }
  });
  store.publish({ type: "error", text: "Ошибка", lifetime: 0 });
  const first = store.current.id;
  store.dismiss();
  store.publish({ type: "error", text: "Ошибка", lifetime: 0 });
  assert.notEqual(store.current.id, first);
  store.publish({ type: "normal", text: "Скачивание субтитров начато." });
  assert.equal(store.current.kind, "normal");
  assert.equal(timers[0].ms, 5000);
  store.publish({ type: "success", text: "Файл загружен", details: "длинное имя" });
  const latest = store.current;
  timers[0].fn();
  assert.equal(store.current, latest);
  assert.ok(cancelled.includes(0));
  assert.equal(chooseStatusMessage({ page: ready, model, notification: latest }).kind, "success");
  assert.equal(chooseStatusMessage({ page: { ...ready, error: "Сбой" }, notification: latest }).kind, "error");
  timers[1].fn();
  assert.equal(store.current, null);
  assert.equal(chooseStatusMessage({ page: ready, model, notification: store.current }).text, "Озвучка работает.");
});

test("operation results are rejected after a newer action or video change", () => {
  const guard = new OperationGuard();
  guard.setContext("video1");
  const old = guard.begin(), current = guard.begin();
  assert.equal(guard.valid(old), false);
  assert.equal(guard.valid(current), true);
  assert.equal(guard.setContext("video1"), false);
  guard.setContext("video2");
  assert.equal(guard.valid(current), false);
});

test("default notification timers retain the browser global receiver", () => {
  const schedule = globalThis.setTimeout;
  const cancel = globalThis.clearTimeout;
  const calls = [];
  try {
    globalThis.setTimeout = function (_callback, delay) {
      assert.equal(this, globalThis);
      calls.push(delay);
      return 42;
    };
    globalThis.clearTimeout = function (id) {
      assert.equal(this, globalThis);
      calls.push(id);
    };
    const store = new NotificationStore();
    store.publish({ type: "success", text: "Uploaded" });
    store.clear();
    assert.deepEqual(calls, [5000, 42]);
  } finally {
    globalThis.setTimeout = schedule;
    globalThis.clearTimeout = cancel;
  }
});
