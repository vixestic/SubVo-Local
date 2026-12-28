/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (name) => JSON.parse(readFileSync(resolve(root, name), "utf8"));
const { version } = readJson("manifest.json");
const pkg = readJson("package.json");
const lock = readJson("package-lock.json");
if (!/^\d+(?:\.\d+){0,3}$/.test(version) || pkg.version !== version ||
    lock.version !== version || lock.packages[""].version !== version ||
    readJson("dist/extension/manifest.json").version !== version) {
  throw new Error("Manifest, package metadata and built extension versions must agree before packaging.");
}
const zipName = `SubVo-Local-${version}.zip`;
const command = [
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -AssemblyName System.IO.Compression.FileSystem",
  `[IO.Compression.ZipFile]::CreateFromDirectory((Join-Path (Get-Location) 'dist/extension'), (Join-Path (Get-Location) 'dist/${zipName}'), [IO.Compression.CompressionLevel]::Optimal, $false)`,
  `Get-Item 'dist/${zipName}' | Select-Object -ExpandProperty Length`
].join("; ");
const bytes = execFileSync("powershell.exe", ["-NoProfile", "-Command", command], {
  cwd: root,
  encoding: "utf8"
}).trim();
console.log(`Chrome Web Store ZIP: dist/${zipName} (${bytes} bytes)`);
