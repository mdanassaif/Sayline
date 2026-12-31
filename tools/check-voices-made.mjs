// Has the recogniser listen to every recording of make-voices.py. One that isn't understood word for word is deleted
// (a learner must not repeat a misreading), and what is left is listed in voice/index.json:
// { language: [the sentences that have no recording] }, only for languages that were checked. For those the page uses the device's own voice.
//
//   node tools/check-voices-made.mjs [language ...]      safe to run in parallel on different languages
//   node tools/check-voices-made.mjs --index             only writes the list
import { readFileSync, writeFileSync, readdirSync, existsSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { transcribe, textOf } from "./asr-node.mjs";
import { prepare, judge } from "../js/match.js";
import { langById } from "../js/langs.js";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "voice");
const rowsOf = id => JSON.parse(readFileSync(path.join(DIR, "../data", id + ".json"), "utf8")).levels.flat();
const all = readdirSync(DIR, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort();
const args = process.argv.slice(2);

if (!args.includes("--index")) for (const id of args.length ? args : all) {
  const lang = langById(id), okFile = path.join(DIR, id, ".checked");  // what was heard right before isn't heard again
  const good = new Set(existsSync(okFile) ? JSON.parse(readFileSync(okFile, "utf8")) : []);
  let bad = 0, n = 0;
  for (const row of rowsOf(id)) {
    const f = path.join(DIR, id, row[2] + ".ogg");
    if (good.has(row[2]) || !existsSync(f)) continue;
    const raw = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], { maxBuffer: 1 << 28 });
    const words = transcribe(lang.model, lang.code, new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)));
    n++;
    if (judge(prepare(row[0], id, row[3]), words).done) good.add(row[2]);
    else { bad++; rmSync(f); if (process.env.SHOW) console.log(`  ${row[0]} -> ${textOf(words)}`); }
  }
  writeFileSync(okFile, JSON.stringify([...good]));
  console.log(`${id}: heard ${n}, misread ${bad}, kept ${good.size} of ${rowsOf(id).length}`);
}
const index = {};
for (const id of all.filter(id => existsSync(path.join(DIR, id, ".checked")))) { const rows = rowsOf(id), none = rows.filter(r => !existsSync(path.join(DIR, id, r[2] + ".ogg"))).map(r => r[2]); if (none.length < rows.length / 2) index[id] = none; }
writeFileSync(path.join(DIR, "index.json"), JSON.stringify(index));
