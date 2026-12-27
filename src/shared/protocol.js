/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export const MESSAGE = Object.freeze({
  TO_BACKGROUND: "SUBVO_TO_BACKGROUND",
  TO_CONTENT: "SUBVO_TO_CONTENT",
  TO_OFFSCREEN: "SUBVO_TO_OFFSCREEN",
  CAPTIONS: "CAPTIONS",
  STATUS: "STATUS",
  MODEL_STATUS: "MODEL_STATUS",
  CONTROL: "CONTROL",
  SETTINGS: "SETTINGS",
  RESET: "RESET",
  CUES: "CUES",
  TICK: "TICK",
  SYNTHESIZE: "SYNTHESIZE",
  CANCEL: "CANCEL",
  PCM: "PCM",
  SPEECH_START: "SPEECH_START",
  SPEECH_END: "SPEECH_END",
  BUFFER_WAIT: "BUFFER_WAIT",
  BUFFER_RESUME: "BUFFER_RESUME",
  ERROR: "ERROR",
  MODEL_DOWNLOAD: "MODEL_DOWNLOAD",
  MODEL_READY: "MODEL_READY",
  PAGE_STATE: "PAGE_STATE",
  OFFSCREEN_STATE: "OFFSCREEN_STATE",
  GET_STATUS: "GET_STATUS"
});

export const DEFAULT_VOICE_ID = "ru_RU-kat580-medium";
export const CONTENT_SCRIPT_STATE_VERSION = 2;
export const LAG_WARNING_THRESHOLDS_SECONDS = Object.freeze([1, 2, 3, 4, 5]);

