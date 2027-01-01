// What was said against what was to be read. One method for every language:
//
//   both sides become a row of letters (lowercase, no punctuation; a word boundary is a letter of its own, " "),
//   the rows are aligned (edit distance; the spoken row may have more before and after),
//   a unit of the sentence - a word, or a character where words aren't spaced - is right when every letter of it
//   was heard and nothing else was heard inside it.
//
// Where words are split differently ("ice cream" / "icecream") nothing is wrong: boundaries only anchor the alignment.

const SP = " ";
const KEEP = /[\p{L}\p{N}\p{M}]/u;
const MARK = /\p{M}/u;
// marks that are optional in writing (Arabic harakat and tatweel, Hebrew niqqud) and joiners
const OPTIONAL = /[\u064B-\u065F\u0670\u0640\u0591-\u05C7\u200C\u200D\u00AD]/g;
// Arabic-script letters that are written either way
const FOLD = { "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ی": "ي", "ئ": "ي", "ك": "ک", "ة": "ه", "ۀ": "ه", "ہ": "ه", "ھ": "ه", "ؤ": "و" };
const UNSPACED = new Set(["zh", "yue", "ja", "th", "lo", "km", "my"]);

export const unspaced = lang => UNSPACED.has(lang);

// the letters of a piece of text, as they are compared
export function letters(text, lang) {
  let s = text.normalize("NFKC").replace(OPTIONAL, "");
  try { s = s.toLocaleLowerCase(lang); } catch { s = s.toLowerCase(); }
  const out = [];
  for (let ch of s) {
    if (!KEEP.test(ch)) continue;
    const c = ch.codePointAt(0);
    if (c >= 0x30A1 && c <= 0x30F6) ch = String.fromCodePoint(c - 0x60);  // katakana as hiragana
    out.push(FOLD[ch] || ch);
  }
  return out;
}

// Japanese readings as Tatoeba writes them: [漢字|かん|じ] among kana -> [{ text, say }]
function readingUnits(r) {
  const units = [];
  for (const m of r.matchAll(/\[([^|\]]+)\|([^\]]+)\]|([^\[]+)/gu)) {
    if (m[1]) units.push({ text: m[1], say: m[2].replaceAll("|", "") });
    else for (const ch of m[3]) units.push({ text: ch, say: ch });
  }
  return units;
}

// The sentence as units to show and the row of letters to compare.
// units: [{ text, say (its reading, when that isn't the text), gap (a space before it), from, to (its letters in
//          `row`), none (nothing to say: punctuation) }]
export function prepare(text, lang, reading) {
  const units = [], row = [];
  const add = (shown, said, gap) => {
    const ls = letters(said, lang);
    units.push({ text: shown, say: said !== shown ? said : null, gap, from: row.length, to: row.length + ls.length, none: !ls.length });
    row.push(...ls);
  };
  if (reading) {
    for (const u of readingUnits(reading)) add(u.text, u.say, false);
  } else if (unspaced(lang)) {
    const seg = new Intl.Segmenter(lang, { granularity: "grapheme" });
    for (const g of seg.segment(text)) if (g.segment.trim()) add(g.segment, g.segment, false);
  } else {
    text.trim().split(/\s+/u).forEach((w, i) => {
      if (i && row.length && row[row.length - 1] !== SP) row.push(SP);
      add(w, w, i > 0);
    });
    while (row[row.length - 1] === SP) row.pop();
  }
  return { units, row, lang };
}

// What the recogniser wrote, as words to show and letters to compare. words: [{ text, join }]
export function heardRow(words, lang) {
  const row = [], of = [];  // of[i]: the word letter i came from
  const spaced = !unspaced(lang);
  words.forEach((w, wi) => {
    const ls = letters(w.text, lang);
    if (!ls.length) return;
    if (spaced && !w.join && row.length) { row.push(SP); of.push(-1); }
    for (const l of ls) { row.push(l); of.push(wi); }
  });
  return { row, of };
}

// Aligns the sentence's row (a) with the heard row (b), by score: +2 for a letter heard as written, -1 for one
// heard as something else, missed, or added. What was said before and after the sentence is free.
// same(x, y): the two letters sound the same. live: the speaker may still be going, so the sentence is judged only
// as far as what was heard last reaches.
// Returns { at: per letter of a, the letter of b it was heard as (-1: not heard), reached: letters of a judged,
//           bad: per letter of b (true: not what the sentence has there), added: per letter of b (true: heard where
//           the sentence has nothing at all), start, end: the part of b that was aligned }
function align(a, b, same, live) {
  const n = a.length, m = b.length, W = m + 1;
  const S = new Float32Array((n + 1) * W);  // row 0 stays 0: what was said before the sentence is free
  const pair = (x, y) => x === y || (x !== SP && y !== SP && same && same(x, y)) ? 2 : (x === SP || y === SP ? -3 : -1);
  for (let i = 1; i <= n; i++) {
    S[i * W] = -i;
    for (let j = 1; j <= m; j++) {
      S[i * W + j] = Math.max(S[(i - 1) * W + j - 1] + pair(a[i - 1], b[j - 1]), S[(i - 1) * W + j] - 1, S[i * W + j - 1] - 1);
    }
  }
  let i = n, j = m;
  if (live) { for (let k = n - 1; k >= 0; k--) if (S[k * W + m] > S[i * W + m]) i = k; }
  else for (let k = m - 1; k >= 0; k--) if (S[n * W + k] > S[n * W + j]) j = k;
  const reached = i, end = j;
  const at = new Array(n).fill(-1), bad = new Array(m).fill(false), added = new Array(m).fill(false);
  while (i > 0) {
    const d = S[i * W + j];
    if (j > 0 && d === S[(i - 1) * W + j - 1] + pair(a[i - 1], b[j - 1])) {
      if (pair(a[i - 1], b[j - 1]) > 0) at[i - 1] = j - 1; else bad[j - 1] = true;
      i--; j--;
    } else if (j > 0 && d === S[i * W + j - 1] - 1) {
      if (b[j - 1] !== SP) bad[j - 1] = added[j - 1] = true;
      j--;
    } else i--;
  }
  return { at, reached, bad, added, start: j, end };
}

