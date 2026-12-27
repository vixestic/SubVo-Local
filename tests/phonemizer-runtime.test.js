import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { remapPiperVowelClusters } from "../src/shared/piper-phoneme-ids.js";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../vendor/piper");
const require = createRequire(import.meta.url);

test("bundled source-built Piper phonemizes Russian, Ukrainian and English", async () => {
  const file = path.join(dir, "piper_phonemize.js");
  const sandbox = vm.createContext({ Buffer, console, process, require, __dirname: dir,
    __filename: file, TextDecoder, TextEncoder, URL, setTimeout, clearTimeout });
  vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  const module = await sandbox.createPiperPhonemize({
    noInitialRun: true, wasmBinary: fs.readFileSync(path.join(dir, "piper_phonemize.wasm")),
    locateFile: (name) => path.join(dir, name)
  });
  for (const [voice, text] of [["ru", "Привет, мир."], ["uk", "Привіт, світе!"]]) {
    const result = JSON.parse(module.ccall("subvo_phonemize", "string", ["string", "string"], [text, voice]));
    assert.equal(result.error, undefined);
    assert.ok(result.phoneme_ids.length > 0);
    assert.ok(result.phoneme_ids.every(Number.isInteger));
    assert.equal(result.missing.length, 0);
  }

  const englishExamples = [
    ["en", "Hello, world!"],
    ["en-us", "Today is June 26, 2026."],
    ["en-us", "I have 1,000 books and 21 maps."]
  ];
  for (const [voice, text] of englishExamples) {
    const result = JSON.parse(module.ccall("subvo_phonemize", "string", ["string", "string"], [text, voice]));
    assert.equal(result.error, undefined, `${voice} should phonemize ${text}`);
    assert.ok(result.phonemes.length > 0);
    assert.ok(result.phoneme_ids.length > 0);
    assert.equal(result.missing.length, 0, `${voice} should map every phoneme for ${text}`);
    assert.ok(result.phoneme_ids.every(Number.isInteger));
  }

  const joe = JSON.parse(await readFile(path.resolve("assets/model/en_US-joe-medium.onnx.json"), "utf8"));
  const clusterResult = JSON.parse(module.ccall("subvo_phonemize", "string", ["string", "string"], ["my cow toy day no", "en-us"]));
  const mapped = remapPiperVowelClusters({
    ids: clusterResult.phoneme_ids,
    phonemes: clusterResult.phonemes,
    phonemeIdMap: joe.phoneme_id_map,
    vowelClusters: joe.vowel_clusters
  });
  assert.deepEqual(mapped, [
    1,0,25,0,161,0,3,0,23,0,120,0,162,0,3,0,32,0,120,0,163,0,3,0,
    17,0,120,0,164,0,3,0,26,0,120,0,165,0,2
  ]);

  const separateSentences = remapPiperVowelClusters({
    ids: [1,0,14,0,2,1,0,74,0,2],
    phonemes: [97,618],
    phonemeIdMap: joe.phoneme_id_map,
    vowelClusters: joe.vowel_clusters
  });
  assert.deepEqual(separateSentences, [
    1,0,...joe.phoneme_id_map.a,0,2,
    1,0,...joe.phoneme_id_map["ɪ"],0,2
  ]);
});