export const VOICE_MODELS = Object.freeze({
  "ru_RU-igm3804-medium": Object.freeze({
    id: "ru_RU-igm3804-medium",
    languageCode: "ru",
    name: "Igm3804 · мужской",
    label: "Русский · igm3804 medium",
    revision: "affecdceb9b2ff3e5e2f7bfdfe1461b7a617bcc0",
    fileName: "ru_RU-igm3804-medium.onnx",
    configFile: "ru_RU-igm3804-medium.onnx.json",
    sizeBytes: 63516201,
    sha256: "083551f346303f76872eb5f1d324683ee6aa4e948f6cc28526a6c35aa60abb63",
    modelUrl:
      "https://huggingface.co/rraaww/ru_piper/resolve/affecdceb9b2ff3e5e2f7bfdfe1461b7a617bcc0/ru_RU-igm3804-medium.onnx",
    modelConfigUrl:
      "https://huggingface.co/rraaww/ru_piper/resolve/affecdceb9b2ff3e5e2f7bfdfe1461b7a617bcc0/ru_RU-igm3804-medium.onnx.json",
    sampleRate: 22050,
    license: "Apache-2.0"
  }),
  "ru_RU-april420-medium": Object.freeze({
    id: "ru_RU-april420-medium",
    languageCode: "ru",
    name: "April420 · женский",
    label: "Русский · April420 medium",
    revision: "3077e02a3c253db294b1b02dd6680d8296c7a348",
    fileName: "ru_RU-april420-medium.onnx",
    configFile: "ru_RU-april420-medium.onnx.json",
    sizeBytes: 63516201,
    sha256: "ad4d87a0c259a33d4afce03aa961e1f2c2d5c14ac769876729a91dab98184634",
    modelUrl:
      "https://huggingface.co/rraaww/ru_piper/resolve/3077e02a3c253db294b1b02dd6680d8296c7a348/ru_RU-april420-medium.onnx",
    modelConfigUrl:
      "https://huggingface.co/rraaww/ru_piper/resolve/3077e02a3c253db294b1b02dd6680d8296c7a348/ru_RU-april420-medium.onnx.json",
    sampleRate: 22050,
    license: "Apache-2.0"
  }),
  "ru_RU-nara426-medium": Object.freeze({
    id: "ru_RU-nara426-medium",
    languageCode: "ru",
    name: "Nara426 · мужской",
    label: "Русский · Nara426 medium",
    revision: "98356245fb856caa2b972493f001cd68d3876178",
    fileName: "ru_RU-nara426-medium.onnx",
    configFile: "ru_RU-nara426-medium.onnx.json",
    sizeBytes: 63516201,
    sha256: "a312f04cab83449fad0b92a8ec4b50271be264dc28568f34a58a86431b691a09",
    modelUrl:
      "https://huggingface.co/rraaww/ru_piper/resolve/98356245fb856caa2b972493f001cd68d3876178/ru_RU-nara426-medium.onnx",
    modelConfigUrl:
      "https://huggingface.co/rraaww/ru_piper/resolve/98356245fb856caa2b972493f001cd68d3876178/ru_RU-nara426-medium.onnx.json",
    sampleRate: 22050,
    license: "Apache-2.0"
  }),
  "ru_RU-kat580-medium": Object.freeze({
    id: "ru_RU-kat580-medium",
    languageCode: "ru",
    name: "Kat580",
    label: "Русский · Kat580 medium",
    revision: "98356245fb856caa2b972493f001cd68d3876178",
    fileName: "ru_RU-kat580-medium.onnx",
    configFile: "ru_RU-kat580-medium.onnx.json",
    sizeBytes: 63516201,
    sha256: "7d5de54a44bd6df461d1abf3a3c2ca9f31ad1eda7207112b29b399a4487205dc",
    modelUrl:
      "https://huggingface.co/rraaww/ru_piper/resolve/98356245fb856caa2b972493f001cd68d3876178/ru_RU-kat580-medium.onnx",
    modelConfigUrl:
      "https://huggingface.co/rraaww/ru_piper/resolve/98356245fb856caa2b972493f001cd68d3876178/ru_RU-kat580-medium.onnx.json",
    sampleRate: 22050,
    license: "Apache-2.0"
  }),
  "uk_UA-ukrainian_tts-medium-lada": Object.freeze({
    id: "uk_UA-ukrainian_tts-medium-lada",
    name: "Lada",
    label: "Украинский · Ukrainian TTS medium · Lada",
    languageCode: "uk",
    speakerName: "lada",
    speakerId: 0,
    revision: "f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7",
    fileName: "uk_UA-ukrainian_tts-medium.onnx",
    configFile: "uk_UA-ukrainian_tts-medium.onnx.json",
    sizeBytes: 76735663,
    sha256: "7920419ac5f6fd8b6450520f24b52ed5a319cb53dd018fbcd71c9e079cbac84f",
    configSha256: "4e96e72917ca9b94edc77d6ccfee03a73f450ba2fc1ca93c2e562bc014e5aa55",
    phonemeType: "text",
    modelUrl: "https://huggingface.co/rhasspy/piper-voices/resolve/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/uk_UA-ukrainian_tts-medium.onnx",
    modelConfigUrl: "https://huggingface.co/rhasspy/piper-voices/resolve/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/uk_UA-ukrainian_tts-medium.onnx.json",
    sampleRate: 22050,
    license: "CC0-1.0"
  }),
  "uk_UA-ukrainian_tts-medium-mykyta": Object.freeze({
    id: "uk_UA-ukrainian_tts-medium-mykyta",
    name: "Mykyta",
    label: "Украинский · Ukrainian TTS medium · Mykyta",
    languageCode: "uk",
    speakerName: "mykyta",
    speakerId: 1,
    revision: "f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7",
    fileName: "uk_UA-ukrainian_tts-medium-mykyta.onnx",
    configFile: "uk_UA-ukrainian_tts-medium.onnx.json",
    sizeBytes: 76735663,
    sha256: "7920419ac5f6fd8b6450520f24b52ed5a319cb53dd018fbcd71c9e079cbac84f",
    configSha256: "4e96e72917ca9b94edc77d6ccfee03a73f450ba2fc1ca93c2e562bc014e5aa55",
    phonemeType: "text",
    modelUrl: "https://huggingface.co/rhasspy/piper-voices/resolve/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/uk_UA-ukrainian_tts-medium.onnx",
    modelConfigUrl: "https://huggingface.co/rhasspy/piper-voices/resolve/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/uk_UA-ukrainian_tts-medium.onnx.json",
    sampleRate: 22050,
    license: "CC0-1.0"
  }),
  "uk_UA-ukrainian_tts-medium-tetiana": Object.freeze({
    id: "uk_UA-ukrainian_tts-medium-tetiana",
    name: "Tetiana",
    label: "Украинский · Ukrainian TTS medium · Tetiana",
    languageCode: "uk",
    speakerName: "tetiana",
    speakerId: 2,
    revision: "f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7",
    fileName: "uk_UA-ukrainian_tts-medium-tetiana.onnx",
    configFile: "uk_UA-ukrainian_tts-medium.onnx.json",
    sizeBytes: 76735663,
    sha256: "7920419ac5f6fd8b6450520f24b52ed5a319cb53dd018fbcd71c9e079cbac84f",
    configSha256: "4e96e72917ca9b94edc77d6ccfee03a73f450ba2fc1ca93c2e562bc014e5aa55",
    phonemeType: "text",
    modelUrl: "https://huggingface.co/rhasspy/piper-voices/resolve/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/uk_UA-ukrainian_tts-medium.onnx",
    modelConfigUrl: "https://huggingface.co/rhasspy/piper-voices/resolve/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/uk_UA-ukrainian_tts-medium.onnx.json",
    sampleRate: 22050,
    license: "CC0-1.0"
  }),
  "en_US-kristin-medium": Object.freeze({
    id: "en_US-kristin-medium",
    name: "Kristin",
    label: "Английский · Kristin medium",
    languageCode: "en_US",
    revision: "0ca208afc2a2ee102b1e961e72e0a7e4907be3d0",
    fileName: "en_US-kristin-medium.onnx",
    configFile: "en_US-kristin-medium.onnx.json",
    sizeBytes: 63531379,
    sha256: "5849957f929cbf720c258f8458692d6103fff2f0e3d3b19c8259474bb06a18d4",
    configSha256: "5681426d4aead22195de70531eeeeddb46493cfaffc5764b2ea3db73428b651c",
    espeakVoice: "en",
    modelUrl: "https://huggingface.co/rhasspy/piper-voices/resolve/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/kristin/medium/en_US-kristin-medium.onnx",
    modelConfigUrl: "https://huggingface.co/rhasspy/piper-voices/resolve/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/kristin/medium/en_US-kristin-medium.onnx.json",
    sampleRate: 22050,
    license: "Public Domain"
  }),
  "en_US-joe-medium": Object.freeze({
    id: "en_US-joe-medium",
    name: "Joe",
    label: "Английский · Joe medium",
    languageCode: "en_US",
    revision: "0ca208afc2a2ee102b1e961e72e0a7e4907be3d0",
    fileName: "en_US-joe-medium.onnx",
    configFile: "en_US-joe-medium.onnx.json",
    sizeBytes: 63221984,
    sha256: "abf4b998e34045cbd00eaf050de2de620f81ded6eb8b85a24b022a1c2b3f08d2",
    configSha256: "9b91a652090ffa8a49e36569afa9acc8ead2b3a22a950e8e6ca11914f3e85d56",
    espeakVoice: "en-us",
    modelUrl: "https://huggingface.co/rhasspy/piper-voices/resolve/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/joe/medium/en_US-joe-medium.onnx",
    modelConfigUrl: "https://huggingface.co/rhasspy/piper-voices/resolve/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/joe/medium/en_US-joe-medium.onnx.json",
    sampleRate: 22050,
    license: "CC0-1.0"
  }),
  "en_US-mike-medium": Object.freeze({
    id: "en_US-mike-medium",
    name: "Mike",
    label: "Английский · Mike medium",
    languageCode: "en_US",
    revision: "0ca208afc2a2ee102b1e961e72e0a7e4907be3d0",
    fileName: "en_US-mike-medium.onnx",
    configFile: "en_US-mike-medium.onnx.json",
    sizeBytes: 63221984,
    sha256: "6876866e3dfadc7f044bc5e4fbac16c47b5a1e79eaec04e3bb0c2c6e9da8a857",
    configSha256: "8c6e040667a91624501e4b30c460ef389ad3c995164788c89dd9522151ecbc4c",
    espeakVoice: "en-us",
    modelUrl: "https://huggingface.co/rhasspy/piper-voices/resolve/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/mike/medium/en_US-mike-medium.onnx",
    modelConfigUrl: "https://huggingface.co/rhasspy/piper-voices/resolve/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/mike/medium/en_US-mike-medium.onnx.json",
    sampleRate: 22050,
    license: "CC0-1.0"
  })
});

