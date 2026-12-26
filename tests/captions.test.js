/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { parseCaptions } from "../src/parser/captions.js";
import { segmentCue, segmentCues } from "../src/parser/segmenter.js";

test("JSON3 captions preserve source times, order, and timed sentence starts", () => {
  const cues = parseCaptions(JSON.stringify({ events: [
    { tStartMs: 1000, dDurationMs: 4000, segs: [
      { utf8: "Первое предложение. ", tOffsetMs: 0 },
      { utf8: "Второе предложение!", tOffsetMs: 1400 }
    ] },
    { tStartMs: 1000, dDurationMs: 4000, segs: [
      { utf8: "Первое предложение. ", tOffsetMs: 0 },
      { utf8: "Второе предложение!", tOffsetMs: 1400 }
    ] }
  ] }), "json3");

  assert.equal(cues.length, 1, "duplicate cues are collapsed");
  assert.equal(cues[0].start, 1);
  assert.equal(cues[0].end, 5);
  const phrases = segmentCue(cues[0]);
  assert.equal(phrases.length, 2);
  assert.deepEqual(phrases.map((phrase) => phrase.text), ["Первое предложение.", "Второе предложение!"]);
  assert.deepEqual(phrases.map((phrase) => phrase.start), [1, 2.4]);
  assert.ok(phrases.every((phrase) => phrase.timingEstimated === false));
});

test("VTT speaker labels split a cue only where labels exist", () => {
  const cues = parseCaptions(
    "WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Анна>Привет.</v><v Борис>Здравствуйте.</v>\n",
    "vtt"
  );
  const phrases = segmentCues(cues);
  assert.deepEqual(phrases.map((phrase) => phrase.speaker), ["Анна", "Борис"]);
  assert.ok(phrases.every((phrase) => phrase.timingEstimated));
});

test("SRT and legacy YouTube XML are parsed and markup is cleaned", () => {
  const srt = parseCaptions("1\n00:00:02,250 --> 00:00:03,500\n<i>Привет</i>, &amp; мир!\n", "srt");
  assert.equal(srt[0].start, 2.25);
  assert.equal(srt[0].text, "Привет, & мир!");

  const xml = parseCaptions(
    '<transcript><text start="1.25" dur="2.5">Он сказал: &quot;Да.&quot;</text></transcript>',
    "xml"
  );
  assert.equal(xml[0].start, 1.25);
  assert.equal(xml[0].end, 3.75);
  assert.equal(xml[0].text, 'Он сказал: "Да."');
});

test("caption parser preserves bracketed notes for display and optional speech filtering", () => {
  const cues = parseCaptions(
    "WEBVTT\n\n00:00:01.000 --> 00:00:05.000\n[музыка] Привет (я вернусь), [coughing] друже! (сміх) [박수] Hello [sound of rain] <i>♪Пой со мной♪</i>\n",
    "vtt"
  );
  assert.equal(
    cues[0].text,
    "[музыка] Привет (я вернусь), [coughing] друже! (сміх) [박수] Hello [sound of rain] Пой со мной"
  );
});

test("caption cleaner keeps unfamiliar or unclosed parenthetical text", () => {
  const cues = parseCaptions(
    "WEBVTT\n\n00:00:01.000 --> 00:00:05.000\n(저는 괜찮아요) Keep [mystery words] and (a normal aside. [музыка\n",
    "vtt"
  );
  assert.equal(cues[0].text, "(저는 괜찮아요) Keep [mystery words] and (a normal aside. [музыка");
});

test("optional source text retains markup and line breaks without changing prepared caption text", () => {
  const raw = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<i>Привет</i> &amp; мир\n[шум]";
  const [regular] = parseCaptions(raw, "vtt");
  const [withSource] = parseCaptions(raw, "vtt", { retainSourceText: true });
  assert.equal(regular.text, "Привет & мир[шум]");
  assert.equal(regular.rawText, undefined);
  assert.equal(withSource.text, regular.text);
  assert.equal(withSource.rawText, "<i>Привет</i> &amp; мир\n[шум]");
});

test("original-cue parsing can preserve repeated source blocks instead of deduplicating them", () => {
  const repeated = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<i>Повтор</i>\n\n00:00:01.000 --> 00:00:02.000\n<i>Повтор</i>\n";
  assert.equal(parseCaptions(repeated, "vtt").length, 1);
  const source = parseCaptions(repeated, "vtt", { retainSourceText: true, preserveDuplicates: true });
  assert.equal(source.length, 2);
  assert.ok(source.every((cue) => cue.rawText === "<i>Повтор</i>"));
});

test("sentence splitting respects Russian initials, abbreviations, decimals, and ellipses", () => {
  const phrases = segmentCue({
    start: 10,
    end: 18,
    text: "В.И. Ленин жил в 1924 г. Это было верно… Потом ушёл."
  });
  assert.deepEqual(phrases.map((phrase) => phrase.text), [
    "В.И. Ленин жил в 1924 г.",
    "Это было верно…",
    "Потом ушёл."
  ]);
});

test("long cues are bounded by both characters and words with reproducible estimates", () => {
  const text = Array.from({ length: 95 }, (_, index) => `слово${index + 1}`).join(" ") + ".";
  const phrases = segmentCue({ start: 4, end: 14, text });
  assert.ok(phrases.length >= 3);
  assert.ok(phrases.every((phrase) => phrase.text.length <= 320));
  assert.ok(phrases.every((phrase) => phrase.text.trim().split(/\s+/u).length <= 44));
  assert.equal(phrases[0].start, 4);
  assert.ok(Math.abs(phrases.at(-1).end - 14) < 1e-8);
  assert.ok(phrases.every((phrase) => phrase.timingEstimated));
});

test("estimated phrase timing accounts for text length and punctuation without overlapping", () => {
  const phrases = segmentCue({
    start: 2,
    end: 8,
    text: "Да, конечно. Это действительно длинное предложение с несколькими важными деталями!"
  });
  assert.equal(phrases.length, 2);
  assert.ok(phrases[1].end - phrases[1].start > phrases[0].end - phrases[0].start);
  assert.ok(phrases.every((phrase) => phrase.timingEstimated));
  assert.ok(phrases[0].end <= phrases[1].start);
  assert.equal(phrases[0].start, 2);
  assert.ok(Math.abs(phrases.at(-1).end - 8) < 1e-8);

  const short = segmentCue({ start: 0, end: 0.4, text: "Коротко. Ещё." });
  assert.ok(short.every((phrase) => phrase.end > phrase.start));
  assert.ok(Math.abs(short.at(-1).end - 0.4) < 1e-8);
});

test("reused source offsets do not masquerade as exact sentence timing", () => {
  const phrases = segmentCue({
    start: 5,
    end: 9,
    text: "Первое предложение. Второе предложение.",
    sourceSegments: [{ text: "Первое предложение. Второе предложение.", offset: 0 }]
  });
  assert.equal(phrases.length, 2);
  assert.ok(phrases.every((phrase) => phrase.timingEstimated));
  assert.ok(phrases[0].end <= phrases[1].start);
  assert.ok(Math.abs(phrases.at(-1).end - 9) < 1e-8);
});
