/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
importScripts(new URL("../vendor/piper/piper_phonemize.js", self.location.href).href);

const dataUrl = new URL("../vendor/piper/piper_phonemize.data", self.location.href).href;
const wasmUrl = new URL("../vendor/piper/piper_phonemize.wasm", self.location.href).href;

self.addEventListener("message", async (event) => {
  const text = typeof event.data?.text === "string" ? event.data.text.trim() : "";
  const voice = typeof event.data?.voice === "string" ? event.data.voice : "ru";
  if (!text || text.length > 400) {
    self.postMessage({ type: "ERROR", message: "Пустая или слишком длинная фраза для фонемизатора." });
    return;
  }

  let output = "";
  const errors = [];
  try {
    const module = await self.createPiperPhonemize({
      noInitialRun: true,
      locateFile(path) {
        if (path.endsWith(".wasm")) return wasmUrl;
        if (path.endsWith(".data")) return dataUrl;
        return path;
      },
      print(line) {
        const value = String(line).trim();
        if (value) output = value;
      },
      printErr(line) {
        errors.push(String(line).slice(0, 300));
      }
    });
    output = module.ccall("subvo_phonemize", "string", ["string", "string"], [text, voice]);
    if (!output) {
      throw new Error(errors[0] || "Фонемизатор не вернул текстовый результат.");
    }
    const result = JSON.parse(output);
    if (result.error) throw new Error(result.error);
    const ids = result.phoneme_ids;
    if (!Array.isArray(ids) || !ids.length || ids.some((value) => !Number.isInteger(value))) {
      throw new Error(errors[0] || "Фонемизатор не вернул корректные идентификаторы звуков.");
    }
    self.postMessage({ type: "PHONEMES", ids });
  } catch (error) {
    self.postMessage({
      type: "ERROR",
      message: String(error?.message ?? errors[0] ?? "Ошибка русского фонемизатора.").slice(0, 360)
    });
  }
});
