/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import vm from "node:vm";

const workerSource = (await build({ entryPoints: ["src/offscreen/phonemizer-worker.js"], bundle: true, write: false, format: "iife" })).outputFiles[0].text;

async function runWorker(factory, data = { text: "Привет.", voice: "ru" }) {
  let listener;
  let result;
  const self = {
    location: { href: "https://extension.invalid/workers/phonemizer-worker.js" },
    createPiperPhonemize: factory,
    addEventListener: (_, fn) => { listener = fn; },
    postMessage: (message) => { result = message; }
  };
  vm.runInNewContext(workerSource, { self, URL, importScripts() {} });
  await listener({ data });
  return result;
}

test("phonemizer uses the experimental C ABI when present", async () => {
  let args;
  const result = await runWorker(async () => ({
    _subvo_phonemize() {},
    ccall(...values) { args = values; return '{"phoneme_ids":[1,0,2],"phonemes":[97]}'; }
  }));
  assert.equal(result.type, "PHONEMES");
  assert.equal(JSON.stringify(result.ids), "[1,0,2]");
  assert.equal(JSON.stringify(result.phonemes), "[97]");
  assert.equal(JSON.stringify(args), '["subvo_phonemize","string",["string","string"],["Привет.","ru"]]');
});

test("experimental errors are reported to the caller", async () => {
  const result = await runWorker(async () => ({
    _subvo_phonemize() {},
    ccall() { return '{"error":"eSpeak initialization failed"}'; }
  }));
  assert.equal(result.type, "ERROR");
  assert.match(result.message, /initialization failed/);
});
