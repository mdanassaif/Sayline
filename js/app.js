// Sayline: a sentence, a microphone, and words that turn green when they are understood.
import { LANGS, MEANING_LANGS, langById } from "./langs.js";
import { prepare, judge, attempt, soundSame, unspaced } from "./match.js";
import { engine, microphone } from "./engine.js";
import { drawProgress } from "./progress.js";
import { makeLine, shape, spoken } from "./line.js";

const $ = id => document.getElementById(id);
const WINDOW = 10;   // the last sentences at a level that count toward the next one
const NEED = 8;      // of them understood at the first try: the next level opens
const AGAIN = 3;     // a sentence missed at the first try comes back after this many others
const PAUSE = 900;   // ms a finished sentence stays before the next (the microphone is not heard meanwhile)
const LENGTHS = ["Very short", "Short", "Medium", "Long", "Longest"];  // what the levels are
const LOOK = 2800;   // ms it stays when something more was heard inside it, long enough to read what
const touch = matchMedia("(pointer: coarse)").matches;

const store = {
  get(k, d) { try { const v = localStorage.getItem("sayline." + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("sayline." + k, JSON.stringify(v)); } catch {} },
};
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fresh = () => ({ level: 0, recent: [], words: [], pace: [], streak: 0, best: 0, top: 0, days: {}, right: {}, done: {}, again: [], hard: {} });
const goal = () => store.get("goal", 20);      // sentences a day
const goesOn = () => store.get("auto", true);  // the next sentence comes by itself

let lang = null, levels = null, same = null, P = null;   // the language, its sentences, sound equality, progress
let cur = null;                                          // { row, level, target, tries, passed, back }
let mic = null, listening = false, hearing = false;      // hearing: microphone audio goes to the recogniser
let timer = 0, meaningIn = null, meanings = null, choosing = 0;
let view = "", focus = false;                            // focus: only sentences with a hard word in them
let past = [];                                           // the sentences before this one, for "previous"
let kept = [];                                           // the words of this try from before a pause
let take = [], mine = null;                              // what the microphone gave for this try; the last finished try

const line = makeLine($("line"));

// ---------- hard words ----------
// A word missed at the first try is kept until it was right a few times: P.hard[key] = [times still to get right, the word]
const bare = t => t.normalize("NFC").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}\p{M}]+$/gu, "");
const keyOf = t => bare(t).toLocaleLowerCase();
const hardWords = () => Object.entries(P.hard).sort((a, b) => b[1][0] - a[1][0]).map(([key, [n, text]]) => ({ key, n, text }));
const wordsIn = new WeakMap();
function hasHard(row) {
  if (!wordsIn.has(row)) wordsIn.set(row, prepare(row[0], lang.id, row[3]).units.filter(u => !u.none).map(u => keyOf(u.text)));
  return wordsIn.get(row).some(k => P.hard[k]);
}
function learnHard(r) {
  if (!r.right && r.total > 2) return;  // nothing of it was understood: something else was said, not a hard word
  cur.target.units.forEach((u, i) => {
    const k = u.none ? "" : keyOf(u.text);
    if (!k) return;
    const h = P.hard[k];
    if (r.ok[i] === false) P.hard[k] = [Math.min(6, (h?.[0] || 0) + 2), h?.[1] || bare(u.text)];
    else if (h && --h[0] <= 0) delete P.hard[k];
  });
}
function setFocus(on) {
  focus = on && hardWords().length > 0;
  stats(); skip();
}

// ---------- sentence ----------
// -> [sentence, its level]
function pickRow() {
  if (focus) {
    const seen = past.slice(-3);
    const all = levels.slice(0, P.level + 1).flatMap((l, i) => l.filter(hasHard).map(r => [r, i]));
    const other = all.filter(([r]) => r !== cur?.row && !seen.some(c => c.row === r));
    const from = other.length ? other : all;
    if (from.length) return from[Math.floor(Math.random() * from.length)];
    focus = false; stats();
  }
  let pool = levels[P.level];
  // English with a meaning language chosen: the sentences that have a meaning in it, when there are enough
  const withMeaning = lang.id === "en" && meanings ? pool.filter(r => meanings[r[2]]) : [];
  if (withMeaning.length >= 8) pool = withMeaning;
  P.again = P.again.filter(a => a[1] === P.level && pool.some(r => r[2] === a[0]));
  for (const a of P.again) a[2]--;
  const due = P.again.findIndex(a => a[2] <= 0);
  if (due >= 0) { const [id] = P.again.splice(due, 1)[0]; return [pool.find(r => r[2] === id), P.level]; }
  let done = P.done[P.level] ||= [];
  let left = pool.filter(r => !done.includes(r[2]) && r !== cur?.row);
  if (!left.length) { done.length = 0; left = pool.filter(r => r !== cur?.row); }
  return [left[Math.floor(Math.random() * left.length)] || pool[0], P.level];
}

