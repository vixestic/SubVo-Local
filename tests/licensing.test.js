/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => readFile(path.join(root, name), "utf8");

test("SubVo license metadata and GPL texts agree", async () => {
  const pkg = JSON.parse(await read("package.json"));
  const lock = JSON.parse(await read("package-lock.json"));
  assert.equal(pkg.license, "GPL-3.0-only");
  assert.equal(lock.packages[""].license, pkg.license);
  const license = await read("LICENSE");
  assert.equal(license.replaceAll("\r\n", "\n"), (await read("LICENSES/GPL-3.0.txt")).replaceAll("\r\n", "\n"));
  assert.match(license, /Version 3, 29 June 2007/);
  assert.match(license, /17\. Interpretation of Sections 15 and 16/);
});

test("additional terms and third-party notices remain separate and are packaged", async () => {
  const names = await readdir(path.join(root, "LICENSES"));
  for (const name of [
    "SUBVO-LICENSING.md", "SUBVO-ADDITIONAL-TERMS.md", "THIRD_PARTY_NOTICES.md",
    "GPL-3.0.txt", "ONNX-RUNTIME-MIT.txt", "ONNX-RUNTIME-THIRD-PARTY-NOTICES.txt",
    "PIPER-PHONEMIZE-MIT.txt", "Apache-2.0.txt"
  ]) assert.ok(names.includes(name), name);
  assert.match(await read("LICENSES/SUBVO-ADDITIONAL-TERMS.md"), /§7\(b\)[\s\S]*§7\(c\)[\s\S]*§7\(e\)/);
  assert.match(await read("src/offscreen/phonemizer-worker.js"), /SUBVO-ADDITIONAL-TERMS\.md/);
  assert.match(await read("scripts/build.mjs"), /readdir\(resolve\(root, "LICENSES"\)/);
});
