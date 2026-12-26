/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSpeechCues } from "../src/parser/subtitle-normalization.js";
import { speechWeight, distributeTime } from "../src/parser/normalization-timing.js";
import { normalizeSettings, LIMITS } from "../src/shared/protocol.js";
import { parseCaptions } from "../src/parser/captions.js";
import { parseSubtitleFile } from "../src/parser/subtitle-file.js";
import { countWords, segmentCues } from "../src/parser/segmenter.js";
import { prepareSpeechText } from "../src/sync/speech-text.js";
import { prepareTrackSpeech, resumeSpeech } from "../src/content/speech-track.js";

const cue = (start, end, text) => ({ start, end, text });
const texts = parts => parts.map(part => part.text);
const times = parts => parts.map(part => [part.start, part.end]);
const normalized = (...cues) => normalizeSpeechCues(cues);
const enabled = normalizeSettings({ normalizeSubtitles: true });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, String(a) + " != " + b);

test("normalization defaults on and preserves an explicit choice", () => {
  assert.equal(normalizeSettings().normalizeSubtitles, true);
  assert.equal(normalizeSettings({ normalizeSubtitles: "false" }).normalizeSubtitles, true);
  assert.equal(normalizeSettings(JSON.parse(JSON.stringify({ normalizeSubtitles: false }))).normalizeSubtitles, false);
  assert.equal(normalizeSettings(JSON.parse(JSON.stringify(enabled))).normalizeSubtitles, true);
  const cues = [cue(1, 3, "Первое. Второе [шум]"), cue(3, 4, "продолжение."), cue(5, 6, "!")];
  const phrases = segmentCues(cues);
  const original = structuredClone(phrases);
  assert.deepEqual(prepareTrackSpeech(cues, phrases, normalizeSettings({ normalizeSubtitles: false })), phrases.slice(0, 3)
    .map(part => ({ ...part, text: prepareSpeechText(part) })));
  assert.equal(prepareTrackSpeech(cues, phrases, enabled).length, 2);
  assert.deepEqual(phrases, original);
});

test("letters and digits weigh one, a separator weighs half, only cumulative boundaries are rounded", () => {
  assert.equal(speechWeight(", молодой господин."), 16);
  assert.equal(speechWeight(" Куда указывает твой меч, туда"), 26.5);
  assert.equal(speechWeight("А 42! — «ёж». (я)"), 7.5);
  assert.equal(speechWeight("4.56, 3,14"), 6.5);
  assert.equal(speechWeight("а    \n 42?!"), 3.5);
  assert.equal(speechWeight("   !!!… ★"), 0);
  const parts = normalized(cue(3790.8, 3792.1, ", молодой господин. Куда указывает твой меч, туда"));
  assert.deepEqual(times(parts), [[3790.8, 3791.289], [3791.289, 3792.1]]);
  assert.deepEqual(times(normalized(cue(10, 14, "Я всё понял. Почему"))), [[10, 12.424], [12.424, 14]]);
  assert.deepEqual(times(normalized(cue(1, 2, "Я! И? Ну."))), [[1, 1.2], [1.2, 1.5], [1.5, 2]]);
  assert.ok(parts.every(part => part.timingEstimated));
  const boundaries = distributeTime(3.1, 4.4, [17, 29, 2, 6, 150, 11, 21]);
  assert.equal(boundaries[0], 3.1);
  assert.equal(boundaries.at(-1), 4.4);
  assert.equal(boundaries.slice(1).reduce((n, b, i) => n + Math.round((b - boundaries[i]) * 1000), 0), 1300);
  assert.deepEqual(distributeTime(0, 1, [0, 0]), []);
  const tiny = normalized(cue(0, 0.001, "Да! Нет! Может быть."));
  assert.equal(tiny.length, 3);
  assert.ok(tiny.every(part => part.start < part.end));
  assert.equal(tiny.at(-1).end, 0.001);
});