function next() {
  if (cur) { past.push(cur); if (past.length > 30) past.shift(); }
  const [row, level] = pickRow();
  show({ row, level, target: prepare(row[0], lang.id, row[3]), tries: 0 });
}
function show(c) {
  clearTimeout(timer);
  cur = c; mine = null; line.clear();
  const el = $("sentence");
  el.className = ""; el.lang = lang.voice; el.dir = lang.rtl ? "rtl" : "ltr";
  // scripts and letters the reading typeface doesn't have are set in the plain one
  el.classList.toggle("plain", lang.plain || /[^\u0000-\u052F\u1E00-\u206F]/.test(cur.row[0]));
  el.classList.toggle("voiced", canSpeak());
  el.replaceChildren();
  for (const u of cur.target.units) {
    if (u.gap) { const g = document.createElement("span"); g.className = "gap"; g.textContent = " "; el.append(g); }
    const s = document.createElement("span");
    s.className = "u";
    if (u.say) {  // a reading over the characters it belongs to
      const ruby = document.createElement("ruby"), rt = document.createElement("rt");
      rt.textContent = u.say; ruby.append(u.text, rt); s.append(ruby);
    } else s.textContent = u.text;
    el.append(s);
  }
  paint([], false);
  $("heard").hidden = true;
  $("source").hidden = view !== "practice"; $("source").href = "https://tatoeba.org/en/sentences/show/" + cur.row[2];
  $("k-prev").disabled = !past.length;
  $("k-me").disabled = true;
  getClip(); voiceState();
  showMeaning();
}

// colours the units that were understood; final: also marks those that were not
function paint(ok, final) {
  const els = $("sentence").querySelectorAll(".u"), units = cur.target.units;
  const said = i => { for (let k = i; k >= 0; k--) if (!units[k].none) return ok[k]; for (let k = i; k < units.length; k++) if (!units[k].none) return ok[k]; };
  // the word to say now: the first one after the last that was understood
  let now = -1;
  if (!final) { now = units.findLastIndex((u, i) => ok[i] === true) + 1; while (now < units.length && units[now].none) now++; }
  els.forEach((el, i) => {
    el.classList.toggle("now", i === now);
    const v = units[i].none ? said(i) : ok[i];  // punctuation follows the word it stands with
    el.classList.toggle("lit", v === true);
    el.classList.toggle("miss", final && v === false && !units[i].none);
  });
}

function showMeaning() {
  const el = $("meaning"), row = cur?.row;
  if (!row) return;
  const text = lang.id === "en" ? (meanings && meanings[row[2]]) || "" : row[1];
  el.replaceChildren(...(lang.id === "en" ? [meaningButton()] : []), ...(text ? [Object.assign(document.createElement("span"), { textContent: text, dir: "auto" })] : []));
  el.classList.toggle("off", !store.get("meaning", true));
}
function meaningButton() {
  const b = document.createElement("button"), l = meaningIn && langById(meaningIn);
  b.type = "button"; b.className = "tile"; b.ariaLabel = `Meaning in ${l ? l.name : "another language"}. Change`;
  b.append(l ? l.own : "Meaning in", document.createRange().createContextualFragment('<svg aria-hidden="true"><use href="icons.svg#chevron-down"/></svg>'));
  b.onclick = () => openPicker(true);
  return b;
}
async function chooseMeaning(id) {
  store.set("meaningIn", id);
  await loadMeanings(id);
  meanings && cur && !cur.passed && !meanings[cur.row[2]] ? skip() : showMeaning();  // not every sentence has a meaning in every language
}
async function loadMeanings(id) {
  meaningIn = id || null; meanings = null;
  if (!id) return;
  try { meanings = await (await fetch(`data/en-meaning/${id}.json`)).json(); } catch {}
}

// ---------- listening ----------
function status(text, on = false) { $("status-text").textContent = text; $("status").classList.toggle("on", on); }
const idle = () => status(cur?.passed ? "Understood. Go on to the next one." : touch ? "Tap Start and read it aloud." : "Press Space and read it aloud.");

function onEvents(ev) {
  if (!hearing || !cur) return;
  for (const e of ev) {
    if (e.type === "partial") {
      const words = [...e.open, ...e.tail];
      if (!words.length) continue;
      const alone = judge(cur.target, words, same, true), both = kept.length ? judge(cur.target, [...kept, ...words], same, true) : alone;
      const r = alone.right > both.right ? alone : both;
      $("heard").hidden = true;
      paint(r.ok, false);
      status("Listening", true);
      if (r.done) return passed(r === alone ? words : [...kept, ...words], r);
    } else if (e.type === "commit" && e.words.length) {
      const { state, words, r } = attempt(cur.target, kept, e.words, same);
      if (state === "passed") return passed(words, r);
      kept = state === "begun" ? words : [];
      if (state === "missed") { missed(words, r); continue; }
      $("heard").hidden = true;
      paint(r.ok, false);
      status("Good so far. Go on.", true);
    }
  }
}

