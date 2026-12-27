/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { VOICE_MODELS } from "../src/shared/protocol.js";
import { describeVoiceModelRow, shortVoiceModelName, truncateSubtitleFilename, voiceLanguageLabel } from "../src/popup/model-menu.js";

test("voice language labels come from metadata for every registered model", () => {
  const models = Object.values(VOICE_MODELS);
  assert.deepEqual(models.map(voiceLanguageLabel), ["RU", "RU", "RU", "RU", "UK", "UK", "UK", "EN", "EN", "EN"]);
  assert.equal(voiceLanguageLabel({ name: "Russian", phonemeType: "espeak", languageCode: "uk_UA" }), "UK");
  assert.equal(voiceLanguageLabel({ languageCode: "en-US" }), "EN");
  assert.equal(voiceLanguageLabel({ name: "Lada" }), "");
});

test("each registered Piper model exposes its exact id and name without coupling download to selection", () => {
  const models = Object.values(VOICE_MODELS);
  assert.equal(models.length, 10);
  assert.deepEqual(models.map(shortVoiceModelName), ["igm3804", "April420", "Nara426", "Kat580", "Lada", "Mykyta", "Tetiana", "Kristin", "Joe", "Mike"]);
  for (const model of models) {
    const view = describeVoiceModelRow(model, { status: "not_loaded" });
    assert.equal(view.actionLabel, "Загрузить");
    const expectedSize = model.id.startsWith("uk_") ? "76,7 МБ"
      : model.id === "en_US-joe-medium" || model.id === "en_US-mike-medium" ? "63,2 МБ"
        : "63,5 МБ";
    assert.equal(view.detail, expectedSize);
    assert.equal(model.id, VOICE_MODELS[model.id].id);
  }
});

test("model loading text reports a real percentage only when transfer total is known", () => {
  const model = VOICE_MODELS["ru_RU-igm3804-medium"];
  const known = describeVoiceModelRow(model, { status: "downloading", loaded: 10_797_754, total: 63_516_201 });
  assert.match(known.detail, /^17% · 10,8 \/ 63,5 МБ$/);
  const reference = describeVoiceModelRow(model, { status: "downloading", loaded: 30_500_000, total: 63_516_201 });
  assert.equal(reference.detail, "48% · 30,5 / 63,5 МБ");
  assert.equal(reference.action, "");
  const unknown = describeVoiceModelRow(model, { status: "downloading", loaded: 23_200_000 });
  assert.equal(unknown.detail, "Загрузка · 23,2 МБ");
  assert.equal(unknown.action, "");
});

test("ready, active, selected and failed model rows expose safe actions", () => {
  const model = VOICE_MODELS["ru_RU-april420-medium"];
  assert.equal(describeVoiceModelRow(model, { status: "ready" }).actionLabel, "Удалить");
  const selected = describeVoiceModelRow(model, { status: "ready" }, { selected: true });
  assert.equal(selected.actionLabel, "Удалить");
  assert.equal(selected.actionDisabled, true);
  assert.match(describeVoiceModelRow(model, { status: "error", error: "offline" }).actionLabel, /Повторить/);
  assert.equal(describeVoiceModelRow(model, { status: "verifying", loaded: 1, total: 10 }).action, "");
  assert.equal(describeVoiceModelRow(model, { status: "error", error: "offline" }).detail, "Ошибка загрузки");
});

test("long source filenames are shortened while retaining SRT and VTT suffixes", () => {
  for (const name of ["Очень длинное название субтитров на русском.srt", "very long subtitle file title.vtt"]) {
    const shortened = truncateSubtitleFilename(name, 22);
    assert.ok(shortened.length <= 22);
    assert.match(shortened, /\.(?:srt|vtt)$/i);
  }
  assert.equal(truncateSubtitleFilename("short.vtt"), "short.vtt");
});