test("tags, music symbols, omissions and punctuation receive no independent time", () => {
  const source = [cue(0, 1, "<i>Да</i> [шум. Громко!] (эхо). Я!"), cue(1, 2, "[шум]"), cue(2, 3, "♪ ★")];
  const parts = normalizeSpeechCues(source);
  assert.deepEqual(texts(parts), ["Да.", "Я!"]);
  assert.deepEqual(times(parts), [[0, 0.571], [0.571, 1]]);
  const round = normalizeSpeechCues(source, { omitRoundBrackets: false });
  assert.equal(round[0].text, "Да (эхо).");
  assert.equal(round[0].end, 0.786);
  const square = normalizeSpeechCues(source, { omitSquareBrackets: false });
  assert.ok(square[0].text.includes("[шум."));
  assert.equal(square.at(-1).text, "[шум]");
  assert.deepEqual(normalized(cue(1, 2, "?! ★"), cue(2, 3, "(нет речи)")), []);
});

test("JSON3 offsets take priority, including partially timed blocks, with safe invalid-offset fallback", () => {
  const input = JSON.stringify({ events: [{ tStartMs: 1000, dDurationMs: 3000, segs: [
    { utf8: "Первое. ", tOffsetMs: 0 }, { utf8: "Второе! ", tOffsetMs: 750 }, { utf8: "Последнее.", tOffsetMs: 1000 }
  ] }] });
  const parsed = parseCaptions(input, "json3");
  const parts = normalizeSpeechCues(parsed);
  assert.deepEqual(times(parts), [[1, 1.75], [1.75, 2], [2, 4]]);
  assert.ok(parts.every(part => !part.timingEstimated));
  parsed[0].sourceSegments[1].offset = 0;
  const partial = normalizeSpeechCues(parsed);
  assert.ok(partial[0].timingEstimated && partial[1].timingEstimated);
  assert.equal(partial[2].start, 2);
  parsed[0].sourceSegments[2].offset = 15;
  assert.ok(normalizeSpeechCues(parsed).every(part => part.start < part.end && part.end <= 4));
});

test("JSON3 punctuation and whitespace tokens are retained only in the normalization input", () => {
  const input = JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 2500,
    segs: ["Да", ",", " ", "мой", " ", "господин."].map(utf8 => ({ utf8 })) }] });
  const cues = parseCaptions(input, "json3");
  assert.equal(cues[0].text, "Дамойгосподин.");
  assert.deepEqual(texts(normalizeSpeechCues(cues)), ["Да, мой господин."]);
  assert.equal(segmentCues(cues)[0].text, cues[0].text);
});

test("no false boundaries in decimals, versions, initials, spaced abbreviations and years", () => {
  const sentences = ["Числа 4.56, 3.14, 3,14, 1.2.3 и т.д. внутри.", "В.И. Ленин и т. д. т.е. так.", "А. С. Пушкин.",
    "А.С.Пушкин читает.", "В 2025 г. мы поехали.", "Это было в 2025 г.", "Дальше и т.д.", "Затем «разве?!»", "(Правда!?)", "Да!!!", "Ну...", "Всё…"];
  const parts = normalizeSpeechCues([cue(0, 10, sentences.join(" "))], { omitRoundBrackets: false });
  assert.deepEqual(texts(parts), sentences);
});

test("ordinary multi-word joins include the short gaps and share the weighted cut", () => {
  const result = normalized(cue(3788, 3790.7, "Жизнь Цинсюэ была спасена вами"),
    cue(3790.8, 3792.1, ", молодой господин. Куда указывает твой меч, туда"),
    cue(3792.2, 3794, "следует и сердце Цинсюэ."));
  assert.deepEqual(texts(result), ["Жизнь Цинсюэ была спасена вами, молодой господин.", "Куда указывает твой меч, туда следует и сердце Цинсюэ."]);
  assert.deepEqual(times(result), [[3788, 3791.289], [3791.289, 3794]]);
  assert.deepEqual(result.map(p => [p.sourceStart.block, p.sourceEnd.block]), [[0, 1], [1, 2]]);
});

test("forward and backward transfers move exactly 300ms and preserve 100ms pause", () => {
  const forwards = normalized(cue(9, 9.95, "Здорово! Мы"), cue(10.05, 11, "уже здесь."));
  const backwards = normalized(cue(9, 10, "Обсудим"), cue(10.1, 11.05, "это! Привет"));
  // The leading separator belongs to the second sentence.
  assert.deepEqual(times(forwards), [[9, 9.7], [9.8, 11]]);
  close(forwards[1].start - forwards[0].end, 0.1);
  assert.deepEqual(times(backwards), [[9, 10.3], [10.4, 11.05]]);
  assert.deepEqual(texts(backwards), ["Обсудим это!", "Привет"]);
});