export function getVoiceModel(voiceId) {
  return VOICE_MODELS[voiceId] ?? VOICE_MODELS[DEFAULT_VOICE_ID];
}

export function getVoicePreviewText(voiceId) {
  const language = getVoiceModel(voiceId).languageCode.split(/[-_]/)[0].toLowerCase();
  if (language === "uk") return "Добрий день! Як у вас справи?";
  if (language === "en") return "Hello! How are you?";
  return "Проверка работы голоса";
}

export const MODEL = VOICE_MODELS[DEFAULT_VOICE_ID];

export const LIMITS = Object.freeze({
  // Several-hour captions may exceed 1.2 MB after YouTube decompresses JSON3.
  // Bound both encoded bytes and JS string length to keep memory use predictable.
  captionPayloadBytes: 6_000_000,
  captionPayloadChars: 6_000_000,
  captionCount: 30_000,
  captionTextChars: 8_000,
  phraseChars: 320,
  phraseWords: 44,
  audioBufferBytes: 24 * 1024 * 1024,
  phraseAudioBytes: 8 * 1024 * 1024,
  audioBufferSizes: Object.freeze([3, 5, 8, 10, 15]),
  audioBufferMin: 3,
  audioBufferMax: 15,
  defaultBuffer: 5
});

export function isBufferSize(value) {
  return LIMITS.audioBufferSizes.includes(value);
}

