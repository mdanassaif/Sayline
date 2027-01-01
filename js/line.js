// The line: the "Rhythm" row. Above it stand the hills of the recorded voice reading the sentence, high
// where it is loud; the learner's voice grows below it, as a reflection, so that the two rhythms can be compared.
// A shape is a list of loudnesses (0..1), one for every 10 ms.
const STEP = 3;          // px between two points of a hill
const RATE = 100;        // loudnesses a second
const QUIET = 0.012;     // below this the microphone hears no voice
const REST = 45;         // a pause in speaking is drawn at most this long

function loudness(x, rate) {
  const n = Math.round(rate / RATE), out = [];
  for (let i = 0; i + n <= x.length; i += n) { let e = 0; for (let k = i; k < i + n; k++) e += x[k] * x[k]; out.push(Math.sqrt(e / n)); }
  const top = Math.max(1e-4, ...out);
  return out.map(v => v / top);
}
// How much of the speaking is done (0..1), for every 10 ms of a recording: it stands still in a pause.
export function spoken(x, rate) {
  let sum = 0;
  const upTo = loudness(x, rate).map(v => v > .06 ? ++sum : sum);
  return upTo.map(v => v / (sum || 1));
}
// Samples as loudnesses, without the silence around them.
export function shape(x, rate) {
  const loud = loudness(x, rate), a = loud.findIndex(v => v > .06), b = loud.findLastIndex(v => v > .06);
  return a < 0 ? [] : loud.slice(a, b + 1);
}

export function makeLine(canvas) {
  const g = canvas.getContext("2d");
  let model = [], mine = [], top = .05, silent = 0, over = false, missed = false, asked = 0, sweep = null;
  const css = n => getComputedStyle(canvas).getPropertyValue(n).trim();
  const redraw = () => { asked ||= requestAnimationFrame(draw); };

  // the hills of a shape laid from x0 to x1, up (1) or down (-1) from the line, shown between from and to
  function hills(list, x0, x1, H, up, color, from, to) {
    if (list.length < 2 || x1 <= x0) return;
    const n = Math.max(2, Math.round((x1 - x0) / STEP)), mid = H / 2, r = 3, at = [];
    const even = list.map((_, p) => {  // smoothed over 70 ms: syllables stand out, single vibrations don't
      let sum = 0, w = 0;
      for (let k = -r; k <= r; k++) { const q = r + 1 - Math.abs(k); sum += (list[p + k] ?? 0) * q; w += q; }
      return sum / w;
    });
    for (let i = 0; i <= n; i++) {
      const p = i / n * (list.length - 1), a = Math.floor(p), v = even[a] + ((even[a + 1] ?? even[a]) - even[a]) * (p - a);
      at.push([x0 + (x1 - x0) * i / n, mid - up * Math.min(1, v * 1.12) * (mid - 2)]);
    }
    g.save(); g.beginPath(); g.rect(from, 0, to - from, H); g.clip();
    g.beginPath(); g.moveTo(x0, mid);
    for (let i = 1; i < at.length; i++) { const [px, py] = at[i - 1], [x, y] = at[i]; g.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); }
    g.lineTo(x1, mid); g.closePath(); g.fillStyle = color; g.fill(); g.restore();
  }
  function draw() {
    asked = 0;
    const W = canvas.clientWidth, H = canvas.clientHeight, d = Math.min(3, devicePixelRatio || 1);
    if (!W) return;
    if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); }
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
    const L = 0, R = W, faint = css("--edge"), ink = css("--good"), text = css("--text");
    const bar = (color, to) => { g.fillStyle = color; g.fillRect(0, H / 2 - 1, to, 2); };
    g.globalAlpha = .55; hills(model, L, R, H, 1, faint, 0, W); g.globalAlpha = 1;
    // live, a second of the learner's is as wide as one of the voice's (a little less, to leave room); once done, both fill the line
    const whole = over ? mine.length : Math.max(mine.length, (model.length || 250) * 1.25);
    const end = L + (R - L) * mine.length / whole, own = mine.map(v => v / top), color = missed ? css("--bad") : ink;
    const at = sweep?.at() ?? null, x = at == null ? 0 : L + (R - L) * Math.min(1, at);
    if (sweep && at == null) sweep = null;
    canvas.classList.toggle("quiet", !mine.length && !sweep);  // nothing said or played yet: no line
    g.globalAlpha = sweep?.mine ? .3 : 1;
    hills(own, L, end, H, -1, color, 0, W);
    g.globalAlpha = 1;
    if (sweep) { sweep.mine ? hills(own, L, end, H, -1, color, 0, x) : hills(model, L, R, H, 1, text, 0, x); redraw(); }
    bar(faint, W);
  }
  new ResizeObserver(redraw).observe(canvas);

  return {
    redraw,
    model(list) { model = list; redraw(); },
    clear() { mine = []; top = .05; silent = 0; over = missed = false; sweep = null; redraw(); },
    // 16 kHz samples from the microphone
    hear(x) {
      for (let i = 0; i + 160 <= x.length; i += 160) {
        let e = 0; for (let k = i; k < i + 160; k++) e += x[k] * x[k];
        const v = Math.sqrt(e / 160);
        if (v > QUIET) { if (over) { mine = []; top = .05; over = missed = false; } silent = 0; } else silent++;
        if (over || (!mine.length && v <= QUIET) || silent > REST) continue;
        mine.push(v); top = Math.max(top, v);
        if (mine.length > 6000) mine.shift();
      }
      redraw();
    },
    done(good) { while (mine.length && mine[mine.length - 1] <= QUIET) mine.pop(); over = true; missed = !good; redraw(); },
    // follows something being played: at() is how far it is, 0..1, or null when it is over
    follow(at, own) { sweep = { at, mine: own }; redraw(); },
    get size() { return { model: model.length, mine: mine.length }; },
  };
}