test("one-word tails and letters move across pauses only with continuation evidence", () => {
  const parts = normalized(cue(62.5, 64.066, "200 коней Речного Короля прямо здесь! И"), cue(64.066, 64.866, "вы все еще жалуетесь?"));
  assert.deepEqual(texts(parts), ["200 коней Речного Короля прямо здесь!", "И вы все еще жалуетесь?"]);
  assert.equal(parts[0].end, parts[1].start);
  for (const [tail, next] of [["И", "вы ещё жалуетесь?"], ["Я", "верну деньги."], ["Вам", "стоит знать."],
    ["Ваше,", "как я понимаю."], ["1027", "монет."], ["У", "этого господина."]]) {
    const moved = normalized(cue(1, 3, "Готово. " + tail), cue(24, 26, next));
    assert.deepEqual(texts(moved), ["Готово.", tail + " " + next]);
    close(moved[1].start - moved[0].end, 21);
  }
  assert.deepEqual(texts(normalized(cue(1, 3, "Готово. Я"), cue(8, 10, "Иди домой!"))), ["Готово.", "Я", "Иди домой!"]);
  assert.deepEqual(texts(normalized(cue(1, 3, "Готово. У"), cue(8, 10, "просто слова."), cue(20, 21, "этого человека."))),
    ["Готово.", "У", "просто слова.", "этого человека."]);
});

test("a closing word can move back across a long pause, an independent sentence cannot", () => {
  const source = [cue(186.933, 188.133, "недоразумение, давай обсудим"), cue(193.333, 195.866, "это! Иди к черту")];
  const result = normalizeSpeechCues(source);
  assert.deepEqual(texts(result), ["недоразумение, давай обсудим это!", "Иди к черту"]);
  close(result[1].start - result[0].end, 5.2);
  assert.equal(result[0].end, 188.696);
  assert.deepEqual(texts(normalized(source[0], cue(193.333, 195.866, "Иди домой! Иди к черту"))),
    [source[0].text, "Иди домой!", "Иди к черту"]);
});

test("leading and isolated marks have no duration, preserve combinations and do not double stops", () => {
  const source = [cue(139.666, 142.533, "Ты смеешь убегать? Я обожаю охоту"), cue(142.533, 149.833, "! Отпустите меня!")];
  const result = normalizeSpeechCues(source);
  assert.deepEqual(texts(result), ["Ты смеешь убегать?", "Я обожаю охоту!", "Отпустите меня!"]);
  assert.equal(result[1].end, 142.533);
  assert.equal(result[2].start, 142.533);
  const detached = normalized(cue(1, 2, "Слышишь"), cue(20, 21, "★ ?! ♪"), cue(22, 24, "!"));
  assert.deepEqual(texts(detached), ["Слышишь?!"]);
  assert.deepEqual(times(detached), [[1, 2]]);
  assert.deepEqual(texts(normalized(cue(1, 2, "Что?"), cue(2, 4, "! Подожди."), cue(6, 7, "."))), ["Что?!", "Подожди."]);
});

test("ordinary gaps use original edges, not a shifted tail or a large negative gap", () => {
  const previous = cue(1, 2, "Я хочу");
  assert.deepEqual(texts(normalized(previous, cue(2.30, 3, "жить долго."))), ["Я хочу жить долго."]);
  for (const next of [cue(2.301, 3, "жить долго."), cue(2, 3, "Новая мысль."), cue(1.5, 3, "жить долго."),
    cue(1.95, 3, "хочу жить."), cue(1.95, 1.99, "жить долго."), cue(2, 3, "— другая реплика.")]) {
    assert.deepEqual(texts(normalized(previous, next)), [previous.text, next.text]);
  }
  assert.deepEqual(texts(normalized(previous, cue(1.96, 3, "жить долго."))), ["Я хочу жить долго."]);
  const chain = normalized(cue(1, 2, "Начало. И"), cue(5, 6, "он снова"), cue(6.31, 7, "взял книгу."));
  assert.deepEqual(texts(chain), ["Начало.", "И он снова", "взял книгу."]);
});