// Piper scales phoneme durations; 0.4 is the shared lower bound (up to 2.5×).
export const PIPER_LENGTH_SCALE_MIN = 0.4;
export const PIPER_LENGTH_SCALE_MAX = 1;

export function normalizePiperLengthScale(value, fallback = PIPER_LENGTH_SCALE_MAX) {
  const scale = Number(value);
  const safeFallback = Number.isFinite(Number(fallback))
    ? Number(fallback)
    : PIPER_LENGTH_SCALE_MAX;
  if (!Number.isFinite(scale)) {
    return Math.max(PIPER_LENGTH_SCALE_MIN, Math.min(PIPER_LENGTH_SCALE_MAX, safeFallback));
  }
  return Math.round(Math.max(PIPER_LENGTH_SCALE_MIN, Math.min(PIPER_LENGTH_SCALE_MAX, scale)) * 100) / 100;
}

export const DEFAULT_MINIMUM_VIDEO_RATE = 0.6;
export const ACCENT_NAMES = Object.freeze(["purple", "orange", "gray", "green", "red", "blue", "yellow", "turquoise", "pink"]);
export function normalizeMinimumVideoRate(value) {
  if (!["number", "string"].includes(typeof value) || String(value).trim() === "" || !Number.isFinite(Number(value))) return DEFAULT_MINIMUM_VIDEO_RATE;
  return Math.round(Math.max(0.4, Math.min(0.9, Number(value))) * 10) / 10;
}

export function normalizePlaybackRate(value, fallback = 1) {
  const rate = Number(value);
  const safeFallback = Number.isFinite(Number(fallback)) && Number(fallback) > 0 ? Number(fallback) : 1;
  if (!Number.isFinite(rate) || rate <= 0) return safeFallback;
  return Math.max(0.0625, Math.min(16, rate));
}

export function normalizeSettings(input = {}) {
  if (!input || typeof input !== "object") input = {};
  const requestedBuffer = Number(input.bufferSize);
  const migratedBuffer = requestedBuffer === 4 ? 5 : requestedBuffer;
  const bufferSize = isBufferSize(migratedBuffer) ? migratedBuffer : LIMITS.defaultBuffer;
  const duckLevel = Number(input.duckLevel);
  const speechVolume = Number(input.speechVolume);
  const lagWarningThreshold = Number(input.lagWarningThresholdSeconds);
  return {
    voiceId: getVoiceModel(input.voiceId).id,
    bufferSize,
    prepareWhilePaused: input.prepareWhilePaused === true,
    autoSpeedEnabled: true,
    minimumVideoRate: normalizeMinimumVideoRate(input.minimumVideoRate),
    accentColor: ACCENT_NAMES.includes(input.accentColor) ? input.accentColor : "purple",
    omitSquareBrackets: input.omitSquareBrackets !== false,
    omitRoundBrackets: input.omitRoundBrackets !== false,
    normalizeSubtitles: typeof input.normalizeSubtitles === "boolean" ? input.normalizeSubtitles : true,
    rememberSubtitles: input.rememberSubtitles !== false,
    duckingEnabled: input.duckingEnabled === undefined ? true : input.duckingEnabled === true,
    duckLevel: Number.isFinite(duckLevel)
      ? Math.max(0, Math.min(100, Math.round(duckLevel)))
      : 15,
    speechVolume: Number.isFinite(speechVolume)
      ? Math.max(0, Math.min(100, Math.round(speechVolume)))
      : 100,
    showNotifications: input.showNotifications !== false,
    lagWarningThresholdSeconds: LAG_WARNING_THRESHOLDS_SECONDS.includes(lagWarningThreshold)
      ? lagWarningThreshold
      : 1
  };
}