// Judges an attempt. target: from prepare(); words: what was heard; same: optional sound equality.
// -> { ok: per unit (true, false, or null: not reached yet / nothing to say), right, total, done (all right),
//      heard: per heard word "ok" | "bad" | "out" (said outside the sentence),
//      extra: per heard word, true when it was said inside the sentence without being part of it ("not" in
//             "I do not like it" for "I do like it"). It costs nothing here: the page shows it. }
export function judge(target, words, same, live = false) {
  const h = heardRow(words, target.lang), b = h.row;
  const al = align(target.row, b, same, live);
  const spaced = !unspaced(target.lang);
  let right = 0, total = 0;
  const ok = target.units.map(u => {
    if (u.none) return null;
    total++;
    if (u.to > al.reached) return null;
    let good = true;
    for (let k = u.from; k < u.to && good; k++) {
      if (al.at[k] < 0) good = false;
      // its letters were heard one after another (a space between them is only a different way to split words)
      else if (k > u.from) for (let x = al.at[k - 1] + 1; x < al.at[k]; x++) if (b[x] !== SP) good = false;
    }
    if (good && spaced) {
      // and as a word of their own: nothing else glued to its start or end ("walks" for "walk")
      const p = al.at[u.from] - 1, q = al.at[u.to - 1] + 1;
      if ((p >= 0 && al.bad[p]) || (q < b.length && al.bad[q])) good = false;
    }
    if (good) right++;
    return good;
  });
  const heard = words.map(() => "out");
  h.of.forEach((wi, k) => {
    if (wi < 0 || k < al.start || k >= al.end) return;
    if (al.bad[k]) heard[wi] = "bad"; else if (heard[wi] === "out") heard[wi] = "ok";
  });
  // extra: between the first and the last letter that was understood (what comes before or after is a false start,
  // or the recogniser guessing ahead), a word none of whose letters is the sentence's; where words aren't spaced,
  // a character. A mark on its own (a tone mark the recogniser wrote and the sentence doesn't) is not a word.
  const lit = al.at.filter(x => x >= 0), lo = lit[0], hi = lit[lit.length - 1];
  const size = words.map(() => 0), more = words.map(() => 0);
  h.of.forEach((wi, k) => {
    if (wi < 0 || MARK.test(b[k])) return;
    size[wi]++;
    if (al.added[k] && k > lo && k < hi) more[wi]++;
  });
  const extra = words.map((_, i) => more[i] > 0 && (!spaced || more[i] === size[i]));
  return { ok, right, total, done: total > 0 && right === total, heard, extra };
}

// An attempt passes when at least this share of the sentence was understood: every word of a short sentence,
// all but one of a longer one (a recogniser mishears about one word in fifteen even from a native speaker).
export const PASS = 0.85;
export const passes = r => r.total > 0 && r.right / r.total >= PASS;

// A pause ends what the recogniser writes, but not the learner's try: a long sentence is often read in two breaths.
// kept: what was heard of this try before the pause; words: what was heard now. The two are judged together, and the new
// words also alone, as the learner may have started again.
// -> { state: "passed" | "begun" (right so far, the rest is still to come) | "missed", words (those judged), r }
export function attempt(target, kept, words, same) {
  const sets = kept.length ? [words, [...kept, ...words]] : [words];
  const best = live => sets.map(ws => ({ words: ws, r: judge(target, ws, same, live) })).filter(t => !live || begun(target, t));
  const most = list => list.reduce((a, b) => b.r.right > a.r.right ? b : a);
  const whole = most(best(false));
  if (passes(whole.r)) return { state: "passed", ...whole };
  const starts = best(true);
  return starts.length ? { state: "begun", ...most(starts) } : { state: "missed", ...whole };
}
// the beginning of the sentence and nothing else: what was reached is right, and the last word heard belongs to it
function begun(target, { words, r }) {
  const reached = r.ok.filter(v => v !== null).length;
  const heard = r.heard.filter((_, i) => letters(words[i].text, target.lang).length);
  const count = x => heard.filter(h => h === x).length;
  return r.right > 0 && reached < r.total && r.right / reached >= PASS && heard[heard.length - 1] === "ok" && count("out") <= count("ok");
}

// Sound equality from a table { character: "reading reading" } (Chinese, Cantonese): one shared reading is enough.
export function soundSame(table) {
  const cache = new Map();
  const set = ch => { let s = cache.get(ch); if (!s) { s = new Set((table[ch] || "").split(" ").filter(Boolean)); cache.set(ch, s); } return s; };
  return (x, y) => { const a = set(x), b = set(y); for (const r of a) if (b.has(r)) return true; return false; };
}