test("multiple sentences, chained moves and punctuation retain word order exactly once", () => {
  const parts = normalized(cue(62.5, 66.066, "200 коней Речного Короля прямо здесь! И это не всё! есть ещё 3 партии. Я не хочу"),
    cue(66.066, 67.1, "умирать за это."));
  assert.deepEqual(texts(parts), ["200 коней Речного Короля прямо здесь!", "И это не всё!", "есть ещё 3 партии.", "Я не хочу умирать за это."]);
  const chain = normalized(cue(0, 1, "Раз. Я"), cue(4, 5, "верну деньги. И"), cue(6, 7, "мы обсудим"), cue(12, 13, "это! Дальше."));
  assert.deepEqual(texts(chain), ["Раз.", "Я верну деньги.", "И мы обсудим это!", "Дальше."]);
  for (const track of [parts, chain]) {
    assert.ok(track.every((part, i) => part.end > part.start && (!i || part.start >= track[i - 1].end)));
  }
  const bounded = normalizeSpeechCues([cue(-1, 1, "Добрый"), cue(1, 3, "вечер.")], {}, 1.8);
  assert.deepEqual(times(bounded), [[0, 1.8]]);
});

test("length cuts come last, obey character and word limits, and preserve distinct times", () => {
  for (const token of ["да", "длинноеслово"]) {
    const words = Array.from({ length: 185 }, (_, i) => token + i);
    const cues = [cue(0, 5, words.slice(0, 33).join(" ")), cue(5.1, 17, words.slice(33).join(" ") + ".")];
    const result = normalizeSpeechCues(cues);
    assert.ok(result.length > 2);
    assert.equal(texts(result).join(" "), words.join(" ") + ".");
    assert.equal(result[0].start, 0);
    assert.equal(result.at(-1).end, 17);
    for (const [index, phrase] of result.entries()) {
      assert.ok(phrase.text.length <= LIMITS.phraseChars && countWords(phrase.text) <= LIMITS.phraseWords);
      assert.ok(phrase.end > phrase.start && (index === 0 || phrase.start >= result[index - 1].end));
    }
    assert.equal(new Set(result.map(part => part.id)).size, result.length);
  }
  const word = "я".repeat(321);
  assert.deepEqual(texts(normalized(cue(1, 2, word + " конец."))), [word, "конец."]);
});

test("SRT and VTT remain intact including markup and newlines in the source", () => {
  for (const extension of ["srt", "vtt"]) {
    const text = (extension === "vtt" ? "WEBVTT\n\n" : "") +
      "1\n00:00:01,000 --> 00:00:02,000\n<i>Я</i> [шум]\nхочу\n\n2\n00:00:02,100 --> 00:00:03,000\nжить.";
    const track = parseSubtitleFile({ text: extension === "vtt" ? text.replaceAll(",", ".") : text, filename: "example." + extension });
    const original = structuredClone(track);
    const result = normalizeSpeechCues(track.cues);
    assert.deepEqual(texts(result), ["Я хочу жить."]);
    assert.deepEqual(track, original);
    assert.equal(track.sourceCues[0].rawText, "<i>Я</i> [шум]\nхочу");
  }
});

test("a completed prefix stays silent after merging or splitting the phrase", () => {
  const cues = [cue(1, 2, "Я верну"), cue(2.1, 3, "твои деньги."), cue(4, 5, "Стой.")];
  const old = prepareTrackSpeech(cues, segmentCues(cues), normalizeSettings({ normalizeSubtitles: false }));
  const merged = normalizeSpeechCues(cues);
  const resume = resumeSpeech(merged, 1.7, old[0].sourceEnd, cues, enabled);
  assert.equal(resume.index, 0);
  assert.equal(resume.partial.text, "твои деньги.");
  assert.equal(resumeSpeech(old, 2.4, merged[0].sourceEnd, cues, normalizeSettings()).index, 2);
  assert.equal(resumeSpeech(merged, 2.4, merged[0].sourceEnd, cues, enabled).index, 1);
});

