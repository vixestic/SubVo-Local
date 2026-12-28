/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { deflateSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const buildRoot = resolve(root, "dist");
const out = resolve(buildRoot, "extension");
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1);
  return crc >>> 0;
});
const ensure = async (path) => mkdir(dirname(path), { recursive: true });
const copy = async (from, to) => { await ensure(to); await copyFile(resolve(root, from), to); };

await rm(buildRoot, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const entries = [
  ["src/background/service-worker.js", "service-worker.js", "esm"],
  ["src/content/page-bridge.js", "content/page-bridge.js", "iife"],
  ["src/content/youtube-content.js", "content/youtube-content.js", "iife"],
  ["src/offscreen/offscreen.js", "offscreen.js", "esm"],
  ["src/offscreen/phonemizer-worker.js", "workers/phonemizer-worker.js", "iife"],
  ["src/offscreen/piper-worker.js", "workers/piper-worker.js", "iife"],
  ["popup/popup.js", "popup/popup.js", "esm"]
];
for (const [entry, relative, format] of entries) {
  const target = resolve(out, relative);
  await ensure(target);
  await build({
    entryPoints: [resolve(root, entry)],
    outfile: target,
    bundle: true,
    format,
    target: "chrome111",
    minify: true,
    legalComments: "eof"
  });
}

await copy("manifest.json", resolve(out, "manifest.json"));
for (const locale of ["en", "uk", "ru"]) {
  await copy(`_locales/${locale}/messages.json`, resolve(out, "_locales", locale, "messages.json"));
}
await copy("popup/popup.html", resolve(out, "popup/popup.html"));
await copy("popup/popup.css", resolve(out, "popup/popup.css"));
await copy("src/offscreen/offscreen.html", resolve(out, "offscreen.html"));
await copy("src/content/wait-indicator.css", resolve(out, "content/wait-indicator.css"));
await copy("assets/icons/settings.svg", resolve(out, "assets/icons/settings.svg"));
await copy("assets/model/uk_UA-ukrainian_tts-medium.onnx.json", resolve(out, "assets/model/uk_UA-ukrainian_tts-medium.onnx.json"));
await copy("assets/model/ru_RU-igm3804-medium.onnx.json", resolve(out, "assets/model/ru_RU-igm3804-medium.onnx.json"));
await copy("assets/model/ru_RU-april420-medium.onnx.json", resolve(out, "assets/model/ru_RU-april420-medium.onnx.json"));
await copy("assets/model/ru_RU-nara426-medium.onnx.json", resolve(out, "assets/model/ru_RU-nara426-medium.onnx.json"));
await copy("assets/model/ru_RU-kat580-medium.onnx.json", resolve(out, "assets/model/ru_RU-kat580-medium.onnx.json"));
await copy("assets/model/en_US-kristin-medium.onnx.json", resolve(out, "assets/model/en_US-kristin-medium.onnx.json"));
await copy("assets/model/en_US-joe-medium.onnx.json", resolve(out, "assets/model/en_US-joe-medium.onnx.json"));
await copy("assets/model/en_US-mike-medium.onnx.json", resolve(out, "assets/model/en_US-mike-medium.onnx.json"));

for (const [from, to] of [
  ["node_modules/onnxruntime-web/dist/ort.min.js", "vendor/ort/ort.min.js"],
  ["node_modules/onnxruntime-web/dist/ort-wasm-simd.wasm", "vendor/ort/ort-wasm-simd.wasm"],
  ...["js", "wasm", "data"].map((extension) => [
    `vendor/piper/piper_phonemize.${extension}`,
    `vendor/piper/piper_phonemize.${extension}`
  ])
]) await copy(from, resolve(out, to));

const piperGluePath = resolve(out, "vendor/piper/piper_phonemize.js");
const piperGlue = await readFile(piperGluePath, "utf8");
const globalFactory = piperGlue.replace("var createPiperPhonemize =", "globalThis.createPiperPhonemize =");
if (globalFactory === piperGlue || globalFactory.includes("var createPiperPhonemize =")) {
  throw new Error("Piper Emscripten entry point changed; refusing an unverified bundle.");
}
await writeFile(piperGluePath, globalFactory);

for (const size of [16, 32, 48, 128]) {
  await writePngIcon(resolve(out, `icons/icon${size}.png`), size);
}

for (const entry of await readdir(resolve(root, "LICENSES"), { withFileTypes: true })) {
  if (entry.isFile()) await copy(`LICENSES/${entry.name}`, resolve(out, "LICENSES", entry.name));
}
await copy("third_party/piper/source.zip",
  resolve(out, "LICENSES/SUBVO-PIPER-CORRESPONDING-SOURCE.zip"));
await copy("MODEL_PROVENANCE.md", resolve(out, "MODEL_PROVENANCE.md"));
await copy("README.md", resolve(out, "README.md"));
await copy("README.uk.md", resolve(out, "README.uk.md"));
await copy("PRIVACY.md", resolve(out, "PRIVACY.md"));
await copy("PRIVACY.uk.md", resolve(out, "PRIVACY.uk.md"));
await copy("PRIVACY.en.md", resolve(out, "PRIVACY.en.md"));
await copy("LICENSE", resolve(out, "LICENSE"));

const lock = JSON.parse(await readFile(resolve(root, "package-lock.json"), "utf8"));
const runtimePaths = [
  "vendor/ort/ort.min.js",
  "vendor/ort/ort-wasm-simd.wasm",
  "vendor/piper/piper_phonemize.js",
  "vendor/piper/piper_phonemize.wasm",
  "vendor/piper/piper_phonemize.data"
];
const runtimeManifest = [];
for (const relative of runtimePaths) {
  const bytes = await readFile(resolve(out, relative));
  const digest = await import("node:crypto").then(({ createHash }) => createHash("sha256").update(bytes).digest("hex"));
  runtimeManifest.push({ path: relative, bytes: bytes.byteLength, sha256: digest });
}
await writeFile(resolve(out, "vendor/runtime-manifest.json"), JSON.stringify({
  generatedBy: "SubVo Local build",
  dependencies: {
    "subvo-piper": "pinned source build",
    "onnxruntime-web": lock.packages["node_modules/onnxruntime-web"]?.version
  },
  files: runtimeManifest
}, null, 2) + "\n");

const stdout = await folderBytes(out);
console.log(`Built ${out}`);
console.log(`Unpacked bytes: ${stdout}`);

async function folderBytes(path) {
  let total = 0;
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = resolve(path, entry.name);
    total += entry.isDirectory() ? await folderBytes(child) : (await stat(child)).size;
  }
  return total;
}

