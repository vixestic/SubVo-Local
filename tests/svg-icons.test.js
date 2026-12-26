/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const [popup, settings, provenance] = await Promise.all([
  read("../popup/popup.html"),
  read("../assets/icons/settings.svg"),
  read("../LICENSES/GRAPHICS-PROVENANCE.md")
]);

test("SVG references resolve to documented symbols", () => {
  const ids = (source) => [...source.matchAll(/<symbol id="([^"]+)"/g)].map((match) => match[1]);
  const local = ids(popup);
  const external = ids(settings);
  assert.equal(new Set(local).size, local.length);
  assert.equal(new Set(external).size, external.length);
  for (const [, id] of popup.matchAll(/href="#([^"]+)"/g)) assert.ok(local.includes(id), id);
  for (const [, id] of popup.matchAll(/href="\.\.\/assets\/icons\/settings\.svg#([^"]+)"/g)) {
    assert.ok(external.includes(id), id);
  }
  for (const id of [...local, ...external]) assert.ok(provenance.includes("| " + id + " |"), id);
});

test("icon symbols retain their common view box", () => {
  for (const source of [popup, settings]) {
    for (const [symbol] of source.matchAll(/<symbol[^>]*>/g)) assert.match(symbol, /viewBox="0 0 24 24"/);
  }
});