test("a separated comma survives the parser only for speech, with no extra time or duplicated mark", () => {
  const source = parseCaptions("1\n00:00:01,000 --> 00:00:02,000\nПодождите\n\n2\n00:00:02,000 --> 00:00:02,100\n,\n\n3\n00:00:02,100 --> 00:00:03,000\n, господин.", "srt");
  assert.deepEqual(texts(segmentCues(source)), ["Подождите", ", господин."]);
  assert.deepEqual(texts(normalizeSpeechCues(source)), ["Подождите, господин."]);
  assert.deepEqual(texts(normalizeSpeechCues(source.slice(0, 1))), ["Подождите,"]);
});

test("long masked content does not cause length cuts and reliable cut offsets win", () => {
  const short = normalized(cue(0, 1, "Я [" + "слово ".repeat(100) + "] вернусь."));
  assert.deepEqual(texts(short), ["Я вернусь."]);
  const first = "слово ".repeat(35).trim() + ",";
  const last = "второе ".repeat(18).trim() + ".";
  const parts = normalized({ ...cue(10, 15, first + " " + last), sourceSegments: [
    { offset: 0, text: first }, { offset: 2, text: last }
  ] });
  assert.deepEqual(texts(parts), [first, last]);
  assert.deepEqual(times(parts), [[10, 12], [12, 15]]);
});

test("a large continuous track is split only after recovery, without dropping or repeating words", () => {
  const track = Array.from({ length: 30000 }, (_, i) => cue(i, i + 1, "слово" + i));
  const result = normalizeSpeechCues(track);
  assert.equal(result[0].start, 0);
  assert.equal(result.at(-1).end, 30000);
  assert.equal(texts(result).join(" "), texts(track).join(" "));
  assert.ok(result.every((p, i) => p.end > p.start && p.text.length <= 320 &&
    countWords(p.text) <= 44 && (!i || result[i - 1].end <= p.start)));
});

test("a single opening word can start in a separate cue or after a completed sentence", () => {
  const where = normalized(cue(26.133, 27.4, "Где"), cue(27.9, 28.381, "я нахожусь?"));
  assert.deepEqual(texts(where), ["Где я нахожусь?"]);
  assert.deepEqual(times(where), [[26.633, 28.381]]);
  const money = normalized(cue(644.933, 646.666, "Считай себя счастливчиком, малыш. Я"),
    cue(647.1, 648.433, "верну тебе деньги."));
  assert.deepEqual(texts(money), ["Считай себя счастливчиком, малыш.", "Я верну тебе деньги."]);
  assert.deepEqual(times(money), [[644.933, 646.582], [647.016, 648.433]]);
  for (const [done, word, next] of [
    ["Старый Шэнь прав.", "Моего", "брата здесь нет."],
    ["Я всё понял.", "Почему", "ты молчишь?"],
    ["Всё понятно!", "Молодой", "господин Лу, подождите!"],
    ["Она вернулась.", "Вчерашний", "дождь закончился."]
  ]) {
    const parts = normalized(cue(10, 14, done + " " + word), cue(30, 31, next));
    assert.deepEqual(texts(parts), [done, word + " " + next]);
    close(parts[1].start - parts[0].end, 16);
    assert.equal(parts[1].end, 31);
  }
});

test("a whole closing word or only its share moves back, including its punctuation", () => {
  const left = cue(10, 12, "Он быстро развернулся");
  for (const start of [12.2, 17]) {
    const whole = normalized(left, cue(start, start + 0.8, ", пошел."));
    assert.deepEqual(texts(whole), ["Он быстро развернулся, пошел."]);
    assert.deepEqual(times(whole), [[10, 12.8]]);
    const partial = normalized(left, cue(start, start + 0.8, ", пошел. Вам нужно сделать это."));
    assert.deepEqual(texts(partial), ["Он быстро развернулся, пошел.", "Вам нужно сделать это."]);
    assert.deepEqual(times(partial), [[10, 12.173], [start + 0.173, start + 0.8]]);
  }
  assert.deepEqual(texts(normalized(cue(1, 2, "Он ответил"), cue(8, 9, ", да."))), ["Он ответил, да."]);
  assert.deepEqual(texts(normalized(cue(1, 2, "Я помогу тянуть"), cue(5, 7, "телегу."))), ["Я помогу тянуть телегу."]);
});