async function writePngIcon(path, size) {
  await ensure(path);
  const pixels = new Uint8Array(size * size * 4);
  const dark = [23, 37, 43, 255];
  const light = [242, 244, 239, 255];
  const accent = [84, 177, 155, 255];
  const radius = Math.round(size * 0.22);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const cx = x < radius ? radius : x >= size - radius ? size - radius - 1 : x;
      const cy = y < radius ? radius : y >= size - radius ? size - radius - 1 : y;
      if ((x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2) put(x, y, dark);
    }
  }
  const glyphs = size < 24
    ? ["01110", "10001", "10000", "01110", "00001", "10001", "01110"]
    : ["01110", "10001", "10000", "01110", "00001", "10001", "01110"];
  const cell = Math.max(1, Math.floor(size / 11));
  const glyphScale = cell;
  const glyphWidth = 5 * glyphScale;
  const left = Math.floor((size - glyphWidth) / 2);
  const top = Math.floor((size - 7 * glyphScale) / 2);
  glyphs.forEach((row, gy) => [...row].forEach((bit, gx) => {
    if (bit !== "1") return;
    for (let dy = 0; dy < glyphScale; dy += 1) {
      for (let dx = 0; dx < glyphScale; dx += 1) put(left + gx * glyphScale + dx, top + gy * glyphScale + dy, light);
    }
  }));
  if (size >= 32) {
    const x0 = Math.round(size * 0.65);
    const y0 = Math.round(size * 0.34);
    const scale = Math.max(1, Math.floor(size / 32));
    for (let n = 0; n < scale; n += 1) {
      put(x0 + n, y0, accent); put(x0 + n, y0 + scale * 2, accent);
      put(x0 + scale * 2 + n, y0 + scale, accent);
    }
  }
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) raw.set(pixels.subarray(y * size * 4, (y + 1) * size * 4), y * (size * 4 + 1) + 1);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4);
  header[8] = 8; header[9] = 6;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))
  ]);
  await writeFile(path, png);

  function put(x, y, rgba) {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    pixels.set(rgba, (y * size + x) * 4);
  }
}

function chunk(type, data) {
  const name = Buffer.from(type);
  const body = Buffer.concat([name, data]);
  const output = Buffer.alloc(data.length + 12);
  output.writeUInt32BE(data.length, 0);
  body.copy(output, 4);
  output.writeUInt32BE(crc32(body), data.length + 8);
  return output;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
