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
import { groupVoiceModelsByLanguage, voiceLanguageLabel } from "../src/popup/model-menu.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("all supported Piper voices have pinned configs in the extension package", async () => {
  assert.equal(DEFAULT_VOICE_ID, "ru_RU-kat580-medium");
  assert.deepEqual(Object.keys(VOICE_MODELS), [
    "ru_RU-igm3804-medium",
    "ru_RU-april420-medium",
    "ru_RU-nara426-medium",
    "ru_RU-kat580-medium",
    "uk_UA-ukrainian_tts-medium-lada", "uk_UA-ukrainian_tts-medium-mykyta", "uk_UA-ukrainian_tts-medium-tetiana",
    "en_US-kristin-medium", "en_US-joe-medium", "en_US-mike-medium"
  ]);

  for (const model of Object.values(VOICE_MODELS)) {
    const expectedSize = model.id.startsWith("uk_") ? 76735663
      : model.id === "en_US-kristin-medium" ? 63531379
        : model.languageCode === "en_US" ? 63221984 : 63516201;
    assert.equal(model.sizeBytes, expectedSize);
    assert.match(model.sha256, /^[a-f0-9]{64}$/);
    assert.ok(model.modelUrl.includes(model.revision));
    assert.ok(model.modelConfigUrl.includes(model.revision));
    assert.match(model.revision, /^[a-f0-9]{40}$/);
    const expectedLicense = model.id.startsWith("uk_") || ["en_US-joe-medium", "en_US-mike-medium"].includes(model.id)
      ? "CC0-1.0"
      : model.id === "en_US-kristin-medium" ? "Public Domain" : "Apache-2.0";
    assert.equal(model.license, expectedLicense);

    const configBytes = await readFile(path.join(root, "assets", "model", model.configFile));
    const config = JSON.parse(configBytes.toString("utf8"));
    assert.equal(config.audio.sample_rate, model.sampleRate);
    assert.equal(config.inference.length_scale, 1);
    assert.equal(config.phoneme_type, model.phonemeType ?? "espeak");
    assert.equal(config.espeak.voice, model.phonemeType === "text" ? "uk" : model.espeakVoice ?? "ru");
    assert.ok(config.phoneme_id_map && Object.keys(config.phoneme_id_map).length > 0);
    if (model.configSha256) {
      assert.equal(createHash("sha256").update(configBytes).digest("hex"), model.configSha256);
    }
    const expectedLanguageCode = model.languageCode === "en_US" ? "en_US" : model.languageCode === "uk" ? "uk_UA" : "ru_RU";
    assert.equal(config.language.code.replaceAll("-", "_"), expectedLanguageCode);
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

test("English models are pinned to the verified upstream files and compatible configurations", async () => {
  const revision = "0ca208afc2a2ee102b1e961e72e0a7e4907be3d0";
  const expected = {
    "en_US-kristin-medium": {
      sizeBytes: 63531379,
      sha256: "5849957f929cbf720c258f8458692d6103fff2f0e3d3b19c8259474bb06a18d4",
      configSize: 4968,
      configSha256: "5681426d4aead22195de70531eeeeddb46493cfaffc5764b2ea3db73428b651c",
      espeakVoice: "en",
      piperVersion: "1.0.0",
      license: "Public Domain"
    },
    "en_US-joe-medium": {
      sizeBytes: 63221984,
      sha256: "abf4b998e34045cbd00eaf050de2de620f81ded6eb8b85a24b022a1c2b3f08d2",
      configSize: 6284,
      configSha256: "9b91a652090ffa8a49e36569afa9acc8ead2b3a22a950e8e6ca11914f3e85d56",
      espeakVoice: "en-us",
      piperVersion: "1.5.0",
      license: "CC0-1.0"
    },
    "en_US-mike-medium": {
      sizeBytes: 63221984,
      sha256: "6876866e3dfadc7f044bc5e4fbac16c47b5a1e79eaec04e3bb0c2c6e9da8a857",
      configSize: 6282,
      configSha256: "8c6e040667a91624501e4b30c460ef389ad3c995164788c89dd9522151ecbc4c",
      espeakVoice: "en-us",
      piperVersion: "1.5.0",
      license: "CC0-1.0"
    }
  };

  for (const [id, values] of Object.entries(expected)) {
    const model = VOICE_MODELS[id];
    assert.equal(model.languageCode, "en_US");
    assert.equal(model.revision, revision);
    assert.equal(model.fileName, `${id}.onnx`);
    assert.equal(model.configFile, `${id}.onnx.json`);
    assert.equal(model.sizeBytes, values.sizeBytes);
    assert.equal(model.sha256, values.sha256);
    assert.equal(model.configSha256, values.configSha256);
    assert.equal(model.espeakVoice, values.espeakVoice);
    assert.equal(model.license, values.license);
    assert.ok(model.modelUrl.endsWith(`/${revision}/en/en_US/${id.split("-")[1]}/medium/${model.fileName}`));

    const bytes = await readFile(path.join(root, "assets", "model", model.configFile));
    assert.equal(bytes.byteLength, values.configSize);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), values.configSha256);
    const config = JSON.parse(bytes);
    assert.equal(config.language.code, "en_US");
    assert.equal(config.phoneme_type, "espeak");
    assert.equal(config.espeak.voice, values.espeakVoice);
    assert.equal(config.audio.sample_rate, 22050);
    assert.equal(config.num_speakers, 1);
    assert.equal(config.piper_version, values.piperVersion);
    assert.ok(Object.keys(config.phoneme_id_map).length >= 150);
    assert.equal(normalizeSettings({ voiceId: id }).voiceId, id);
  }
  const englishModels = Object.keys(expected).map(id => VOICE_MODELS[id]);
  assert.equal(new Set(englishModels.map(model => model.id)).size, 3);
  assert.equal(new Set(englishModels.map(model => model.fileName)).size, 3);
  for (const model of englishModels) {
    const otherModel = englishModels.find(candidate => candidate.id !== model.id);
    assert.notEqual(pcmCacheKey("Hello, world!", model.id, 1), pcmCacheKey("Hello, world!", otherModel.id, 1));
  }

  for (const id of ["en_US-joe-medium", "en_US-mike-medium"]) {
    const config = JSON.parse(await readFile(path.join(root, "assets", "model", VOICE_MODELS[id].configFile), "utf8"));
    assert.deepEqual(config.vowel_clusters, [["a", "ɪ"], ["a", "ʊ"], ["e", "ɪ"], ["o", "ʊ"], ["ɔ", "ɪ"]]);
    assert.deepEqual(config.phoneme_id_map["aɪ"], [161]);
    assert.deepEqual(config.phoneme_id_map["aʊ"], [162]);
    assert.deepEqual(config.phoneme_id_map["ɔɪ"], [163]);
    assert.deepEqual(config.phoneme_id_map["eɪ"], [164]);
    assert.deepEqual(config.phoneme_id_map["oʊ"], [165]);
  }
  assert.equal(VOICE_MODELS["en_US-kristin-medium"].espeakVoice, "en");
  assert.equal(JSON.parse(await readFile(path.join(root, "assets", "model", VOICE_MODELS["en_US-kristin-medium"].configFile), "utf8")).vowel_clusters, undefined);
});

