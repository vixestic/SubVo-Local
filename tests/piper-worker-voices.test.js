
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { VOICE_MODELS, getVoicePreviewText } from "../src/shared/protocol.js";
import { textToPiperIds } from "../src/shared/piper-text.js";
import { pcmCacheKey, PcmQueue } from "../src/audio/pcm-queue.js";

const built = await build({entryPoints:["src/offscreen/piper-worker.js"], bundle:true, write:false, format:"iife", platform:"browser"});
const source = built.outputFiles[0].text;
const ids = ["lada","mykyta","tetiana"].map(name => "uk_UA-ukrainian_tts-medium-" + name);
const englishIds = ["en_US-kristin-medium", "en_US-joe-medium", "en_US-mike-medium"];

async function exerciseWorker(id, phonemeReply = {ids:[1,0,14,0,2],phonemes:[97]}) {
  const model = VOICE_MODELS[id];
  const config = fs.readFileSync("assets/model/" + model.configFile);
  const bytes = config.buffer.slice(config.byteOffset, config.byteOffset + config.byteLength);
  const modelBytes = Uint8Array.of(255).buffer;
  const messages = [], phonemizations = [], runs = [];
  let listener, notify;
  const wait = () => new Promise(resolve => { notify = resolve; });
  const self = {
    location: { href:"chrome-extension://test/workers/piper-worker.js" },
    addEventListener(type, fn) { if (type === "message") listener = fn; },
    postMessage(message) { messages.push(message); notify?.(message); },
    ort: {
      env: { wasm:{} },
      Tensor: class { constructor(type, data, dims) { Object.assign(this, {type,data,dims}); } },
      InferenceSession: { create: async () => ({
        run: async feeds => { runs.push(feeds); return {output:{data:Float32Array.of(.2,.1)}}; },
        release() {}
      }) }
    }
  };
  class Worker {
    postMessage(message) {
      phonemizations.push(message);
      queueMicrotask(() => this.onmessage?.({data:{type:"PHONEMES",...phonemeReply}}));
    }
    terminate() {}
  }
  const context = {
    self, Worker, URL, TextDecoder, Float32Array, BigInt64Array, Uint8Array, queueMicrotask,
    importScripts() {},
    navigator: { storage:{getDirectory: async () => ({getDirectoryHandle: async () => ({
      getFileHandle: async filename => {
        assert.equal(filename, model.fileName);
        return {getFile: async () => ({size:model.sizeBytes,arrayBuffer:async () => modelBytes.slice(0)})};
      }
    })})} },
    crypto: { subtle:{ digest: async (_algorithm, data) => {
      const hash = new Uint8Array(data)[0] === 255 ? Buffer.from(model.sha256,"hex") : createHash("sha256").update(Buffer.from(data)).digest();
      return Uint8Array.from(hash).buffer;
    } } },
    fetch: async () => ({ok:true,arrayBuffer:async () => bytes.slice(0)})
  };
  vm.runInNewContext(source, context);
  let result = wait();
  listener({data:{type:"INIT",generation:1,model}});
  assert.equal((await result).type, "READY");
  result = wait();
  listener({data:{type:"SYNTHESIZE",sessionId:"s",generation:1,cue:{id:"c",text:"Добрий день!",start:0,end:2,lengthScale:1}}});
  assert.equal((await result).type, "PCM");
  return {runs,phonemizations};
}

test("preview language follows metadata, including text-based Ukrainian voices", () => {
  for (const id of ids) assert.equal(getVoicePreviewText(id), "Добрий день! Як у вас справи?");
  for (const id of englishIds) assert.equal(getVoicePreviewText(id), "Hello! How are you?");
  assert.equal(getVoicePreviewText("ru_RU-igm3804-medium"), "Проверка работы голоса");
});

test("worker uses selected speaker IDs and text input, Russian still uses eSpeak", async () => {
  for (const id of ids) {
    const {runs,phonemizations} = await exerciseWorker(id);
    const model = VOICE_MODELS[id];
    const config = JSON.parse(fs.readFileSync("assets/model/" + model.configFile,"utf8"));
    assert.equal(phonemizations.length, 0);
    assert.equal(Number(runs[0].sid.data[0]), model.speakerId);
    assert.deepEqual(Array.from(runs[0].input.data, Number), textToPiperIds("Добрий день!",config.phoneme_id_map));
  }
  const {runs,phonemizations} = await exerciseWorker("ru_RU-igm3804-medium");
  assert.equal(phonemizations[0].voice, "ru");
  assert.equal(runs[0].sid, undefined);
});

test("English models use their configured eSpeak voice and compatible Piper phoneme IDs", async () => {
  const phonemeReply = {
    ids: [1,0,25,0,14,0,74,0,2],
    phonemes: [109,97,618]
  };
  for (const id of englishIds) {
    const {runs,phonemizations} = await exerciseWorker(id, phonemeReply);
    const model = VOICE_MODELS[id];
    const config = JSON.parse(fs.readFileSync("assets/model/" + model.configFile,"utf8"));
    assert.equal(phonemizations.length, 1);
    assert.equal(phonemizations[0].voice, model.espeakVoice);
    const expected = config.vowel_clusters?.length
      ? [1,0,...config.phoneme_id_map.m,0,...config.phoneme_id_map["aɪ"],0,2]
      : phonemeReply.ids;
    assert.deepEqual(Array.from(runs[0].input.data, Number), expected);
    assert.equal(runs[0].sid, undefined);
  }
});

test("audio cache never reuses another speaker's recording", () => {
  const keys = ids.map(id => pcmCacheKey("Привіт",id,1));
  assert.equal(new Set(keys).size,3);
  const queue = new PcmQueue();
  queue.begin("s",1);
  const pcm = Float32Array.of(.1,.2);
  const buffer = {numberOfChannels:1,sampleRate:22050,getChannelData:() => pcm};
  assert.equal(queue.enqueue({id:"c",text:"Привіт",start:0,end:1,pcm,basePcm:pcm,
    voiceId:ids[0],cacheText:"Привіт",cacheKey:keys[0],lengthScale:1},"s",1),true);
  queue.takeDue(0);
  assert.equal(queue.cacheActive("c",buffer),true);
  assert.equal(queue.reuseCached({text:"Привіт",start:0,end:1},{voiceId:ids[1],lengthScale:1},"s",1),null);
  queue.finish("c");
  assert.ok(queue.reuseCached({text:"Привіт",start:0,end:1},{voiceId:ids[0],lengthScale:1},"s",1));
  queue.clear();
});