// what the first try at a sentence adds to the figures
function firstTry(r, good) {
  learnHard(r);
  const d = today(), t = P.right[d] ||= [0, 0]; t[0] += r.right; t[1] += r.total;
  P.words.push([r.right, r.total]); if (P.words.length > 50) P.words.shift();
  if (cur.level === P.level) { P.recent.push(good); if (P.recent.length > WINDOW) P.recent.shift(); }
  P.streak = good ? P.streak + 1 : 0; P.best = Math.max(P.best, P.streak);
  if (!good) P.again.push([cur.row[2], cur.level, AGAIN + 1]);
}

function passed(words, r) {
  hearing = false;
  if (!cur.tries && !cur.back) firstTry(r, true);
  cur.passed = true; line.done(true);
  const said = words.filter((w, i) => r.heard[i] !== "out" && Number.isFinite(w.start) && Number.isFinite(w.end));
  keepTake(said);
  const secs = said.length ? said[said.length - 1].end - said[0].start : 0;
  if (secs > 0.4) { P.pace.push(r.total / secs * 60); if (P.pace.length > 20) P.pace.shift(); }
  P.days[today()] = (P.days[today()] || 0) + 1;
  const done = P.done[cur.level] ||= []; if (!done.includes(cur.row[2])) done.push(cur.row[2]);
  let up = false;
  if (P.recent.filter(Boolean).length >= NEED && P.level < levels.length - 1) { P.level++; P.top = Math.max(P.top, P.level); P.recent = []; up = true; }
  save();
  paint(r.ok, true);
  $("sentence").classList.add("passed");
  // a word that isn't in the sentence was said inside it ("I don't like" for "I like"): understood, but shown
  const more = r.extra.some(Boolean);
  if (more) {
    // the sentence as it was heard: without a false start before it, or what the recogniser guessed after it
    const a = r.heard.indexOf("ok"), b = r.heard.lastIndexOf("ok");
    showHeard(a < 0 ? words : words.slice(a, b + 1), i => r.extra[a < 0 ? i : a + i] ? "bad" : "ok");
  } else $("heard").hidden = true;
  const note = more ? "Understood, but more was heard than is written." : "Understood.";
  const met = P.days[today()] === goal();
  status((up ? `Level ${P.level + 1} is open: longer sentences.` : met ? `That's your ${goal()} for today.` : note) + (goesOn() ? "" : touch ? " Tap Next to go on." : " Press → to go on."), listening);
  stats();
  $("k-skip").children[1].textContent = "Next";
  goOn(Math.max(up || met ? PAUSE * 2 : PAUSE, more ? LOOK : 0));
}
// after a sentence was understood: the next one, unless the learner wants to say when
function goOn(ms) { clearTimeout(timer); if (goesOn()) timer = setTimeout(skip, ms); }

// The sound of a finished try, for "Hear me". Only in memory, and only until the next sentence.
function keepTake(said) {
  const all = new Float32Array(take.reduce((n, x) => n + x.length, 0));
  take.reduce((o, x) => (all.set(x, o), o + x.length), 0);
  const secs = all.length / 16000, a = said[0]?.start, b = said[said.length - 1]?.end;
  mine = a >= 0 && b > a && b <= secs + 1 ? all.slice(Math.max(0, a - .35) * 16000, (b + .45) * 16000) : all;
  $("k-me").disabled = !mine.length;
}

// what was heard, under the sentence. mark(i): "ok" | "bad" (not what the sentence has) | "out" (said outside it)
function showHeard(words, mark) {
  const el = $("heard");
  el.hidden = false; el.dir = lang.rtl ? "rtl" : "ltr";
  el.replaceChildren("Heard: ");
  words.forEach((w, i) => {
    if (i && !w.join) el.append(" ");
    const m = mark(i), s = document.createElement(m === "bad" ? "b" : m === "out" ? "em" : "span");
    s.textContent = w.text; el.append(s);
  });
}

function missed(words, r) {
  if (!cur.tries && !cur.back) firstTry(r, false);
  keepTake(words.filter(w => Number.isFinite(w.start) && Number.isFinite(w.end)));
  cur.tries++; line.done(false);
  save(); stats();
  paint(r.ok, true);
  showHeard(words, i => r.heard[i]);
  status(cur.tries >= 3 ? (canSpeak() ? "Listen to it, or skip this one." : "Try once more, or skip this one.") : "Not quite. Say it again.", true);
}

function listen() {
  engine.start(lang.model, lang.code, onEvents, text => status("Something went wrong: " + text));
  hearing = true; take = []; kept = []; if (!cur.tries || cur.passed) line.clear();
  if (cur.passed) { cur.passed = false; paint([], false); }
  $("k-skip").children[1].textContent = "Skip";
  status("Listening", true);
}

