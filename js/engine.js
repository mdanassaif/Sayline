// The listener: the recogniser's worker, its model files (downloaded once, kept by the browser), and the microphone.
import { MODEL_BASES } from "./langs.js";

const threads = self.crossOriginIsolated && typeof SharedArrayBuffer === "function" ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
const get = async f => { const r = await fetch(f); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.arrayBuffer(); };
// the relaxed-SIMD build where the browser has it (the same results, faster), else the plain one
const pick = name => get(`engine/${name}-relaxed.wasm`).catch(() => null).then(b => b && WebAssembly.validate(b) ? b : get(`engine/${name}.wasm`));
async function gunzip(buf) {
  const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;  // already unpacked by the server
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

let worker = null, booting = null, session = 0, onEvents = null, onError = null;
const loaded = {}, loading = {};

function boot() {
  return booting ||= (async () => {
    const [wasm, vad, mt, helper] = await Promise.all([
      pick("tinyasr"),
      modelBytes("silero_vad.onnx"),
      threads > 1 ? pick("tinyasr-mt").catch(() => null) : null,
      threads > 1 ? fetch("engine/asr-helper.js").then(r => r.text()) : null,
    ]);
    worker = new Worker("engine/asr-worker.js");
    await new Promise((resolve, reject) => {
      worker.onmessage = ev => {
        const m = ev.data;
        if (m.type === "ready") resolve();
        else if (m.type === "loaded") loading[m.file]?.done();
        else if (m.type === "events") { if (m.id === session) onEvents?.(m.ev, !!m.last); }
        else if (m.type === "error") { for (const f in loading) loading[f].fail(new Error(m.text)); onError?.(m.text); reject(new Error(m.text)); }
      };
      worker.onerror = e => reject(new Error(e.message || "the recogniser could not start"));
      worker.postMessage({ type: "init", wasm, vad, mt, threads, helper }, [wasm, vad].concat(mt ? [mt] : []));
    });
  })();
}

// The model file, from the browser's own store when it has it. progress(got, total) in bytes.
async function modelBytes(file, progress) {
  const url = MODEL_BASES[0] + file + ".gz";  // also its name in the store, wherever it came from
  let cache = null;
  try { cache = await caches.open("sayline-models-1"); } catch {}
  const hit = cache && await cache.match(url);
  if (hit) return gunzip(await hit.arrayBuffer());
  let r;
  for (const base of MODEL_BASES) { r = await fetch(base + file + ".gz"); if (r.ok) break; }
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  const total = +r.headers.get("content-length") || 34e6, rd = r.body.getReader(), parts = [];
  for (let got = 0; ;) {
    const { done, value } = await rd.read();
    if (done) break;
    parts.push(value); got += value.length; progress?.(got, Math.max(total, got));
  }
  const blob = new Blob(parts);
  try { await cache?.put(url, new Response(blob)); navigator.storage?.persist?.(); } catch {}
  return gunzip(await blob.arrayBuffer());
}

export const engine = {
  threads,
  isLoaded: file => !!loaded[file],
  // Downloads (once) and loads a model; resolves when it can listen.
  model(file, progress) {
    if (loaded[file]) return Promise.resolve();
    if (loading[file]) return loading[file].p;
    const job = loading[file] = {};
    job.p = new Promise((done, fail) => { job.done = done; job.fail = fail; });
    job.p.then(() => { loaded[file] = true; delete loading[file]; }, () => { delete loading[file]; });
    (async () => {
      try {
        const [buf] = await Promise.all([modelBytes(file, progress), boot()]);
        worker.postMessage({ type: "model", file, buf }, [buf]);
      } catch (err) { job.fail(err); }
    })();
    return job.p;
  },
  // A new session for one sentence; events of earlier ones are ignored from here on.
  start(file, lang, events, error) {
    onEvents = events; onError = error;
    worker.postMessage({ type: "start", id: ++session, file, lang });
  },
  push(x) { worker?.postMessage({ type: "audio", x }, [x.buffer]); },
  stop(finish = false) { if (!finish) session++; worker?.postMessage({ type: "stop", finish }); },
};

// ---- microphone: the device's own rate, resampled to 16 kHz in a worklet, 40 ms pieces to onChunk
const PROC = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}
process(i){const c=i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);
for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}
let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}
this.t=t-n;this.p=c[n-1];this.q=x[n-1];
if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}
registerProcessor("p",P)`;

// raw: without the browser's echo cancellation / noise suppression / gain control (what the model was trained on)
async function open(raw, onChunk) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: raw ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : true });
  const ctx = new AudioContext();
  const url = URL.createObjectURL(new Blob([PROC], { type: "text/javascript" }));
  await ctx.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const node = new AudioWorkletNode(ctx, "p");
  node.port.onmessage = ev => onChunk(ev.data);
  ctx.createMediaStreamSource(stream).connect(node);
  if (ctx.state === "suspended") await ctx.resume();
  return { stream, ctx };
}
const close = m => { m.stream.getTracks().forEach(t => t.stop()); m.ctx.close(); };

// Opens the microphone. onChunk(pcm, level 0..1). silent(): called once if it gives no sound at all.
// Returns { close() }.
export async function microphone(onChunk, silent) {
  let cur = null, shut = false, raw = true, heard = 0, peak = 0, told = false;
  const chunk = x => {
    let p = 0;
    for (const v of x) { const a = v < 0 ? -v : v; if (a > p) p = a; }
    peak = Math.max(peak, p); heard += x.length;
    // 2 s of zeros from the raw microphone: some setups only deliver sound with the browser's own processing
    if (heard >= 32000 && peak < 0.001 && !shut) {
      if (raw) {
        raw = false; heard = 0;
        const old = cur;
        open(false, chunk).then(m => { if (shut) close(m); else { cur = m; close(old); } }).catch(() => {});
      } else if (!told) { told = true; silent?.(); }
    }
    onChunk(x, Math.min(1, p * 3));
  };
  cur = await open(true, chunk);
  return { close() { shut = true; close(cur); } };
}
