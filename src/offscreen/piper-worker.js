/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { message as uiMessage, messageKey } from "../shared/ui-message.js";
import { textToPiperIds } from "../shared/piper-text.js";
import { remapPiperVowelClusters } from "../shared/piper-phoneme-ids.js";
import { normalizePiperLengthScale, VOICE_MODELS } from "../shared/protocol.js";

importScripts(
  new URL("../vendor/ort/ort.min.js", self.location.href).href
);

const MAX_AUDIO_BYTES = 8 * 1024 * 1024;

let enginePromise = null;
let engine = null;
let currentGeneration = 0;
let selectedModel = null;
let disposed = false;

function send(type, payload = {}, transfer = []) {
  self.postMessage({ type, ...payload }, transfer);
}

function hex(bytes) {
  return [...new Uint8Array(bytes)]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

function validateModelDescriptor(value) {
  const expected = VOICE_MODELS[value?.id];
  if (
    !value ||
    !expected ||
    value.fileName !== expected.fileName ||
    value.configFile !== expected.configFile ||
    value.sizeBytes !== expected.sizeBytes ||
    value.sha256 !== expected.sha256
  ) {
    throw new Error(uiMessage("m297"));
  }
  return expected;
}

async function readModel() {
  if (!selectedModel) throw new Error(uiMessage("m298"));
  const root = await navigator.storage.getDirectory();
  const directory = await root.getDirectoryHandle("piper", { create: true });
  const handle = await directory.getFileHandle(selectedModel.fileName);
  const file = await handle.getFile();
  if (file.size !== selectedModel.sizeBytes) throw new Error(uiMessage("m299"));
  const bytes = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  if (hex(digest) !== selectedModel.sha256) {
    throw new Error(uiMessage("m300"));
  }
  const configUrl = new URL("../assets/model/" + selectedModel.configFile, self.location.href);
  const response = await fetch(configUrl);
  if (!response.ok) throw new Error(uiMessage("m301"));
  const configBytes = await response.arrayBuffer();
  if (selectedModel.configSha256 && hex(await crypto.subtle.digest("SHA-256", configBytes)) !== selectedModel.configSha256) {
    throw new Error(uiMessage("m302"));
  }
  const config = JSON.parse(new TextDecoder().decode(configBytes));
  if (
    config?.audio?.sample_rate !== selectedModel.sampleRate ||
    config?.phoneme_type !== (selectedModel.phonemeType ?? "espeak") ||
    (config.phoneme_type === "espeak" && config.espeak?.voice !== (selectedModel.espeakVoice ?? "ru")) ||
    (selectedModel.speakerName && config.speaker_id_map?.[selectedModel.speakerName] !== selectedModel.speakerId) ||
    !config?.phoneme_id_map
  ) {
    throw new Error(uiMessage("m303"));
  }
  return { bytes, config };
}

async function loadEngine() {
  if (engine) return engine;
  if (enginePromise) return enginePromise;
  enginePromise = (async () => {
    const ort = self.ort;
    if (!ort?.InferenceSession || !ort?.env?.wasm) {
      throw new Error(uiMessage("m304"));
    }
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = new URL("../vendor/ort/", self.location.href).href;
    const { bytes, config } = await readModel();
    const session = await ort.InferenceSession.create(bytes, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all"
    });
    new Uint8Array(bytes).fill(0);
    engine = { ort, config, session };
    return engine;
  })();
  try {
    return await enginePromise;
  } catch (error) {
    enginePromise = null;
    throw error;
  }
}

async function phonemize(text, voice, config) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./phonemizer-worker.js", self.location.href), {
      name: "SubVo Piper phonemizer"
    });
    const finish = () => {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };
    worker.onmessage = (event) => {
      finish();
      if (event.data?.type === "PHONEMES" && Array.isArray(event.data.ids)) {
        try {
          resolve(config.vowel_clusters?.length
            ? remapPiperVowelClusters({
              ids: event.data.ids,
              phonemes: event.data.phonemes,
              phonemeIdMap: config.phoneme_id_map,
              vowelClusters: config.vowel_clusters
            })
            : event.data.ids);
        } catch (error) {
          reject(error);
        }
      } else {
        reject(new Error(String(event.data?.message ?? uiMessage("m305"))));
      }
    };
    worker.onerror = (event) => {
      finish();
      reject(new Error(event.message || uiMessage("m306")));
    };
    worker.postMessage({ text, voice });
  });
}

