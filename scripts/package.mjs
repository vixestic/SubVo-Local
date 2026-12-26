/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const command = [
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -AssemblyName System.IO.Compression.FileSystem",
  "[IO.Compression.ZipFile]::CreateFromDirectory((Join-Path (Get-Location) 'dist/extension'), (Join-Path (Get-Location) 'dist/SubVo-Local-0.1.0.zip'), [IO.Compression.CompressionLevel]::Optimal, $false)",
  "Get-Item 'dist/SubVo-Local-0.1.0.zip' | Select-Object -ExpandProperty Length"
].join("; ");
const bytes = execFileSync("powershell.exe", ["-NoProfile", "-Command", command], {
  cwd: root,
  encoding: "utf8"
}).trim();
console.log(`Chrome Web Store ZIP: ${bytes} bytes`);
