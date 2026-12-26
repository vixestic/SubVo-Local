// SPDX-License-Identifier: GPL-3.0-only
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const extension = path.join(root, "dist/extension");
const allowed = new Set(["/workers/phonemizer-worker.js", ...["js", "wasm", "data"]
  .map(ext => "/vendor/piper/piper_phonemize." + ext)]);
let browser, timer, done = false;
function finish(code) {
  if (done) return;
  done = true; clearTimeout(timer); browser?.kill(); server.close(); process.exitCode = code;
}
const server = http.createServer((req, res) => {
  if (req.url === "/result" && req.method === "POST") {
    let body = ""; req.on("data", c => body += c);
    req.on("end", () => { console.log(body); res.end("ok"); finish(JSON.parse(body).ok ? 0 : 1); });
  } else if (req.url === "/") {
    res.setHeader("Content-Type", "text/html");
    res.end(`<script>(async()=>{let results=[];for(const [voice,text] of [["ru","Привет, мир."],["uk","Привіт, світе!"]]){results.push(await new Promise(resolve=>{let w=new Worker("/workers/phonemizer-worker.js");w.onmessage=e=>{w.terminate();resolve(e.data.type==="PHONEMES"&&e.data.ids.length>0)};w.onerror=()=>{w.terminate();resolve(false)};w.postMessage({voice,text})}))}await fetch("/result",{method:"POST",body:JSON.stringify({ok:results.every(Boolean),results})})})()</script>`);
  } else if (allowed.has(req.url)) {
    res.setHeader("Content-Type", req.url.endsWith(".js") ? "text/javascript" :
      req.url.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");
    fs.createReadStream(path.join(extension, req.url)).pipe(res);
  } else { res.writeHead(404); res.end(); }
});
server.listen(0, "127.0.0.1", () => {
  browser = spawn(process.env.SUBVO_CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    ["--headless=new", "--disable-background-networking", "--no-first-run",
     `--user-data-dir=${path.join(root, ".scratch/piper-smoke-profile")}`,
     `http://127.0.0.1:${server.address().port}/`], { windowsHide: true, stdio: "ignore" });
  browser.on("error", () => finish(1));
  browser.on("exit", () => { if (!done) finish(1); });
  timer = setTimeout(() => finish(1), 60000);
});