async function startMic() {
  if (!lang || !cur) return;
  if (!engine.isLoaded(lang.model)) return status(`Still getting ${lang.name} ready…`);
  try {
    mic = await microphone((x, level) => {
      $("meter").firstElementChild.style.transform = `scaleX(${level.toFixed(2)})`;
      if (!hearing) return;
      line.hear(x);
      take.push(x.slice()); if (take.length > 1500) take.shift();  // a minute at most
      engine.push(x);
    }, () => status("No sound is coming from the microphone. Check that it isn't muted.", true));
  } catch (err) {
    return status(err.name === "NotAllowedError" ? "The microphone is blocked. Allow it for this page, then try again." : "No microphone: " + err.message);
  }
  if (view !== "practice" || !cur) { mic.close(); mic = null; return; }  // left while the browser was asking
  listening = true;
  micButton();
  listen();
}
function stopMic() {
  if (!listening) return;
  listening = hearing = false;
  mic?.close(); mic = null;
  engine.stop();
  micButton();
  idle();
}
function micButton() {
  $("k-mic").children[1].textContent = listening ? "Stop" : "Start";
  $("k-mic").querySelector("use").setAttribute("href", "icons.svg#" + (listening ? "square" : "mic"));
}
const toggleMic = () => listening ? stopMic() : startMic();

function skip() {
  if (!cur) return;
  quiet();
  next();
  begin();
}
function previous() {
  if (!cur || !past.length) return;
  quiet();
  show({ ...past.pop(), tries: 0, passed: false, back: true });  // read again: it no longer counts as a first try
  begin();
}
function begin() {
  $("k-skip").children[1].textContent = "Skip";
  if (listening) listen(); else idle();
}

// ---------- reading the sentence out ----------
// Most languages have a recording of every sentence (tools/make-voices.py). A single word, and what has no recording,
// is read by the device's own voice.
const recorded = fetch("voice/index.json").then(r => r.ok ? r.json() : {}).catch(() => ({}));
let missing = null;   // the sentences of this language without a recording; null: it has none at all
let clip = null;      // this sentence's recording: { url } once it is here
function getClip() {
  if (clip?.url) URL.revokeObjectURL(clip.url);
  clip = null; line.model([]);
  if (!cur || !missing || missing.has(cur.row[2])) return;
  const c = clip = {};
  const url = `voice/${lang.id}/${cur.row[2]}.ogg`;
  // a moment later: a sentence that is only skipped past needs no recording
  c.ready = new Promise(go => setTimeout(go, 250)).then(() => { if (clip !== c) throw 0; return fetch(url); }).then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); })
    .then(b => { if (clip === c) { c.url = URL.createObjectURL(b); drawVoice(c, b); } })
    .catch(() => { if (clip === c) { clip = null; voiceState(); } });
}
async function drawVoice(c, blob) {  // the line takes the shape of the recording
  try {
    const a = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(await blob.arrayBuffer());
    c.spoken = spoken(a.getChannelData(0), a.sampleRate);
    if (clip === c) line.model(shape(a.getChannelData(0), a.sampleRate));
  } catch {}
}
// macOS lists its novelty and robot voices first: they are never the right one to learn from
const ROBOT = /^(eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|albert|bad news|bahh|bells|boing|bubbles|cellos|fred|good news|jester|junior|kathy|organ|ralph|superstar|trinoids|whisper|wobble|zarvox)\b/i;
const rank = v => (ROBOT.test(v.name) ? -10 : 0) + (/premium|natural|neural|siri/i.test(v.name) ? 3 : /enhanced/i.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0);
function voice() {
  const vs = speechSynthesis.getVoices(), tag = lang.voice.toLowerCase(), base = tag.split("-")[0];
  const norm = v => v.lang.replace("_", "-").toLowerCase();
  // Chinese and Cantonese share a language tag: only the exact region is the right voice
  const best = list => list.sort((a, b) => rank(b) - rank(a))[0];
  return best(vs.filter(v => norm(v) === tag)) || (base === "zh" ? null : best(vs.filter(v => norm(v).split("-")[0] === base))) || null;
}
const canSpeak = () => "speechSynthesis" in window && !!lang && !!voice();
// ---- playing something: the microphone must not hear it, and nothing moves on until it is over
let playing = 0, player = null, sound = null;
// the line under the words goes along with the voice: it stands under units from..to; without them, back to the learner's word
let readAt = -1;
function reading(from = -1, to = from) {
  if (from === readAt) return;
  readAt = from;
  $("sentence").classList.toggle("reading", from >= 0);
  $("sentence").querySelectorAll(".u").forEach((el, i) => el.classList.toggle("say", from >= 0 && i >= from && i <= to));
}
// a recording doesn't say where its words are: the word is the one as far into the letters as the voice is into its speaking
function readShare(share) {
  const { units, row } = cur.target;
  reading(Math.max(0, units.findLastIndex(u => !u.none && u.from <= share * row.length)));
}
// the device's voice says which characters it is at
function readChars(at, length) {
  let pos = 0, from = -1, to = -1;
  cur.target.units.forEach((u, i) => {
    const p = cur.row[0].indexOf(u.text, pos); if (p < 0) return;
    pos = p + u.text.length;
    if (!u.none && pos > at && (from < 0 || p < at + length)) { if (from < 0) from = i; to = i; }
  });
  if (from >= 0) reading(from, to);
}
function quiet() {
  playing++;
  reading();
  window.speechSynthesis?.cancel();
  player?.close(); player = null;
  sound?.pause(); sound = null;
}
function play(start) {
  quiet();
  clearTimeout(timer);
  hearing = false;
  if (listening) engine.stop();
  const me = playing;
  start(() => {
    if (me === playing) reading();
    setTimeout(() => {
      if (me !== playing || !cur || view !== "practice") return;
      if (cur.passed) goOn(PAUSE); else if (listening) listen();
    }, 350);
  }, () => me === playing);
}
function speak(text, rate = 0.85, whole = false) {  // whole: it is the sentence, not a word of it
  if (!canSpeak()) return;
  play((over, still) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice(); u.lang = u.voice.lang; u.rate = rate;
    u.onend = u.onerror = over;
    if (whole) {
      let told = false;
      u.onboundary = e => { if (still() && e.name !== "sentence") { told = true; readChars(e.charIndex, e.charLength || 1); } };
      // some voices never say where they are: then about 14 letters a second
      u.onstart = () => { const t = performance.now(); (function step() { if (told || !still() || ended) return; readShare(Math.min(1, (performance.now() - t) / 1000 * 14 * rate / cur.target.row.length)); requestAnimationFrame(step); })(); };
      let ended = false; u.onend = u.onerror = () => { ended = true; over(); };
    }
    speechSynthesis.speak(u);
  });
}
function speakSentence(slow) {
  if (!cur) return;
  const c = clip, rate = slow ? 0.5 : 0.85;
  if (!c && !canSpeak()) return status(`No sound for this sentence: it has no recording yet, and this device has no ${lang.name} voice.`, listening);
  if (!c) return speak(cur.row[0], rate, true);
  play(async (over, still) => {
    await c.ready;
    if (!still()) return;
    if (!c.url) return speak(cur.row[0], rate, true);
    const a = sound = new Audio(c.url);
    a.playbackRate = slow ? 0.65 : 1;  // the pitch stays
    a.onended = over;
    line.follow(() => sound === a && !a.ended ? a.currentTime / (a.duration || 9) : null);
    (function step() {
      if (sound !== a || a.ended) return;
      if (a.currentTime) readShare(c.spoken ? c.spoken[Math.min(c.spoken.length - 1, Math.floor(a.currentTime * 100))] : a.currentTime / (a.duration || 9));
      requestAnimationFrame(step);
    })();
    // a browser that can't play the recording: the device's voice
    a.play().catch(() => { if (still()) { clip = null; voiceState(); speak(cur.row[0], rate, true); if (!canSpeak()) over(); } });
  });
}
function hearMyself() {
  if (!mine?.length) return;
  play(over => {
    player = new AudioContext();
    const b = player.createBuffer(1, mine.length, 16000), n = player.createBufferSource(), g = player.createGain();
    b.copyToChannel(mine, 0);
    g.gain.value = Math.min(8, .8 / Math.max(.05, mine.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));  // the microphone is recorded as it is: often quiet
    n.buffer = b; n.connect(g).connect(player.destination); n.onended = over; n.start();
    const p = player, t = p.currentTime; line.follow(() => player === p && p.currentTime - t < mine?.length / 16000 ? (p.currentTime - t) / (mine.length / 16000) : null, true);
  });
}
function voiceState() {
  const word = canSpeak(), ok = word || !!clip;
  // without a voice the buttons stay, and say why nothing is heard
  for (const b of [$("k-listen"), $("k-slow")]) b.classList.toggle("off", !ok);
  $("sentence").classList.toggle("voiced", word);
}
if ("speechSynthesis" in window) speechSynthesis.addEventListener?.("voiceschanged", () => { voiceState(); if (levels) stats(); });