async function runAtLengthScale(ort, session, config, ids, speakerId, requestedLengthScale) {
  const feeds = {
    input: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
    input_lengths: new ort.Tensor("int64", BigInt64Array.of(BigInt(ids.length)), [1]),
    scales: new ort.Tensor(
      "float32",
      [
        config.inference.noise_scale,
        normalizePiperLengthScale(requestedLengthScale, config.inference.length_scale),
        config.inference.noise_w
      ],
      [3]
    )
  };
  if (Object.keys(config.speaker_id_map ?? {}).length) {
    feeds.sid = new ort.Tensor("int64", BigInt64Array.of(BigInt(speakerId)), [1]);
  }
  const result = await session.run(feeds);
  return result?.output?.data;
}

async function synthesize(message) {
  const { sessionId, generation, cue } = message;
  if (generation !== currentGeneration) return;
  try {
    const { ort, config, session } = await loadEngine();
    if (disposed || generation !== currentGeneration) return;
    const ids = config.phoneme_type === "text"
      ? textToPiperIds(cue.text, config.phoneme_id_map)
      : await phonemize(cue.text, selectedModel.espeakVoice ?? config.espeak.voice, config);
    if (disposed || generation !== currentGeneration) return;
    const speakerId = Number(selectedModel.speakerId ?? Object.values(config.speaker_id_map ?? {})[0] ?? 0);
    const lengthScale = normalizePiperLengthScale(cue.lengthScale, config.inference.length_scale);
    const synthesizedAudio = await runAtLengthScale(ort, session, config, ids, speakerId, lengthScale);
    if (disposed || generation !== currentGeneration) return;
    if (!(synthesizedAudio instanceof Float32Array) || synthesizedAudio.length === 0) {
      throw new Error(uiMessage("m307"));
    }
    if (synthesizedAudio.byteLength > MAX_AUDIO_BYTES) {
      synthesizedAudio.fill(0);
      throw new Error(uiMessage("m308"));
    }
    if (disposed || generation !== currentGeneration) {
      synthesizedAudio.fill(0);
      return;
    }
    const pcm = new Float32Array(synthesizedAudio);
    synthesizedAudio.fill(0);
    send(
      "PCM",
      {
        sessionId,
        generation,
        voiceId: selectedModel?.id,
        cue: {
          id: cue.id,
          start: cue.start,
          end: cue.end,
          lengthScale,
          speaker: cue.speaker,
          timingEstimated: cue.timingEstimated
        },
        sampleRate: config.audio.sample_rate,
        pcm: pcm.buffer
      },
      [pcm.buffer]
    );
  } catch (error) {
    if (!disposed && generation === currentGeneration) {
      send("ERROR", {
        sessionId,
        generation,
        voiceId: selectedModel?.id,
        cueId: cue?.id ?? "",
        message: error instanceof Error ? error.message : uiMessage("m291")
      });
    }
  }
}

self.addEventListener("message", (event) => {
  const message = event.data;
  if (!message || typeof message !== "object") return;
  if (message.type === "INIT") {
    currentGeneration = Number(message.generation) || 0;
    try {
      selectedModel = validateModelDescriptor(message.model);
    } catch (error) {
      send("ERROR", {
        generation: currentGeneration,
        message: error instanceof Error ? error.message : uiMessage("m310")
      });
      return;
    }
    loadEngine()
      .then(() => send("READY", { generation: currentGeneration }))
      .catch((error) =>
        send("ERROR", {
          generation: currentGeneration,
          message: error instanceof Error ? error.message : uiMessage("m311")
        })
      );
    return;
  }
  if (message.type === "CANCEL") {
    currentGeneration = Number(message.generation) || currentGeneration + 1;
    return;
  }
  if (message.type === "SYNTHESIZE") {
    synthesize(message);
  }
});

self.addEventListener("close", () => {
  disposed = true;
  engine?.session?.release?.();
});
