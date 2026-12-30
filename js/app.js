// Sayline: a sentence, a microphone, and words that turn green when they are understood.
import { LANGS, MEANING_LANGS, langById } from "./langs.js";
import { prepare, judge, passes, soundSame, unspaced } from "./match.js";
import { engine, microphone } from "./engine.js";

const $ = id => document.getElementById(id);
const GOAL = 20;     // sentences a day
const WINDOW = 10;   // the last sentences at a level that count toward the next one
const NEED = 8;      // of them understood at the first try: the next level opens
const AGAIN = 3;     // a sentence missed at the first try comes back after this many others
const PAUSE = 900;   // ms a finished sentence stays before the next (the microphone is not heard meanwhile)
const LOOK = 2800;   // ms it stays when something more was heard inside it, long enough to read what
const touch = matchMedia("(pointer: coarse)").matches;

const store = {
  get(k, d) { try { const v = localStorage.getItem("sayline." + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("sayline." + k, JSON.stringify(v)); } catch {} },
};
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fresh = () => ({ level: 0, recent: [], words: [], pace: [], streak: 0, days: {}, done: {}, again: [] });

let lang = null, levels = null, same = null, P = null;   // the language, its sentences, sound equality, progress
let cur = null;                                          // { row, level, target, tries }
let mic = null, listening = false, hearing = false;      // hearing: microphone audio goes to the recogniser
let timer = 0, meaningIn = null, meanings = null, choosing = 0;

// ---------- sentence ----------
function pickRow() {
  let pool = levels[P.level];
  // English with a meaning language chosen: the sentences that have a meaning in it, when there are enough
  const withMeaning = lang.id === "en" && meanings ? pool.filter(r => meanings[r[2]]) : [];
  if (withMeaning.length >= 8) pool = withMeaning;
  P.again = P.again.filter(a => a[1] === P.level && pool.some(r => r[2] === a[0]));
  for (const a of P.again) a[2]--;
  const due = P.again.findIndex(a => a[2] <= 0);
  if (due >= 0) { const [id] = P.again.splice(due, 1)[0]; return pool.find(r => r[2] === id); }
  let done = P.done[P.level] ||= [];
  let left = pool.filter(r => !done.includes(r[2]) && r !== cur?.row);
  if (!left.length) { done.length = 0; left = pool.filter(r => r !== cur?.row); }
  return left[Math.floor(Math.random() * left.length)] || pool[0];
}

function next() {
  clearTimeout(timer);
  const row = pickRow();
  cur = { row, level: P.level, target: prepare(row[0], lang.id, row[3]), tries: 0 };
  const el = $("sentence");
  el.className = ""; el.lang = lang.voice; el.dir = lang.rtl ? "rtl" : "ltr";
  el.toggleAttribute("data-wide", /[^\u0000-\u058F\u10A0-\u10FF\u1E00-\u206F]/.test(row[0]));
  el.replaceChildren();
  for (const u of cur.target.units) {
    if (u.gap) el.append(" ");
    const s = document.createElement("span");
    s.className = "u";
    if (u.say) {  // a reading over the characters it belongs to
      const ruby = document.createElement("ruby"), rt = document.createElement("rt");
      rt.textContent = u.say; ruby.append(u.text, rt); s.append(ruby);
    } else s.textContent = u.text;
    el.append(s);
  }
  $("heard").hidden = true;
  $("source-wrap").hidden = false; $("source").href = "https://tatoeba.org/en/sentences/show/" + row[2];
  showMeaning();
}

// colours the units that were understood; final: also marks those that were not
function paint(ok, final) {
  const els = $("sentence").querySelectorAll(".u"), units = cur.target.units;
  const said = i => { for (let k = i; k >= 0; k--) if (!units[k].none) return ok[k]; for (let k = i; k < units.length; k++) if (!units[k].none) return ok[k]; };
  els.forEach((el, i) => {
    const v = units[i].none ? said(i) : ok[i];  // punctuation follows the word it stands with
    el.classList.toggle("lit", v === true);
    el.classList.toggle("miss", final && v === false && !units[i].none);
  });
}

function showMeaning() {
  const el = $("meaning"), row = cur?.row;
  if (!row) return;
  const text = lang.id === "en" ? (meanings && meanings[row[2]]) || "" : row[1];
  el.replaceChildren(text);
  el.dir = "auto";
  if (lang.id === "en") el.append(meaningPicker());
  el.classList.toggle("off", !store.get("meaning", true));
}
function meaningPicker() {
  const sel = document.createElement("select");
  sel.ariaLabel = "Language of the meaning";
  sel.add(new Option("Meaning in…", ""));
  for (const id of MEANING_LANGS) sel.add(new Option(langById(id).own, id));
  sel.value = meaningIn || "";
  sel.onchange = () => { store.set("meaningIn", sel.value); loadMeanings(sel.value).then(skip); sel.blur(); };
  return sel;
}
async function loadMeanings(id) {
  meaningIn = id || null; meanings = null;
  if (!id) return;
  try { meanings = await (await fetch(`data/en-meaning/${id}.json`)).json(); } catch {}
}

// ---------- listening ----------
function status(text, on = false) { $("status-text").textContent = text; $("status").classList.toggle("on", on); }
const idle = () => status(touch ? "Tap Start and read it aloud." : "Press Space and read it aloud.");

function onEvents(ev) {
  if (!hearing || !cur) return;
  for (const e of ev) {
    if (e.type === "partial") {
      const words = [...e.open, ...e.tail];
      if (!words.length) continue;
      const r = judge(cur.target, words, same, true);
      $("heard").hidden = true;
      paint(r.ok, false);
      status("Listening", true);
      if (r.done) return passed(words, r);
    } else if (e.type === "commit" && e.words.length) {
      const r = judge(cur.target, e.words, same);
      if (passes(r)) return passed(e.words, r);
      missed(e.words, r);
    }
  }
}

// what the first try at a sentence adds to the figures
function firstTry(r, good) {
  P.words.push([r.right, r.total]); if (P.words.length > 50) P.words.shift();
  P.recent.push(good); if (P.recent.length > WINDOW) P.recent.shift();
  P.streak = good ? P.streak + 1 : 0;
  if (!good) P.again.push([cur.row[2], cur.level, AGAIN + 1]);
}

function passed(words, r) {
  hearing = false;
  if (!cur.tries) firstTry(r, true);
  const said = words.filter((w, i) => r.heard[i] !== "out" && Number.isFinite(w.start) && Number.isFinite(w.end));
  const secs = said.length ? said[said.length - 1].end - said[0].start : 0;
  if (secs > 0.4) { P.pace.push(r.total / secs * 60); if (P.pace.length > 20) P.pace.shift(); }
  P.days = { [today()]: (P.days[today()] || 0) + 1 };
  (P.done[cur.level] ||= []).push(cur.row[2]);
  let up = false;
  if (P.recent.filter(Boolean).length >= NEED && P.level < levels.length - 1) { P.level++; P.recent = []; up = true; }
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
  status(up ? `Level ${P.level + 1}: longer sentences.` : note, listening);
  stats();
  timer = setTimeout(() => { next(); if (listening) listen(); else idle(); }, Math.max(up ? PAUSE * 2 : PAUSE, more ? LOOK : 0));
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
  if (!cur.tries) firstTry(r, false);
  cur.tries++;
  save(); stats();
  paint(r.ok, true);
  showHeard(words, i => r.heard[i]);
  status(cur.tries >= 3 ? (canSpeak() ? "Listen to it, or skip this one." : "Try once more, or skip this one.") : "Not quite. Say it again.", true);
}

function listen() {
  engine.start(lang.model, lang.code, onEvents, text => status("Something went wrong: " + text));
  hearing = true;
  status("Listening", true);
}

async function startMic() {
  if (!lang || !cur) return;
  if (!engine.isLoaded(lang.model)) return status(`Still getting ${lang.name} ready…`);
  try {
    mic = await microphone((x, level) => {
      $("meter").firstElementChild.style.transform = `scaleX(${level.toFixed(2)})`;
      if (hearing) engine.push(x);
    }, () => status("No sound is coming from the microphone. Check that it isn't muted.", true));
  } catch (err) {
    return status(err.name === "NotAllowedError" ? "The microphone is blocked. Allow it for this page, then try again." : "No microphone: " + err.message);
  }
  listening = true;
  $("k-mic").lastElementChild.textContent = "Stop";
  listen();
}
function stopMic() {
  if (!listening) return;
  listening = hearing = false;
  mic?.close(); mic = null;
  engine.stop();
  $("k-mic").lastElementChild.textContent = "Start";
  idle();
}
const toggleMic = () => listening ? stopMic() : startMic();

function skip() {
  if (!cur) return;
  next();
  if (listening) listen(); else idle();
}

// ---------- the system's voice reads the sentence ----------
function voice() {
  const vs = speechSynthesis.getVoices(), tag = lang.voice.toLowerCase(), base = tag.split("-")[0];
  const norm = v => v.lang.replace("_", "-").toLowerCase();
  // Chinese and Cantonese share a language tag: only the exact region is the right voice
  return vs.find(v => norm(v) === tag) || (base === "zh" ? null : vs.find(v => norm(v).split("-")[0] === base)) || null;
}
const canSpeak = () => "speechSynthesis" in window && !!lang && !!voice();
function speak() {
  if (!cur || !canSpeak()) return;
  hearing = false;            // the microphone would hear the voice
  if (listening) engine.stop();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(cur.row[0]);
  u.voice = voice(); u.lang = u.voice.lang; u.rate = 0.85;
  u.onend = u.onerror = () => setTimeout(() => { if (listening && !hearing) listen(); }, 350);
  speechSynthesis.speak(u);
}
function voiceState() {
  const ok = canSpeak();
  $("k-listen").disabled = !ok;
  $("k-listen").title = ok || !lang ? "" : `This device has no ${lang.name} voice.`;
}
if ("speechSynthesis" in window) speechSynthesis.addEventListener?.("voiceschanged", voiceState);

// ---------- progress ----------
const save = () => store.set("p." + lang.id, P);
function stats() {
  const [r, t] = P.words.reduce((a, w) => [a[0] + w[0], a[1] + w[1]], [0, 0]);
  $("s-acc").textContent = t ? Math.round(100 * r / t) + "%" : "–";
  const pace = P.pace.length ? P.pace.reduce((a, b) => a + b, 0) / P.pace.length : 0;
  $("s-pace").textContent = pace ? `${Math.round(pace)} ${unspaced(lang.id) ? "characters" : "words"} a minute` : "–";
  $("s-streak").textContent = P.streak;
  $("s-today").textContent = `${P.days[today()] || 0} / ${GOAL}`;
  $("lv-name").textContent = `Level ${P.level + 1} of ${levels.length}`;
  $("lv-down").disabled = P.level === 0;
  $("lv-up").disabled = P.level >= levels.length - 1;
  const got = Math.min(NEED, P.recent.filter(Boolean).length);
  $("lv-bar").replaceChildren(...Array.from({ length: NEED }, (_, i) => { const b = document.createElement("i"); if (i < got) b.className = "on"; return b; }));
  $("lv-bar").title = `${got} of the last ${WINDOW} understood at the first try. ${NEED} opens the next level.`;
}
function setLevel(d) {
  const to = Math.max(0, Math.min(levels.length - 1, P.level + d));
  if (to === P.level) return;
  P.level = to; P.recent = [];
  save(); stats(); skip();
}

// Start over: this language's figures and level back to the beginning. Asked twice, as it can't be undone.
let sure = 0;
function startOver() {
  const b = $("k-reset"), label = b.lastElementChild;
  clearTimeout(sure);
  if (!b.classList.contains("sure")) {
    b.classList.add("sure"); label.textContent = `Clear your ${lang.name} progress?`;
    sure = setTimeout(() => { b.classList.remove("sure"); label.textContent = "Start over"; }, 4000);
    return;
  }
  b.classList.remove("sure"); label.textContent = "Start over";
  P = fresh();
  save(); stats(); skip();
}

// ---------- choosing a language ----------
async function choose(id) {
  const l = langById(id);
  if (!l) return;
  const mine = ++choosing;
  stopMic();
  clearTimeout(timer);
  speechSynthesis?.cancel?.();
  lang = l; cur = null;
  store.set("lang", id);
  $("lang-name").textContent = l.name === l.own ? l.name : `${l.name} · ${l.own}`;
  $("home").hidden = true; $("practice").hidden = false;
  $("sentence").replaceChildren(); $("meaning").replaceChildren(); $("heard").hidden = true;
  status(`Getting ${l.name} ready…`);
  voiceState();
  try {
    const [data, table] = await Promise.all([
      fetch(`data/${id}.json`).then(r => r.json()),
      l.sound ? fetch(`data/sound-${id}.json`).then(r => r.json()) : null,
      id === "en" ? loadMeanings(store.get("meaningIn", MEANING_LANGS.includes(navigator.language?.slice(0, 2)) ? navigator.language.slice(0, 2) : "")) : null,
    ]);
    if (mine !== choosing) return;
    levels = data.levels; same = table && soundSame(table);
  } catch { if (mine === choosing) status(`Could not load the ${l.name} sentences. Check the connection and reload.`); return; }
  P = { ...fresh(), ...store.get("p." + id, {}) };
  P.level = Math.min(P.level, levels.length - 1);
  P.days = { [today()]: P.days[today()] || 0 };
  stats(); next();
  const bar = $("dl");
  try {
    await engine.model(l.model, (got, total) => {
      if (mine !== choosing) return;
      bar.hidden = false; bar.firstElementChild.style.width = (100 * got / total).toFixed(1) + "%";
      status(`Getting the ${l.name} listener, one time: ${(got / 1e6).toFixed(0)} of ${(total / 1e6).toFixed(0)} MB`);
    });
  } catch (err) {
    if (mine === choosing) { bar.hidden = true; status(`Could not get the ${l.name} listener (${err.message}). Reload to try again.`); }
    return;
  }
  if (mine !== choosing) return;
  bar.hidden = true;
  idle();
}

const picker = $("picker");
function fillPicker(q = "") {
  q = q.trim().toLowerCase();
  const hits = LANGS.filter(l => !q || l.name.toLowerCase().includes(q) || l.own.toLowerCase().includes(q) || l.id === q);
  const list = $("lang-list");
  list.replaceChildren(...hits.map(l => {
    const li = document.createElement("li"), b = document.createElement("button"), own = document.createElement("small");
    b.type = "button"; b.dataset.id = l.id; b.textContent = l.name;
    if (l.id === lang?.id) b.className = "cur";
    if (l.own !== l.name) { own.textContent = l.own; own.lang = l.voice; b.append(own); }
    li.append(b); return li;
  }));
  if (!hits.length) { const li = document.createElement("li"); li.className = "none"; li.textContent = "No language by that name."; list.append(li); }
}
function openPicker() { $("search").value = ""; fillPicker(); picker.showModal(); $("search").focus(); }
$("lang-btn").onclick = $("home-pick").onclick = openPicker;
$("picker-close").onclick = () => picker.close();
$("search").oninput = e => fillPicker(e.target.value);
$("search").onkeydown = e => { if (e.key === "Enter") { const b = $("lang-list").querySelector("button"); if (b) { picker.close(); choose(b.dataset.id); } } };
$("lang-list").onclick = e => { const b = e.target.closest("button"); if (b) { picker.close(); choose(b.dataset.id); } };
picker.onclick = e => { if (e.target === picker) picker.close(); };

// ---------- controls ----------
$("k-mic").onclick = toggleMic;
$("k-listen").onclick = speak;
$("k-skip").onclick = skip;
$("k-meaning").onclick = () => { store.set("meaning", !store.get("meaning", true)); showMeaning(); };
$("k-reset").onclick = startOver;
$("lv-down").onclick = () => setLevel(-1);
$("lv-up").onclick = () => setLevel(1);
document.addEventListener("keydown", e => {
  if (picker.open || e.metaKey || e.ctrlKey || e.altKey || !lang || $("practice").hidden || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === " ") { e.preventDefault(); if (!e.repeat) toggleMic(); }
  else if (k === "l") speak();
  else if (k === "arrowright" || k === "enter") { e.preventDefault(); skip(); }
  else if (k === "m") $("k-meaning").click();
  else if (k === "escape") stopMic();
});
document.querySelectorAll(".keys button").forEach(b => b.addEventListener("click", () => b.blur()));  // Space stays the microphone
document.addEventListener("visibilitychange", () => { if (document.hidden) stopMic(); });

// ---------- main page ----------
// New visitors start here; the name in the corner brings anyone back to it. Someone who already has a language
// lands in practice and can go on from here with one click.
const QUICK = ["en", "es", "fr", "de", "ja", "ko", "hi", "ar", "zh", "pt", "it", "ru"];
function showHome() {
  stopMic();
  clearTimeout(timer);
  speechSynthesis?.cancel?.();
  $("practice").hidden = true; $("home").hidden = false;
  $("home-go").textContent = lang ? `Continue with ${lang.name}` : "Choose a language";
  $("home-pick").hidden = !lang;
}
$("headline").replaceChildren(...$("headline").textContent.split(" ").flatMap((w, i) => {
  const s = document.createElement("span"); s.textContent = w; s.style.setProperty("--i", i); return i ? [" ", s] : [s];
}));
$("quick").replaceChildren(...QUICK.flatMap(id => {
  const b = document.createElement("button"); b.type = "button"; b.textContent = langById(id).name; b.onclick = () => choose(id);
  return [b, " · "];
}), Object.assign(document.createElement("button"), { type: "button", textContent: "all 75", onclick: openPicker }));
$("home-go").onclick = () => {
  if (!lang) return openPicker();
  $("home").hidden = true; $("practice").hidden = false;
  if (!cur) choose(lang.id);
};
$("brand").onclick = e => { e.preventDefault(); showHome(); };

// ---------- start ----------
const saved = langById(store.get("lang", ""));
if (saved) choose(saved.id); else showHome();
window.sayline = { get state() { return { lang: lang?.id, listening, hearing, level: P?.level, sentence: cur?.row[0], tries: cur?.tries, progress: P }; } };