// ---------- progress ----------
const save = () => store.set("p." + lang.id, P);
const average = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
function tile(text, cls = "") { const b = document.createElement("button"); b.type = "button"; b.className = "tile " + cls; b.textContent = text; return b; }
function hardTiles(list) {
  return list.map(h => {
    const b = tile(h.text); b.lang = lang.voice; b.disabled = !canSpeak();
    b.title = `Get it right ${h.n} more ${h.n === 1 ? "time" : "times"}.` + (canSpeak() ? " Click to hear it." : "");
    b.onclick = () => { speak(h.text); b.blur(); };
    return b;
  });
}
function stats() {
  const n = P.days[today()] || 0;
  $("s-today").textContent = n >= goal() ? `${n} today ✓` : `${n} of ${goal()} today`;
  $("goal-bar").firstElementChild.style.width = Math.min(100, 100 * n / goal()) + "%";
  $("levels").replaceChildren(...levels.map((_, i) => {
    const b = tile(i + 1, (i === P.level ? "cur " : "") + (i > P.top ? "shut" : ""));
    b.ariaLabel = `Level ${i + 1}` + (i > P.top ? ", not reached yet" : "");
    if (i === P.level) b.setAttribute("aria-current", "true");
    b.title = i > P.top ? "Not reached yet. Click to jump to it." : `Level ${i + 1}`;
    b.onclick = () => { setLevel(i); $("levels").children[i].blur(); };
    return b;
  }));
  const got = Math.min(NEED, P.recent.filter(Boolean).length), more = P.level < levels.length - 1;
  $("lv-bar").replaceChildren(...Array.from({ length: more ? NEED : 0 }, (_, i) => { const b = document.createElement("i"); if (i < got) b.className = "on"; return b; }));
  $("lv-text").textContent = more ? `${got} of ${NEED} understood at the first try. Then level ${P.level + 2} opens.` : "This is the top level.";
  const length = (LENGTHS[P.level] || "") + " sentences";
  $("lv-now").firstElementChild.textContent = `Level ${P.level + 1}`; $("lv-now").lastElementChild.textContent = length;
  $("p-length").textContent = length.toLowerCase();
  $("lv-now").title = "Click to change the level.";
  $("p-level").textContent = P.level + 1;
  $("focus").hidden = !focus;
}
function setLevel(to) {
  if (to === P.level && !focus) return;
  if (to !== P.level) P.recent = [];
  P.level = to; P.top = Math.max(P.top, to); focus = false;
  save(); stats(); skip(); go("practice");
}