test("voice language groups follow metadata and use non-focusable menu separators", async () => {
  const groups = groupVoiceModelsByLanguage(Object.values(VOICE_MODELS));
  assert.deepEqual(groups.map(group => group.language), ["RU", "UK", "EN"]);
  assert.deepEqual(groups.map(group => group.voices.length), [4, 3, 3]);
  assert.equal(voiceLanguageLabel({ languageCode: "en_US" }), "EN");
  const groupedIds = groups.flatMap(group => group.voices.map(model => model.id));
  assert.deepEqual(groupedIds, Object.keys(VOICE_MODELS));
  const [popupScript, popupCss] = await Promise.all([
    readFile(path.join(root, "popup", "popup.js"), "utf8"),
    readFile(path.join(root, "popup", "popup.css"), "utf8")
  ]);
  assert.match(popupScript, /const groupLabels = \{ RU: t\("m023"\), UK: t\("m024"\), EN: t\("m025"\) \}/);
  assert.match(popupScript, /separator\.setAttribute\("role", "separator"\)/);
  assert.match(popupScript, /separator\.setAttribute\("aria-label", labelText\)/);
  assert.match(popupScript, /separator\.className = "voice-language-separator"/);
  assert.match(popupScript, /index === group\.voices\.length - 1[\s\S]*?voice-model-row--group-end/);
  assert.match(popupCss, /\.voice-language-separator\s*\{[^}]*height:\s*19px/);
  assert.match(popupCss, /\.voice-language-separator::after\s*\{[^}]*height:\s*1px/);
  assert.match(popupCss, /\.voice-model-row--group-end\s*\{\s*border-bottom:\s*0;\s*\}/);
  assert.match(popupScript, /function activeMenuItems[\s\S]*?button:not\(:disabled\)/);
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
