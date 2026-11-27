// Fetch the on-device speech model and the WASM runtime into resources/ so they ship
// inside the app (nothing is downloaded at run time).
//
//   npm run models          (runs automatically before `npm run build`)
//
// Model: Whisper tiny.en (English), 8-bit quantized ONNX from onnx-community, pinned to
// one revision and checked against SHA-256. Runtime: onnxruntime-web's WASM files,
// copied from node_modules.

import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const REPO = 'onnx-community/whisper-tiny.en'
const REVISION = '794207fec2761281fe63a23a94b7e9f53a4efbc1'
const MODEL_DIR = join(root, 'resources', 'models', REPO)
const ORT_DIR = join(root, 'resources', 'ort')

const FILES = [
  ['config.json'],
  ['generation_config.json'],
  ['preprocessor_config.json'],
  ['tokenizer.json'],
  ['tokenizer_config.json'],
  ['special_tokens_map.json'],
  ['added_tokens.json'],
  ['normalizer.json'],
  ['onnx/encoder_model_quantized.onnx', 'e93ec822f16a8fd264e7de972ad17d615ea7334b75a52d54c50c2e18dd503a25'],
  ['onnx/decoder_model_merged_quantized.onnx', 'c0592d0749413c960569e1c7fb806b060d5d18f3ebad4a95cbf9a77dc6e9be52']
]

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')

async function fetchFile(rel, expected) {
  const dest = join(MODEL_DIR, rel)
  if (existsSync(dest) && (!expected || sha256(dest) === expected)) return false
  mkdirSync(dirname(dest), { recursive: true })
  const url = `https://huggingface.co/${REPO}/resolve/${REVISION}/${rel}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (expected) {
    const got = createHash('sha256').update(buf).digest('hex')
    if (got !== expected) throw new Error(`${rel}: checksum mismatch (${got})`)
  }
  writeFileSync(`${dest}.part`, buf)
  renameSync(`${dest}.part`, dest)
  return true
}

let fetched = 0
for (const [rel, hash] of FILES) {
  if (await fetchFile(rel, hash)) {
    fetched++
    console.log(`  fetched ${rel} (${(statSync(join(MODEL_DIR, rel)).size / 1e6).toFixed(1)} MB)`)
  }
}

// The WASM runtime transformers.js loads at run time, served from panda-asset://ort/.
// Use the copy transformers.js itself depends on (it may be nested under it).
const ortDist = [
  join(root, 'node_modules', '@huggingface', 'transformers', 'node_modules', 'onnxruntime-web', 'dist'),
  join(root, 'node_modules', 'onnxruntime-web', 'dist')
].find((d) => existsSync(d))
if (!ortDist) throw new Error('onnxruntime-web not found; run npm install')
mkdirSync(ORT_DIR, { recursive: true })
// transformers.js uses onnxruntime-web's WebGPU-capable build, whose CPU path is the asyncify variant.
for (const f of ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) {
  const src = join(ortDist, f)
  const dest = join(ORT_DIR, f)
  if (!existsSync(dest) || sha256(dest) !== sha256(src)) copyFileSync(src, dest)
}
console.log(`speech model ready (${fetched ? `${fetched} file(s) fetched` : 'already present'}): resources/models/${REPO}`)