// Start over: this language's figures and level back to the beginning. Asked twice, as it can't be undone.
let sure = 0;
function startOver() {
  if (!levels) return;
  const b = $("k-reset"), label = b.lastElementChild;
  clearTimeout(sure);
  if (!b.classList.contains("sure")) {
    b.classList.add("sure"); label.textContent = `Clear your ${lang.name} progress?`;
    sure = setTimeout(() => { b.classList.remove("sure"); label.textContent = "Start over"; }, 4000);
    return;
  }
  b.classList.remove("sure"); label.textContent = "Start over";
  P = fresh(); focus = false; past = []; cur = null;
  save(); stats(); next(); idle(); progress();
}

// ---------- choosing a language ----------
async function choose(id, open = true) {
  const l = langById(id);
  if (!l) return;
  const turn = ++choosing;
  hush();
  lang = l; cur = null; levels = null; past = []; focus = false;
  store.set("lang", id);
  store.set("recent", [id, ...store.get("recent", []).filter(x => x !== id)].slice(0, 6));
  P = { ...fresh(), ...store.get("p." + id, {}) };
  $("lang-name").textContent = l.name; $("lang-own").textContent = l.own === l.name ? "" : l.own; $("lang-btn").title = `${l.name} · ${l.own}: change the language`;
  if (open) go("practice"); else route();
  $("sentence").replaceChildren(); $("meaning").replaceChildren(); $("heard").hidden = true;
  status(`Getting ${l.name} ready…`);
  voiceState();
  try {
    const [data, table, , has] = await Promise.all([
      fetch(`data/${id}.json`).then(r => r.json()),
      l.sound ? fetch(`data/sound-${id}.json`).then(r => r.json()) : null,
      id === "en" ? loadMeanings(store.get("meaningIn", MEANING_LANGS.includes(navigator.language?.slice(0, 2)) ? navigator.language.slice(0, 2) : "")) : null,
      recorded,
    ]);
    if (turn !== choosing) return;
    missing = has[id] ? new Set(has[id]) : null;
    levels = data.levels; same = table && soundSame(table);
  } catch { if (turn === choosing) status(`Could not load the ${l.name} sentences. Check the connection and reload.`); return; }
  P.level = Math.min(P.level, levels.length - 1); P.top = Math.max(P.top, P.level);
  stats(); next(); progress();
  const bar = $("dl");
  try {
    await engine.model(l.model, (got, total) => {
      if (turn !== choosing) return;
      bar.hidden = false; bar.firstElementChild.style.width = (100 * got / total).toFixed(1) + "%";
      status(`Getting the ${l.name} listener, one time: ${(got / 1e6).toFixed(0)} of ${(total / 1e6).toFixed(0)} MB`);
    });
  } catch (err) {
    if (turn === choosing) { bar.hidden = true; status(`Could not get the ${l.name} listener (${err.message}). Reload to try again.`); }
    return;
  }
  if (turn !== choosing) return;
  bar.hidden = true;
  idle();
  keepOffline();
}

const picker = $("picker");
let forMeaning = false;  // the same window chooses the language to learn, and the one the meanings are in
function fillPicker(q = "") {
  q = q.trim().toLowerCase();
  const from = forMeaning ? LANGS.filter(l => MEANING_LANGS.includes(l.id)) : LANGS, now = forMeaning ? meaningIn : lang?.id;
  const hits = from.filter(l => !q || l.name.toLowerCase().includes(q) || l.own.toLowerCase().includes(q) || l.id === q);
  const list = $("lang-list");
  list.replaceChildren(...hits.map(l => {
    const li = document.createElement("li"), b = document.createElement("button"), own = document.createElement("small");
    b.type = "button"; b.dataset.id = l.id; b.textContent = l.name;
    if (l.id === now) b.className = "cur";
    if (l.own !== l.name) { own.textContent = l.own; own.lang = l.voice; b.append(own); }
    li.append(b); return li;
  }));
  if (!hits.length) { const li = document.createElement("li"); li.className = "none"; li.textContent = "No language by that name."; list.append(li); }
}
const LEARN_NOTE = $("picker-note").textContent;
function openPicker(meaning = false) {
  forMeaning = meaning;
  recentLinks();
  picker.ariaLabel = meaning ? "Language of the meaning" : "Choose a language";
  $("search").placeholder = meaning ? "Show the meaning in…" : `Search ${LANGS.length} languages`;
  $("picker-note").textContent = meaning ? "The line under the sentence. M shows or hides it." : LEARN_NOTE;
  $("search").value = ""; fillPicker(); picker.showModal(); $("search").focus();
}
function pick(b) { if (!b) return; picker.close(); forMeaning ? chooseMeaning(b.dataset.id) : choose(b.dataset.id); }
$("lang-btn").onclick = () => openPicker();
$("picker-close").onclick = () => picker.close();
$("search").oninput = e => fillPicker(e.target.value);
$("search").onkeydown = e => { if (e.key === "Enter") pick($("lang-list").querySelector("button")); };
$("lang-list").onclick = e => pick(e.target.closest("button"));
picker.onclick = e => { if (e.target === picker) picker.close(); };

