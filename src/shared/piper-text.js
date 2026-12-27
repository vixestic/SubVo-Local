/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { message as uiMessage, messageKey } from "./ui-message.js";
// Ukrainian TTS Medium uses text codepoints instead of eSpeak phonemes.
const SMALL = ["нуль","один","два","три","чотири","п’ять","шість","сім","вісім","дев’ять",
  "десять","одинадцять","дванадцять","тринадцять","чотирнадцять","п’ятнадцять",
  "шістнадцять","сімнадцять","вісімнадцять","дев’ятнадцять"];
const TENS = ["","","двадцять","тридцять","сорок","п’ятдесят","шістдесят","сімдесят","вісімдесят","дев’яносто"];
const HUNDREDS = ["","сто","двісті","триста","чотириста","п’ятсот","шістсот","сімсот","вісімсот","дев’ятсот"];
function group(n, feminine = false) {
  const out = [];
  if (n >= 100) { out.push(HUNDREDS[Math.floor(n / 100)]); n %= 100; }
  if (n >= 20) { out.push(TENS[Math.floor(n / 10)]); n %= 10; }
  if (n) out.push(feminine && n === 1 ? "одна" : feminine && n === 2 ? "дві" : SMALL[n]);
  return out.join(" ");
}
function plural(n, forms) {
  const last = n % 10, teen = n % 100;
  return forms[teen >= 11 && teen <= 14 ? 2 : last === 1 ? 0 : last >= 2 && last <= 4 ? 1 : 2];
}
function numberWords(digits) {
  if (digits.length > 9 || (digits.length > 1 && digits[0] === "0"))
    return [...digits].map(d => SMALL[Number(d)]).join(" ");
  let n = Number(digits);
  if (!n) return SMALL[0];
  const out = [];
  for (const [unit, forms, feminine] of [
    [1000000, ["мільйон","мільйони","мільйонів"], false],
    [1000, ["тисяча","тисячі","тисяч"], true]
  ]) {
    const count = Math.floor(n / unit);
    if (count) { out.push(group(count, feminine), plural(count, forms)); n %= unit; }
  }
  if (n) out.push(group(n));
  return out.join(" ");
}

// Spell unfamiliar Latin text letter by letter; keep this deliberately small.
const LATIN = ["ей","бі","сі","ді","і","еф","джі","ейч","ай","джей","кей","ел","ем",
  "ен","оу","пі","к’ю","ар","ес","ті","ю","ві","дабл-ю","екс","уай","зет"];
const ABBREVIATIONS = [
  [/(?<!\p{L})т\.\s*д\.(?!\p{L})/gu, "так далі"],
  [/(?<!\p{L})т\.\s*п\.(?!\p{L})/gu, "тому подібне"],
  [/(?<!\p{L})т\.\s*ін\.(?!\p{L})/gu, "таке інше"],
  [/(?<!\p{L})напр\.(?!\p{L})/gu, "наприклад"]
];
function expandUkrainianText(text) {
  let value = String(text ?? "").toLocaleLowerCase("uk-UA")
    .replace(/[’ʼ‘`＇]/gu, "'").replace(/[–−]/gu, "—")
    .replace(/ё/gu, "йо").replace(/ы/gu, "и").replace(/э/gu, "е").replace(/ъ/gu, "'");
  for (const [pattern, replacement] of ABBREVIATIONS) value = value.replace(pattern, replacement);
  value = value.replace(/(^|[^\p{L}\p{N}])[-—](?=\d)/gu, "$1мінус ")
    .replace(/(\d+)\s*\/\s*(\d+)/gu, (_, a, b) => numberWords(a) + " поділити на " + numberWords(b))
    .replace(/(\d+)[.,](\d+)/gu, (_, a, b) => numberWords(a) + " кома " + [...b].map(d => SMALL[Number(d)]).join(" "))
    .replace(/\d+/gu, numberWords)
    .replace(/[a-z]+/gu, word => " " + [...word].map(c => LATIN[c.charCodeAt(0) - 97]).join(" ") + " ")
    .replace(/[%+＝=&№@]/gu, c => " " + ({ "%":"відсотків", "+":"плюс", "=":"дорівнює", "＝":"дорівнює", "&":"і", "№":"номер", "@":"равлик" })[c] + " ")
    .replace(/\p{L}/gu, c => /[а-щьюяґєії]/u.test(c) ? c : " символ юнікоду " + numberWords(String(c.codePointAt(0))) + " ");
  return value.replace(/\s+/gu, " ").trim();
}

export function textToPiperIds(text, map) {
  if (!Array.isArray(map?.["^"]) || !Array.isArray(map?.["_"]) || !Array.isArray(map?.["$"]) || !Array.isArray(map?.[" "]))
    throw new Error(uiMessage("m341"));
  const normalized = expandUkrainianText(text).normalize("NFD");
  const ids = [...map["^"], ...map["_"]];
  let previousSpace = true;
  for (const char of normalized) {
    const mapped = map[char];
    if (Array.isArray(mapped)) {
      if (char === " " && previousSpace) continue;
      ids.push(...mapped, ...map["_"]);
      previousSpace = char === " ";
    } else if (!/\p{M}/u.test(char) && !previousSpace) {
      // Unmapped decoration separates words without joining them.
      ids.push(...map[" "], ...map["_"]);
      previousSpace = true;
    }
  }
  // An empty or decoration-only cue must not fail the synthesis worker.
  if (ids.length === map["^"].length + map["_"].length) ids.push(...map[" "], ...map["_"]);
  ids.push(...map["$"]);
  return ids;
}