test("two single-word halves form one sentence between independent timed neighbours", () => {
  const track = [cue(10, 12, "Привет василий. Хочу"), cue(12.5, 14.5, "уйти. Мне всё надоело"), cue(16, 17, "Пойдём домой.")];
  const result = normalizeSpeechCues(track);
  assert.deepEqual(texts(result), ["Привет василий.", "Хочу уйти.", "Мне всё надоело", "Пойдём домой."]);
  assert.deepEqual(times(result), [[10, 11.5], [11.5, 12.932], [12.932, 14.5], [16, 17]]);
  assert.deepEqual(result[1].sourceStart, { block: 0, offset: "Привет василий. ".length });
  assert.deepEqual(result[1].sourceEnd, { block: 1, offset: 5 });
  const long = normalized(track[0], cue(42.5, 44.5, track[1].text));
  assert.deepEqual(texts(long), texts(result).slice(0, 3));
  assert.deepEqual(times(long), [[10, 11.5], [42, 42.932], [42.932, 44.5]]);
});

test("multi-word tails are always split, then joined up to and including a 300ms gap", () => {
  for (const [gap, join] of [[0.1, true], [0.29, true], [0.30, true], [0.31, false]]) {
    const result = normalized(cue(1, 5, "Старый Шэнь прав. Моего младшего брата"), cue(5 + gap, 5.85 + gap, "здесь нет."));
    assert.deepEqual(texts(result), join
      ? ["Старый Шэнь прав.", "Моего младшего брата здесь нет."]
      : ["Старый Шэнь прав.", "Моего младшего брата", "здесь нет."]);
    assert.deepEqual(times(result), join
      ? [[1, 2.739], [2.739, 5.85 + gap]] : [[1, 2.739], [2.739, 5], [5 + gap, 5.85 + gap]]);
  }
});

test("both directions in one block preserve every word, the exact punctuation and local timing", () => {
  const track = [cue(1482.866, 1483.833, ". Молодой господин Лу"), cue(1485.033, 1486.333, ", подождите! Молодой"),
    cue(1488.1, 1488.9, "господин Лу"), cue(1488.9, 1490.533, ", ваше божественное оружие действительно невероятно мощное")];
  const result = normalizeSpeechCues(track);
  assert.deepEqual(texts(result), ["Молодой господин Лу, подождите!",
    "Молодой господин Лу, ваше божественное оружие действительно невероятно мощное"]);
  assert.deepEqual(times(result), [[1482.866, 1484.559], [1487.526, 1490.533]]);
  const chain = normalized(cue(1, 3, "Я всё понял. Хочу"), cue(4, 6, "уйти. Мне"), cue(8, 9, "нужно домой."));
  assert.deepEqual(texts(chain), ["Я всё понял.", "Хочу уйти.", "Мне нужно домой."]);
  assert.ok(chain.every((p, i) => p.end > p.start && (!i || p.start >= chain[i - 1].end)));
});

test("runs of terminal marks stay together even without whitespace before the next letter", () => {
  for (const suffix of ["!", "!!!", "???", "?!!", "!!??", "!!??..?!??.!?", "!!??..?!??ю.!?"]) {
    const expected = suffix.includes("ю") ? ["Он остановился, пошел!!??..?!??", "ю.!?"] : ["Он остановился, пошел" + suffix];
    for (const prefix of ["Он остановился", "Он остановился,"]) {
      const parts = normalized(cue(1, 2, prefix), cue(5, 6, ", пошел" + suffix));
      assert.deepEqual(texts(parts), expected);
    }
  }
  assert.deepEqual(texts(normalized(cue(1, 2, "Он ждал"), cue(3, 4, "!!!"), cue(5, 6, "Дальше."))), ["Он ждал!!!", "Дальше."]);
});

test("a detached opener belongs to the next sentence without changing its source offsets", () => {
  for (const [open, end] of [["«", "»"], ["(", ")"], ['"', '"'], ["*", "*"]]) {
    const parts = normalized(cue(1, 2, "Сказал. " + open), cue(4, 5, "Привет!" + end));
    assert.deepEqual(texts(parts), ["Сказал.", open + "Привет!" + end]);
    assert.deepEqual(times(parts), [[1, 2], [4, 5]]);
    assert.deepEqual(parts[1].sourceStart, { block: 1, offset: 0 });
  }
  const parts = normalized(cue(1, 2, "Стой!"), cue(3, 4, "[шум],"), cue(5, 6, "подожди!"));
  assert.deepEqual(texts(parts), ["Стой!", ", подожди!"]);
});

