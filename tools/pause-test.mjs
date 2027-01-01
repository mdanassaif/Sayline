// Long sentences read by a system voice with a pause in the middle: they must be understood as if there were none.
//   node tools/pause-test.mjs [language ...]      macOS: `say`, ffmpeg; the models in models/
import { readFileSync } from "node:fs";
import { speak, listen, textOf } from "./asr-node.mjs";
import { VOICES } from "./voices.mjs";
import { langById } from "../js/langs.js";
import { prepare, attempt, judge } from "../js/match.js";

const SENTENCES = 6, PAUSES = [0.5, 1, 2];
let fails = 0;
for (const id of process.argv.length > 2 ? process.argv.slice(2) : ["en"]) {
  const lang = langById(id), rows = JSON.parse(readFileSync(new URL(`../data/${id}.json`, import.meta.url), "utf8")).levels[4].filter(r => r[0].split(" ").length >= 8).slice(0, SENTENCES);
  const spoken = rows.map(([text, , , reading]) => {
    const w = text.split(" "), n = Math.ceil(w.length / 2);
    return { text, target: prepare(text, id, reading), a: speak(w.slice(0, n).join(" "), VOICES[id]), b: speak(w.slice(n).join(" "), VOICES[id]) };
  });
  for (const pause of PAUSES) {
    let good = 0;
    for (const { text, target, a, b } of spoken) {
      const gap = Math.round(pause * 16000), pcm = new Float32Array(a.length + gap + b.length);
      pcm.set(a); pcm.set(b, a.length + gap);
      let kept = [], state = ""; const heard = [];
      for (const e of listen(lang.model, lang.code, pcm)) {
        if (e.type === "partial") { const ws = [...kept, ...e.open, ...e.tail]; if (ws.length && judge(target, ws, null, true).done) state = "passed"; }
        else if (e.type === "commit" && e.words.length) { const t = attempt(target, kept, e.words); heard.push(textOf(e.words) + " [" + t.state + "]"); state = t.state; kept = state === "begun" ? t.words : []; }
        if (state === "passed" || state === "missed") break;
      }
      if (state === "passed") good++; else console.log(`     ${text} -> ${heard.join(" ")}`);
    }
    const ok = good >= rows.length - 1;  // the recogniser may mishear one
    if (!ok) fails++;
    console.log(ok ? "ok  " : "FAIL", `${id}, a pause of ${pause} s: ${good} of ${rows.length} understood`);
  }
}
process.exit(fails ? 1 : 0);
