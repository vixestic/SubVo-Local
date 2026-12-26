import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../vendor/piper");
const require = createRequire(import.meta.url);

test("bundled source-built Piper phonemizes Russian and Ukrainian", async () => {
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
});
