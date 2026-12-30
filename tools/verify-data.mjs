// Second step of building the sentences (after build_data.py): keeps, per level, the sentences that are understood
// word for word when a clear system voice reads them (macOS `say`), up to KEEP. What a recogniser can't write the
// way it is printed - numbers as words, unusual names, a two-word command it mishears - goes out here, so a learner
// isn't marked wrong for it. Languages without a system voice are only cut to KEEP (marked "checked": false).
//
//   node tools/verify-data.mjs [lang ...]        all languages when none is given; safe to run in parallel on
//                                                different languages
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { transcribe, speak, speakMany } from "./asr-node.mjs";
import { prepare, judge, soundSame } from "../js/match.js";
import { LANGS } from "../js/langs.js";
import { VOICES } from "./voices.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KEEP = 80;
const keep = id => id === "en" ? 220 : KEEP;  // English keeps all: each has meanings in different languages
const only = process.argv.slice(2);

for (const lang of LANGS) {
  if (only.length && !only.includes(lang.id)) continue;
  const file = path.join(ROOT, "data", lang.id + ".json");
  const data = JSON.parse(readFileSync(file, "utf8"));
  if ("checked" in data) { console.log(`${lang.id.padEnd(4)} already done`); continue; }
  const voice = VOICES[lang.id];
  if (!voice) {
    data.levels = data.levels.map(lv => lv.slice(0, keep(lang.id)));
    data.checked = false;
    writeFileSync(file, JSON.stringify(data));
    console.log(`${lang.id.padEnd(4)} no voice: kept ${data.levels.map(l => l.length).join(" ")}`);
    continue;
  }
  const same = lang.sound ? soundSame(JSON.parse(readFileSync(path.join(ROOT, "data", `sound-${lang.id}.json`), "utf8"))) : null;
  const report = [];
  const BATCH = 20;
  const understood = (row, pcm) => pcm.length >= 3200 && judge(prepare(row[0], lang.id, row[3]), transcribe(lang.model, lang.code, pcm), same).done;
  data.levels = data.levels.map(lv => {
    const kept = [];
    let tried = 0;
    for (let i = 0; i < lv.length && kept.length < keep(lang.id); i += BATCH) {
      const rows = lv.slice(i, i + BATCH);
      tried += rows.length;
      let many = null;
      try { many = speakMany(rows.map(r => r[0]), voice); } catch {}
      rows.forEach((row, k) => {
        try { if (understood(row, many ? many[k] : speak(row[0], voice))) kept.push(row); } catch {}
      });
    }
    report.push(`${kept.length}/${tried}`);
    return kept.slice(0, keep(lang.id));
  }).filter(lv => lv.length >= 10);
  data.checked = true;
  writeFileSync(file, JSON.stringify(data));
  console.log(`${lang.id.padEnd(4)} ${lang.name.padEnd(22)} understood ${report.join("  ")}`);
}
