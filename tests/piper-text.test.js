import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { textToPiperIds } from "../src/shared/piper-text.js";
import { VOICE_MODELS } from "../src/shared/protocol.js";

const config = JSON.parse(await readFile(new URL("../assets/model/uk_UA-ukrainian_tts-medium.onnx.json", import.meta.url)));
test("text model folds and decomposes Ukrainian letters and expands numbers", () => {
  const map = config.phoneme_id_map;
  assert.deepEqual(textToPiperIds("Ї", map), [...map["^"], ...map["_"], ...map["і"], ...map["_"], ...map["̈"], ...map["_"], ...map["$"]]);
  assert.deepEqual(textToPiperIds("2026", map), textToPiperIds("дві тисячі двадцять шість", map));
  assert.deepEqual(textToPiperIds("П’ять", map), textToPiperIds("п'ять", map));
  assert.ok(textToPiperIds("!!!", map).length > 0);
  assert.throws(() => textToPiperIds("тест", {}));
});
test("Ukrainian speakers have distinct local model files", () => {
  const models = ["lada", "mykyta", "tetiana"].map(name => VOICE_MODELS["uk_UA-ukrainian_tts-medium-" + name]);
  assert.equal(new Set(models.map(model => model.fileName)).size, 3);
  assert.equal(new Set(models.map(model => model.sha256)).size, 1);
});

test("Ukrainian text handles letters, numbers, fractions, abbreviations and mixed scripts", () => {
  const map = config.phoneme_id_map;
  const ids = text => textToPiperIds(text, map);
  for (const [input, expected] of [
    ["ґ є і ї й", "Ґ Є І Ї Й"], ["п’ять", "пʼять"], ["п‘ять", "п'ять"],
    ["0", "нуль"], ["21", "двадцять один"], ["1000", "одна тисяча"],
    ["2026", "дві тисячі двадцять шість"], ["3,14", "три кома один чотири"],
    ["3.14", "три кома один чотири"], ["1/2", "один поділити на два"],
    ["т. д.", "так далі"], ["напр.", "наприклад"], ["AI", "ей ай"]
  ]) assert.deepEqual(ids(input), ids(expected), input);
  for (const text of ["будь-який — текст", "Привіт world!", "🙂", "", "  ", "漢字", "Привіт🙂світе"]) {
    assert.ok(ids(text).every(Number.isInteger), text);
  }
  assert.notDeepEqual(ids("Привіт world!"), ids("Привіт!"));
  assert.notDeepEqual(ids("漢字"), ids(""));
});
