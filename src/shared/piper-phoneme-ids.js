/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { message as uiMessage, messageKey } from "./ui-message.js";
const BOS = 1;
const EOS = 2;
const PAD = 0;

function sentencePhoneCounts(ids) {
  const counts = [];
  let cursor = 0;
  while (cursor < ids.length) {
    if (ids[cursor] !== BOS || ids[cursor + 1] !== PAD) {
      throw new Error(uiMessage("m333"));
    }
    cursor += 2;
    let count = 0;
    while (cursor < ids.length && ids[cursor] !== EOS) {
      if (ids[cursor] === PAD || ids[cursor + 1] !== PAD) {
        throw new Error(uiMessage("m334"));
      }
      count += 1;
      cursor += 2;
    }
    if (cursor >= ids.length) throw new Error(uiMessage("m335"));
    counts.push(count);
    cursor += 1;
  }
  return counts;
}

function mappedIds(map, phoneme) {
  const ids = map?.[phoneme];
  if (!Array.isArray(ids) || !ids.length || ids.some((id) => !Number.isInteger(id) || id < 0)) {
    throw new Error(uiMessage("m336", {p0: phoneme}));
  }
  return ids;
}

/** Remap eSpeak phones to a model's Piper map, merging configured clusters. */
export function remapPiperVowelClusters({ ids, phonemes, phonemeIdMap, vowelClusters }) {
  if (!Array.isArray(ids) || !ids.length || ids.some((id) => !Number.isInteger(id) || id < 0)) {
    throw new Error(uiMessage("m337"));
  }
  if (!Array.isArray(phonemes) || !phonemes.every((value) => Number.isInteger(value) && value >= 0 && value <= 0x10ffff)) {
    throw new Error(uiMessage("m338"));
  }
  if (!phonemeIdMap || typeof phonemeIdMap !== "object" || !Array.isArray(vowelClusters)) {
    throw new Error(uiMessage("m339"));
  }

  const counts = sentencePhoneCounts(ids);
  if (counts.reduce((sum, count) => sum + count, 0) !== phonemes.length) {
    throw new Error(uiMessage("m340"));
  }

  const clusters = vowelClusters
    .map((parts) => Array.isArray(parts) ? parts.map(String) : [])
    .filter((parts) => parts.length > 1 && parts.every(Boolean))
    .sort((left, right) => right.length - left.length);
  const phones = phonemes.map((point) => String.fromCodePoint(point));
  const result = [];
  let phoneCursor = 0;

  for (const count of counts) {
    result.push(BOS, PAD);
    const end = phoneCursor + count;
    while (phoneCursor < end) {
      const cluster = clusters.find((parts) => phoneCursor + parts.length <= end && parts.every((part, offset) => phones[phoneCursor + offset] === part));
      const token = cluster ? cluster.join("") : phones[phoneCursor];
      result.push(...mappedIds(phonemeIdMap, token), PAD);
      phoneCursor += cluster?.length ?? 1;
    }
    result.push(EOS);
  }
  return result;
}