test("independent replies, ambiguous commands and earlier joins do not trigger a transfer", () => {
  for (const gap of [0.1, 3]) {
    for (const lines of [["Ты придёшь?", "Да.", "Я обязательно приду."], ["Я тебя услышал.", "Нет!", "Почему ты так решил?"],
      ["Он молчит", "нет!"]]) {
      assert.deepEqual(texts(normalizeSpeechCues(lines.map((s, i) => cue(i * (1 + gap), i * (1 + gap) + 1, s)))), lines);
    }
    assert.deepEqual(texts(normalized(cue(0, 1, "Я уже ухожу. Стой"), cue(1 + gap, 2 + gap, "там больше никого нет."))),
      ["Я уже ухожу.", "Стой", "там больше никого нет."]);
  }
  assert.deepEqual(texts(normalized(cue(0, 1, "В самом"), cue(1, 2, "начале"), cue(9, 10, "всё изменилось."))),
    ["В самом начале", "всё изменилось."]);
});

test("real segment offsets bound both halves and prevent a false short gap", () => {
  const parts = normalized(
    { ...cue(10, 12, "Привет василий. Хочу"), sourceSegments: [
      { text: "Привет василий. ", offset: 0 }, { text: "Хочу", offset: 1.3 }
    ] },
    { ...cue(12.5, 14.5, "уйти. Мне всё надоело"), sourceSegments: [
      { text: "уйти. ", offset: 0 }, { text: "Мне всё надоело", offset: 0.6 }
    ] });
  assert.deepEqual(times(parts), [[10, 11.3], [11.3, 13.1], [13.1, 14.5]]);
  assert.ok(parts.every(p => !p.timingEstimated));
  assert.deepEqual(times(normalized(cue(1, 2, "Хочу домой"), {
    ...cue(2, 4, "уже сегодня."), sourceSegments: [{ text: "уже сегодня.", offset: 0.5 }]
  })), [[1, 2], [2.5, 4]]);
});

test("contradictory overlapping blocks keep text order and stay within their local time range", () => {
  const result = normalized(cue(0, 1, "Начало."), cue(2, 8, "Длинное начало. Середина. Конец."),
    cue(2.5, 3, "Следующий блок."), cue(10, 11, "Дальше."));
  assert.deepEqual(texts(result), ["Начало.", "Длинное начало.", "Середина.", "Конец.", "Следующий блок.", "Дальше."]);
  assert.deepEqual([times(result)[0], times(result).at(-1)], [[0, 1], [10, 11]]);
  assert.equal(result[1].start, 2);
  assert.equal(result.at(-2).end, 8);
  assert.ok(result.every((p, i) => p.end > p.start && (!i || result[i - 1].end <= p.start)));
  const overlapping = Array.from({ length: 100 }, (_, i) => cue(i, i + 1.02, i % 2 ? "Да." : "Очень длинное предложение."));
  const repaired = normalizeSpeechCues(overlapping);
  assert.deepEqual(repaired.map(p => p.start), overlapping.map(p => p.start));
  assert.ok(repaired.every((p, i) => !i || p.start === repaired[i - 1].end));
  assert.equal(repaired.at(-1).end, overlapping.at(-1).end);
});

test("20,000 blocks with repeated transfers keep every word in order", { timeout: 15000 }, () => {
  const cues = Array.from({ length: 20000 }, (_, i) => cue(2 * i, 2 * i + 1,
    i % 2 ? "уйти. Мне" : "нужно домой" + i + ". Хочу"));
  const result = normalizeSpeechCues(cues);
  assert.equal(result.length, 20001);
  const words = items => texts(items).join(" ").match(/[\p{L}\p{Nd}]+/gu);
  assert.deepEqual(words(result), words(cues));
  assert.ok(result.every((p, i) => p.end > p.start && (!i || result[i - 1].end <= p.start)));
  assert.equal(result.at(-1).end, cues.at(-1).end);
});
