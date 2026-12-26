/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_VOICE_ID, VOICE_MODELS, normalizeSettings } from "../src/shared/protocol.js";
import { pcmCacheKey } from "../src/audio/pcm-queue.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("all supported Piper voices have pinned configs in the extension package", async () => {
  assert.equal(DEFAULT_VOICE_ID, "ru_RU-igm3804-medium");
  assert.deepEqual(Object.keys(VOICE_MODELS), [
    "ru_RU-igm3804-medium",
    "ru_RU-april420-medium",
    "ru_RU-nara426-medium",
    "ru_RU-kat580-medium",
    "uk_UA-ukrainian_tts-medium-lada", "uk_UA-ukrainian_tts-medium-mykyta", "uk_UA-ukrainian_tts-medium-tetiana"
  ]);

  for (const model of Object.values(VOICE_MODELS)) {
    assert.equal(model.sizeBytes, model.id.startsWith("uk_") ? 76735663 : 63516201);
    assert.match(model.sha256, /^[a-f0-9]{64}$/);
    assert.ok(model.modelUrl.includes(model.revision));
    assert.ok(model.modelConfigUrl.includes(model.revision));
    assert.match(model.revision, /^[a-f0-9]{40}$/);
    assert.equal(model.license, model.id.startsWith("uk_") ? "CC0-1.0" : "Apache-2.0");

    const configBytes = await readFile(path.join(root, "assets", "model", model.configFile));
    const config = JSON.parse(configBytes.toString("utf8"));
    assert.equal(config.audio.sample_rate, model.sampleRate);
    assert.equal(config.inference.length_scale, 1);
    assert.equal(config.phoneme_type, model.phonemeType ?? "espeak");
    assert.equal(config.espeak.voice, model.phonemeType === "text" ? "uk" : model.espeakVoice ?? "ru");
    assert.ok(config.phoneme_id_map && Object.keys(config.phoneme_id_map).length > 0);
  }
});

test("April420 model checksum is pinned to the verified upstream file", () => {
  const model = VOICE_MODELS["ru_RU-april420-medium"];
  assert.equal(model.sha256, "ad4d87a0c259a33d4afce03aa961e1f2c2d5c14ac769876729a91dab98184634");
});

test("Nara426 and Kat580 match verified upstream revisions, files and config checksums", async () => {
  const expected = {
    "ru_RU-nara426-medium": {
      sha256: "a312f04cab83449fad0b92a8ec4b50271be264dc28568f34a58a86431b691a09",
      configSha256: "dd8369fc866268211807d119215033a4189113bc7384df34075e03c8bed1bb01"
    },
    "ru_RU-kat580-medium": {
      sha256: "7d5de54a44bd6df461d1abf3a3c2ca9f31ad1eda7207112b29b399a4487205dc",
      configSha256: "dd8369fc866268211807d119215033a4189113bc7384df34075e03c8bed1bb01"
    }
  };
  const revision = "98356245fb856caa2b972493f001cd68d3876178";
  for (const [id, checksums] of Object.entries(expected)) {
    const model = VOICE_MODELS[id];
    assert.equal(model.revision, revision);
    assert.equal(model.sizeBytes, 63516201);
    assert.equal(model.sha256, checksums.sha256);
    assert.ok(model.modelUrl.endsWith(`/${revision}/${model.fileName}`));
    const configBytes = await readFile(path.join(root, "assets", "model", model.configFile));
    assert.equal(createHash("sha256").update(configBytes).digest("hex"), checksums.configSha256);
    assert.equal(configBytes.length, 5074);
  }
  assert.equal(VOICE_MODELS["ru_RU-nara426-medium"].name, "Nara426 · мужской");
  assert.equal(VOICE_MODELS["ru_RU-kat580-medium"].name, "Kat580");
});

test("new voices are selectable, worker-allowlisted and packaged with license provenance", async () => {
  for (const id of ["ru_RU-nara426-medium", "ru_RU-kat580-medium"]) {
    assert.equal(normalizeSettings({ voiceId: id }).voiceId, id);
    assert.notEqual(
      pcmCacheKey("Пример", id, 1),
      pcmCacheKey("Пример", "ru_RU-igm3804-medium", 1)
    );
  }

  const [worker, popup, popupScript, build, provenance, notices, apache] = await Promise.all([
    readFile(path.join(root, "src", "offscreen", "piper-worker.js"), "utf8"),
    readFile(path.join(root, "popup", "popup.html"), "utf8"),
    readFile(path.join(root, "popup", "popup.js"), "utf8"),
    readFile(path.join(root, "scripts", "build.mjs"), "utf8"),
    readFile(path.join(root, "MODEL_PROVENANCE.md"), "utf8"),
    readFile(path.join(root, "LICENSES", "THIRD_PARTY_NOTICES.md"), "utf8"),
    readFile(path.join(root, "LICENSES", "Apache-2.0.txt"), "utf8")
  ]);
  for (const [id, model] of Object.entries(VOICE_MODELS)) {
    assert.match(worker, /VOICE_MODELS\[value\?\.id\]/, `${id} must be accepted by Piper worker`);
    assert.ok(popup.includes('id="voice-menu"'), "the popup must expose a voice menu");
    assert.match(popupScript, /Object\.values\(VOICE_MODELS\)/, "registered voices must populate the menu");
    assert.match(popupScript, /name\.textContent = shortVoiceModelName\(model\)/, `${id} must use its concise menu name`);
    assert.ok(build.includes(`assets/model/${model.configFile}`), `${model.configFile} must be packaged`);
  }
  assert.match(provenance, /Nara426[\s\S]*Kat580/);
  assert.match(notices, /Nara426[\s\S]*Kat580[\s\S]*Apache-2\.0/);
  assert.match(apache, /Apache License[\s\S]*Version 2\.0/);
});

test("Ukrainian Medium speakers use independent local files with the same pinned weights", async () => {
  for (const [name, id] of Object.entries({ lada: 0, mykyta: 1, tetiana: 2 })) {
    const model = VOICE_MODELS[`uk_UA-ukrainian_tts-medium-${name}`];
    assert.equal(model.speakerId, id);
    assert.equal(model.speakerName, name);
    assert.equal(model.fileName, "uk_UA-ukrainian_tts-medium" + (name === "lada" ? "" : "-" + name) + ".onnx");
    assert.equal(model.sha256, "7920419ac5f6fd8b6450520f24b52ed5a319cb53dd018fbcd71c9e079cbac84f");
    const bytes = await readFile(path.join(root, "assets", "model", model.configFile));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), model.configSha256);
    const config = JSON.parse(bytes);
    assert.equal(config.phoneme_type, "text");
    assert.equal(config.speaker_id_map[name], id);
    assert.equal(normalizeSettings({ voiceId: model.id }).voiceId, model.id);
  }
});
