// The recogniser's worker: tinyasr (WebAssembly), one loaded model per language group, one session per sentence.
// Adapted from tinyasr's web demo (https://github.com/dkaraush/tinyasr, Apache-2.0; see LICENSE-tinyasr).
// All the listening logic (streaming, re-decodes, voice activity, end of sentence) is in the library: this only
// moves bytes and JSON.
//
// in:  { type: "init", wasm, mt, vad, threads, helper }      -> { type: "ready", threads }
//      { type: "model", file, buf }                           -> { type: "loaded", file }
//      { type: "start", id, file, lang }                      a new session (the one before is dropped)
//      { type: "audio", x }                                   -> { type: "events", id, ev }
//      { type: "stop", finish }                               finish: -> { type: "events", id, ev, last: true }
//                                                             -> { type: "error", text } when something fails

// ---- threads: each helper is the same module on the shared memory, with its own stack
let MEM, H = 0, ctl, runTask;
const mem = () => new Uint8Array(MEM.buffer);
function str(p) { if (!p) return null; const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); }
const SPIN = 2000;  // checks before sleeping (the next step usually comes within microseconds)
function parallel_for(n, task, ctx) {
  ctl[1] = n; ctl[4] = task; ctl[5] = ctx; Atomics.store(ctl, 2, 0); Atomics.store(ctl, 3, 0);
  Atomics.add(ctl, 0, 1); Atomics.notify(ctl, 0);
  for (;;) { const i = Atomics.add(ctl, 2, 1); if (i >= n) break; runTask(task, ctx, i); }
  // every helper reports once per step (all of them started before the first): ctx is not used after this returns
  for (let k = 0, done; (done = Atomics.load(ctl, 3)) < H; k++) if (k > SPIN) Atomics.wait(ctl, 3, done, 1);
}
async function instantiate(m, name) {
  const now = () => performance.now() / 1000;
  if (m.mt && m.threads > 1 && self.crossOriginIsolated && typeof SharedArrayBuffer === "function") {
    const helpers = [];
    let src, timeout;
    try {
      MEM = new WebAssembly.Memory({ initial: 1024, maximum: 16384, shared: true });
      ctl = new Int32Array(new SharedArrayBuffer(64));  // step, n, next task, helpers done, task, ctx
      const mod = new WebAssembly.Module(m.mt);
      const ex = new WebAssembly.Instance(mod, { env: { memory: MEM, now, parallel_for } }).exports;
      runTask = ex[name + "_web_task"];
      if (!runTask) throw new Error("not a threaded build");
      const STACK = 1 << 20, alloc = ex[name + "_alloc"];
      src = URL.createObjectURL(new Blob([m.helper], { type: "text/javascript" }));
      await new Promise((resolve, reject) => {
        let up = 0;
        timeout = setTimeout(() => reject(new Error("helper startup timed out")), 10000);
        for (let k = 1; k < m.threads; k++) {
          const w = new Worker(src);
          helpers.push(w);
          w.onerror = w.onmessageerror = e => { e.preventDefault(); reject(e); };
          w.onmessage = () => { if (++up === m.threads - 1) resolve(); };
          w.postMessage({ mod, name, memory: MEM, ctl, top: alloc(STACK) + STACK, tls: alloc(ex.__tls_size.value), spin: SPIN });
        }
      });
      H = helpers.length;
      for (const w of helpers) w.onerror = w.onmessageerror = w.onmessage = null;
      return ex;
    } catch (err) {
      helpers.forEach(w => w.terminate());
      runTask = null;
      console.warn(name + ": using one thread", err);
    } finally {
      clearTimeout(timeout);
      if (src) URL.revokeObjectURL(src);
    }
  }
  const ex = new WebAssembly.Instance(new WebAssembly.Module(m.wasm), { env: { now } }).exports;
  MEM = ex.memory;
  return ex;
}

// ---- recognition
let x = null, vad = null;
const models = {};  // file -> tinyasr_models pointer
const BEAM = 1;     // greedy full-context pass: a beam of 4 is ~20% slower in wasm
let S = 0, sid = 0;
function put(b) { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length]; }
function cstr(s) { return put(new TextEncoder().encode(s + "\0")); }
function free([p, n]) { x.tinyasr_dealloc(p, n); }
function withPcm(a, f) {
  const p = x.tinyasr_alloc(a.length * 4);
  new Float32Array(MEM.buffer, p, a.length).set(a);
  try { return f(p); } finally { x.tinyasr_dealloc(p, a.length * 4); }
}
function load(file, buf) {
  if (models[file]) return;
  const a = put(new Uint8Array(buf)), v = put(vad), err = x.tinyasr_alloc(256);
  mem()[err] = 0;
  const m = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
  free(a); free(v);
  const e = str(err); x.tinyasr_dealloc(err, 256);
  if (!m) throw new Error(e || "could not load " + file);
  if (H) x.tinyasr_set_parallel_for(m, x.tinyasr_web_parallel_for(), 0, H + 1);
  models[file] = m;
}
function drop() { if (S) { x.tinyasr_session_free(S); S = 0; } }
function start(m) {
  drop();
  const l = cstr(m.lang), err = x.tinyasr_alloc(512);
  mem()[err] = 0;
  S = x.tinyasr_session_new(models[m.file], l[0], x.tinyasr_clock(), BEAM, 0, err, 512);
  const e = str(err);
  free(l); x.tinyasr_dealloc(err, 512);
  if (!S) throw new Error(e || "could not start listening");
  sid = m.id;
}

onmessage = async ev => {
  const m = ev.data;
  try {
    if (m.type === "init") {
      vad = new Uint8Array(m.vad);
      x = await instantiate(m, "tinyasr");
      postMessage({ type: "ready", threads: H + 1 });
    } else if (m.type === "model") {
      load(m.file, m.buf);
      postMessage({ type: "loaded", file: m.file });
    } else if (m.type === "start") {
      start(m);
    } else if (m.type === "audio") {
      if (!S) return;
      const out = JSON.parse(str(withPcm(m.x, p => x.tinyasr_session_push(S, p, m.x.length))));
      if (out.length) postMessage({ type: "events", id: sid, ev: out });
    } else if (m.type === "stop") {
      if (S && m.finish) postMessage({ type: "events", id: sid, ev: JSON.parse(str(x.tinyasr_session_finish(S))), last: true });
      drop();
    }
  } catch (err) { postMessage({ type: "error", text: String(err && err.message || err) }); }
};