// ---------- controls ----------
$("k-mic").onclick = toggleMic;
$("k-listen").onclick = () => speakSentence();
$("k-slow").onclick = () => speakSentence(true);
$("k-me").onclick = hearMyself;
$("k-skip").onclick = skip;
$("k-prev").onclick = previous;
$("k-meaning").onclick = () => { store.set("meaning", !store.get("meaning", true)); showMeaning(); };
$("focus").onclick = () => setFocus(false);
$("sentence").onclick = e => {
  const el = e.target.closest(".u");
  if (!el || !cur || String(getSelection())) return;
  const u = cur.target.units[[...$("sentence").querySelectorAll(".u")].indexOf(el)];
  if (!u.none) speak(bare(u.text));
};
$("k-reset").onclick = startOver;
document.addEventListener("keydown", e => {
  if (picker.open || $("settings").open || e.metaKey || e.ctrlKey || e.altKey || !lang || $("practice").hidden || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (e.repeat) { if (k === " " || k.startsWith("arrow")) e.preventDefault(); return; }  // a key held down counts once
  if (k === " ") { e.preventDefault(); toggleMic(); }
  else if (k === "l") speakSentence();
  else if (k === "s") speakSentence(true);
  else if (k === "h") hearMyself();
  else if (k === "arrowleft") { e.preventDefault(); previous(); }
  else if (k === "arrowright" || k === "enter") { e.preventDefault(); skip(); }
  else if (k === "m") $("k-meaning").click();
  else if (k === "escape") stopMic();
});
document.querySelectorAll(".keys button, .tools button").forEach(b => b.addEventListener("click", () => b.blur()));  // Space stays the microphone
document.addEventListener("visibilitychange", () => { if (document.hidden) stopMic(); });

// ---------- settings ----------
const root = document.documentElement;
function look() {
  root.dataset.theme = store.get("theme", "dark"); root.dataset.size = store.get("size", "m");
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue("--bg").trim();
  line.redraw();
}
const OPTIONS = { goal: 20, auto: true, meaning: true, theme: "dark", size: "m" };
for (const [k, d] of Object.entries(OPTIONS)) $("o-" + k).onchange = e => {
  const v = e.target.value;
  store.set(k, typeof d === "number" ? +v : typeof d === "boolean" ? v === "true" : v);
  look();
  if (lang && levels) { stats(); showMeaning(); progress(); }
};
$("set-btn").onclick = () => {
  $("b-full").textContent = document.fullscreenElement ? "Turn off" : "Turn on";
  stopMic();
  for (const [k, d] of Object.entries(OPTIONS)) $("o-" + k).querySelector(`[value="${store.get(k, d)}"]`).checked = true;
  $("settings").showModal(); $("settings").focus();
};
$("settings-close").onclick = () => $("settings").close();
$("settings").onclick = e => { if (e.target === $("settings")) $("settings").close(); };
$("o-full").hidden = !document.fullscreenEnabled;
$("b-full").onclick = () => { document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen(); $("settings").close(); };

// ---------- pages ----------
// #home, #practice, #progress, #help. New visitors start at home; someone who already has a language in practice.
const VIEWS = ["home", "practice", "progress", "help"];
function hush() { stopMic(); clearTimeout(timer); quiet(); }
function route() {
  let v = location.hash.slice(1);
  if (!VIEWS.includes(v)) v = lang ? "practice" : "home";
  if (!lang && v !== "help") v = "home";
  if (v === view) return;
  hush();
  view = v;
  for (const id of VIEWS) $(id).hidden = id !== v;
  document.querySelectorAll("nav [data-view]").forEach(a => a.dataset.view === v ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  $("source").hidden = v !== "practice" || !cur;
  if (v === "home") $("home-go").textContent = lang ? `Continue with ${lang.name}` : "Choose a language";
  if (v === "home") demo();
  if (v === "practice" && cur) { if (cur.passed) next(); if (engine.isLoaded(lang.model)) begin(); }
  progress();
  scrollTo(0, 0);
}
function go(v) { if (location.hash !== "#" + v) history.pushState(null, "", "#" + v); route(); }
addEventListener("popstate", route);
addEventListener("hashchange", route);

function progress() {
  if (view !== "progress" || !P) return;
  const others = LANGS.map(l => ({ l, p: l === lang ? P : store.get("p." + l.id, null) })).filter(x => x.p);
  const pace = average(P.pace);
  drawProgress({ lang, P, pace: pace ? `${Math.round(pace)} ${unspaced(lang.id) ? "characters" : "words"}/min` : "–", goal: goal(), today: today(), hard: hardWords(), hardTiles, others, choose });
}
$("p-focus").onclick = () => { if (!levels) return; go("practice"); setFocus(true); };

function recentLinks() {
  const ids = store.get("recent", []).filter(id => id !== lang?.id && langById(id));
  $("recent").hidden = forMeaning || !ids.length;
  $("recent").replaceChildren("Recent", ...ids.slice(0, 4).map(id => Object.assign(document.createElement("button"), { type: "button", className: "link", textContent: langById(id).name, onclick: () => { picker.close(); choose(id); } })));
}

// ---------- main page ----------
const QUICK = ["en", "es", "fr", "de", "ja", "ko", "hi", "ar", "zh", "pt", "it"];  // with "All" three even rows
$("headline").replaceChildren(...$("headline").textContent.split(" ").flatMap((w, i) => {
  const s = document.createElement("span"), g = document.createElement("span");
  s.className = "w"; s.textContent = w; s.style.setProperty("--i", i); g.textContent = " ";
  return i ? [g, s] : [s];
}));
// what the face says: a sentence whose words light up one after another, then one in the next language
const SAYS = [["es", "¿Cómo te llamas?"], ["hi", "आप कैसे हैं?"], ["fr", "Je parle français."], ["ja", "お元気 ですか？"], ["ar", "كيف حالك؟"], ["de", "Wie geht es dir?"]];
let saying = 0, sayTimer = 0;
function demo() {
  clearTimeout(sayTimer);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches, [id, text] = SAYS[saying++ % SAYS.length], el = $("demo");
  el.lang = id; el.dir = langById(id).rtl ? "rtl" : "ltr";
  const words = text.split(" ").map(w => Object.assign(document.createElement("span"), { textContent: w, className: still ? "lit" : "" }));
  el.replaceChildren(...words.flatMap((w, i) => i && !unspaced(id) ? [" ", w] : [w]));
  if (still) return;
  let n = 0;
  (function step() {
    if (view !== "home") return;
    sayTimer = n > words.length ? setTimeout(demo, 1300) : setTimeout(() => { words[n - 1]?.classList.add("lit"); n++; step(); }, n ? 420 : 500);
  })();
}
function quick(name, own, onclick) {
  const b = Object.assign(document.createElement("button"), { type: "button", textContent: name, onclick });
  if (own !== name) b.append(Object.assign(document.createElement("small"), { textContent: own }));
  return b;
}
$("quick").replaceChildren(...QUICK.map(id => quick(langById(id).name.replace(" (Mandarin)", ""), langById(id).own, () => choose(id))),
  quick(`All ${LANGS.length} languages`, "→", () => openPicker()));
$("home-go").onclick = () => lang ? go("practice") : openPicker();
$("no-count").onclick = e => { e.preventDefault(); try { localStorage.setItem("_hb_ignore", "1"); } catch {} e.target.replaceWith("You are not counted from your next visit on."); };
$("credits-link").onclick = e => { e.preventDefault(); go("help"); $("credits").scrollIntoView(); };
$("brand").onclick = e => { e.preventDefault(); go("home"); };

// ---------- stars on GitHub ----------
// The last known number at once, then today's. Without either there is only the link.
function stars(n) {
  if (!Number.isInteger(n)) return;
  const text = n < 1000 ? n : (n / 1000).toFixed(n < 10000 ? 1 : 0) + "k";
  for (const b of document.querySelectorAll(".stars .count")) { b.lastElementChild.textContent = text; b.hidden = false; }
}
stars(store.get("stars", null));
fetch("api/stars").then(r => r.json()).then(d => { if (Number.isInteger(d.stars)) { stars(d.stars); store.set("stars", d.stars); } }).catch(() => {});

// ---------- offline ----------
// The service worker keeps the page's own files; the models are kept by engine.js. What was loaded before the
// worker was there is handed to it once a language is ready.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
function keepOffline() {
  navigator.serviceWorker?.ready.then(r => r.active?.postMessage({ keep: performance.getEntriesByType("resource").map(e => e.name) }));
}

// ---------- start ----------
look();
const saved = langById(store.get("lang", ""));
if (saved) choose(saved.id, false); else route();
window.sayline = { get state() { return { lang: lang?.id, view, focus, listening, hearing, level: P?.level, sentence: cur?.row[0], tries: cur?.tries, take: mine ? mine.length / 16000 : 0, clip: !!clip?.url, line: line.size, sounding: sound ? sound.currentTime : 0, voice: lang && canSpeak() ? voice().name : null, progress: P }; } };
