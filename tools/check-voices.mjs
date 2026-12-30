// How often is a sentence understood when a system voice reads it? A check of the whole chain for one language:
// its sentences, its model, and the matching rules. (A voice is not a person: this finds what is broken, not how
// well a learner will do.)
//
//   node tools/check-voices.mjs <per language> [lang ...]     e.g. node tools/check-voices.mjs 30 es hi ja
//
// It listens the way the page does (a live session, fed as a microphone would). Prints, per language: sentences
// that passed, how many already passed while still being spoken, and (VERBOSE=1) those that failed.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { listen, speak, textOf } from "./asr-node.mjs";
import { prepare, judge, passes, soundSame } from "../js/match.js";
import { LANGS } from "../js/langs.js";
import { VOICES } from "./voices.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const per = +process.argv[2] || 20;
const only = process.argv.slice(3);
const verbose = process.env.VERBOSE === "1";

for (const lang of LANGS) {
  const voice = VOICES[lang.id];
  if (!voice || (only.length && !only.includes(lang.id))) continue;
  const levels = JSON.parse(readFileSync(path.join(ROOT, "data", lang.id + ".json"), "utf8")).levels;
  const same = lang.sound ? soundSame(JSON.parse(readFileSync(path.join(ROOT, "data", `sound-${lang.id}.json`), "utf8"))) : null;
  const rows = [];
  for (const lv of levels) {
    const step = Math.max(1, Math.floor(lv.length / Math.ceil(per / levels.length)));
    for (let i = 0; i < lv.length && rows.length < per; i += step) rows.push(lv[i]);
  }
  let pass = 0, live = 0, n = 0;
  const failed = [];
  for (const [text, , , reading] of rows) {
    let pcm;
    try { pcm = speak(text, voice); } catch { continue; }
    if (pcm.length < 3200) continue;
    n++;
    const target = prepare(text, lang.id, reading);
    const ev = listen(lang.model, lang.code, pcm, { tailSec: 3.5 });
    const words = ev.filter(e => e.type === "commit").flatMap(e => e.words);
    const r = judge(target, words, same);
    if (ev.some(e => e.type === "partial" && judge(target, [...e.open, ...e.tail], same, true).done)) live++;
    if (passes(r)) pass++;
    else failed.push(`    ${text}\n      heard: ${textOf(words)}   (${r.right}/${r.total})`);
  }
  console.log(`${lang.id.padEnd(4)} ${lang.name.padEnd(22)} n=${n}  passed ${pass}  (${live} while speaking)  ${Math.round(100 * pass / Math.max(1, n))}%`);
  if (verbose) for (const f of failed.slice(0, 8)) console.log(f);
}
