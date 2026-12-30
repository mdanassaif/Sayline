// tinyasr from Node, one thread: the same calls the page's worker makes. Used by the tools here to check what the
// recogniser hears for a sentence (audio: 16 kHz mono float).
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wasm = readFileSync(path.join(ROOT, "engine/tinyasr.wasm"));
const x = new WebAssembly.Instance(new WebAssembly.Module(wasm), { env: { now: () => performance.now() / 1000 } }).exports;
const mem = () => new Uint8Array(x.memory.buffer);
const str = p => { if (!p) return null; const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); };
const put = b => { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length]; };
const cstr = s => put(new TextEncoder().encode(s + "\0"));
const free = ([p, n]) => x.tinyasr_dealloc(p, n);

const models = {};
export function loadModel(file) {
  if (models[file]) return models[file];
  const a = put(gunzipSync(readFileSync(path.join(ROOT, "models", file + ".gz"))));
  const v = put(gunzipSync(readFileSync(path.join(ROOT, "models/silero_vad.onnx.gz"))));
  const err = x.tinyasr_alloc(256);
  const m = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
  free(a); free(v);
  if (!m) throw new Error(str(err) || "could not load " + file);
  x.tinyasr_dealloc(err, 256);
  const langs = [];
  for (let i = 0; i < x.tinyasr_lang_count(m); i++) langs.push(str(x.tinyasr_lang(m, i)));
  return (models[file] = { m, langs });
}

// Feeds pcm as the microphone would (40 ms pieces) and returns every event with the audio time it came at.
export function listen(file, lang, pcm, { beam = 1, tailSec = 1.5 } = {}) {
  const { m } = loadModel(file);
  const l = cstr(lang), err = x.tinyasr_alloc(512);
  mem()[err] = 0;
  const s = x.tinyasr_session_new(m, l[0], x.tinyasr_clock(), beam, 0, err, 512);
  const e = str(err); free(l); x.tinyasr_dealloc(err, 512);
  if (!s) throw new Error(e || "no session");
  const all = new Float32Array(pcm.length + Math.round(tailSec * 16000));
  all.set(pcm);
  const out = [];
  for (let off = 0; off < all.length; off += 640) {
    const ch = all.subarray(off, Math.min(off + 640, all.length));
    const p = x.tinyasr_alloc(ch.length * 4);
    new Float32Array(x.memory.buffer, p, ch.length).set(ch);
    const ev = JSON.parse(str(x.tinyasr_session_push(s, p, ch.length)));
    x.tinyasr_dealloc(p, ch.length * 4);
    for (const one of ev) out.push({ at: +((off + ch.length) / 16000).toFixed(2), ...one });
  }
  for (const one of JSON.parse(str(x.tinyasr_session_finish(s)))) out.push({ at: "finish", ...one });
  x.tinyasr_session_free(s);
  return out;
}

// A whole recording at once (the full-context pass only: what a session commits, much faster). -> [{ text, start, end }]
export function transcribe(file, lang, pcm, beam = 1) {
  const { m } = loadModel(file);
  const l = cstr(lang), err = x.tinyasr_alloc(512);
  mem()[err] = 0;
  const f = x.tinyasr_file_new(m, l[0], beam, err, 512);
  const e = str(err); free(l); x.tinyasr_dealloc(err, 512);
  if (!f) throw new Error(e || "no file pass");
  const p = x.tinyasr_alloc(pcm.length * 4);
  new Float32Array(x.memory.buffer, p, pcm.length).set(pcm);
  x.tinyasr_file_push(f, p, pcm.length);
  x.tinyasr_dealloc(p, pcm.length * 4);
  x.tinyasr_file_finish(f);
  const words = [];
  for (let r; (r = x.tinyasr_file_next(f));) words.push(...JSON.parse(str(r)));
  x.tinyasr_file_free(f);
  return words;
}

// A system voice reading text, as 16 kHz mono float (macOS `say` + ffmpeg).
export function speak(text, voice, rate = null) {
  const tmp = path.join(process.env.TMPDIR || "/tmp", `sayline-say-${process.pid}.aiff`);
  execFileSync("say", ["-v", voice, ...(rate ? ["-r", String(rate)] : []), "-o", tmp, text], { timeout: 20000 });
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", tmp, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], { maxBuffer: 1 << 28 });
  return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength >> 2).slice();
}

// Many sentences in one `say` call (each call costs seconds to start): silence is put between them and the recording
// is cut there. Returns one recording per text, or null when the cut doesn't give exactly that many (a sentence
// with a long pause of its own, a voice that doesn't know the silence command): then read them one by one.
export function speakMany(texts, voice) {
  const base = path.join(process.env.TMPDIR || "/tmp", `sayline-say-${process.pid}`);
  writeFileSync(base + ".txt", texts.join("\n[[slnc 2000]]\n"));
  execFileSync("say", ["-v", voice, "-o", base + ".aiff", "-f", base + ".txt"], { timeout: 120000 });
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", base + ".aiff", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], { maxBuffer: 1 << 29 });
  const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength >> 2);
  const F = 320, GAP = 65, PAD = 2400;  // 20 ms frames; 1.3 s of quiet ends a sentence; 0.15 s kept around it
  const out = [];
  let from = -1, last = -1;
  for (let f = 0; f * F < pcm.length; f++) {
    let e = 0;
    for (let i = f * F, end = Math.min(pcm.length, i + F); i < end; i++) e += pcm[i] * pcm[i];
    if (e / F > 4e-6) { if (from < 0) from = f; last = f; }
    else if (from >= 0 && f - last >= GAP) { out.push([from, last]); from = -1; }
  }
  if (from >= 0) out.push([from, last]);
  if (out.length !== texts.length) return null;
  return out.map(([a, b]) => pcm.slice(Math.max(0, a * F - PAD), Math.min(pcm.length, (b + 1) * F + PAD)));
}

export const textOf = words => words.map((w, i) => (i && !w.join ? " " : "") + w.text).join("");
