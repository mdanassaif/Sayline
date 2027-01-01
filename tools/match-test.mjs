// node tools/match-test.mjs : the rules of js/match.js on small cases
import { prepare, judge, attempt, passes, soundSame } from "../js/match.js";
const W = s => s.split(" ").filter(Boolean).map(text => ({ text }));
const C = s => [...s].map((text, i) => ({ text, join: i > 0 }));
let fails = 0;
function t(name, lang, target, heard, want, { live = false, reading, same, chars = false } = {}) {
  const r = judge(prepare(target, lang, reading), chars ? C(heard) : W(heard), same, live);
  // live: only what lights up matters (a word not right yet is simply not lit)
  const got = r.ok.map(v => v === null ? "-" : v ? "1" : live ? "-" : "0").join("");
  const good = got === want;
  if (!good) fails++;
  console.log(good ? "ok  " : "FAIL", name.padEnd(34), got, good ? "" : `(want ${want})`, `heard=${r.heard.join(",")}`);
}
t("exact", "en", "She walks to work every morning.", "She walks to work every morning.", "111111");
t("case and punctuation", "en", "Hello, world!", "hello world", "11");
t("one wrong word", "en", "She walks to work every morning.", "She walked to work every morning", "101111");
t("extra letter at end", "en", "I walk to work", "I walks to work", "1011");
t("glued in front", "en", "go to bed", "go into bed", "101");
t("extra word is harmless", "en", "I walk to work", "I walk fast to work", "1111");
t("missing word", "en", "I walk to work", "I walk work", "1101");
t("split differently", "en", "I like ice cream", "I like icecream", "1111");
t("joined differently", "en", "It is well-known", "it is well known", "111");
t("apostrophes", "en", "I don't know", "I dont know", "111");
t("false start, then the sentence", "en", "I walk to work", "I want I walk to work", "1111");
t("said twice, second right", "en", "I walk to work", "I walk to walk. I walk to work.", "1111");
t("something after", "en", "I walk to work", "I walk to work okay next", "1111");
t("extra word, wrong word", "en", "I walk to work", "I walk fast to word", "1110");
t("only the end said", "en", "I walk to work", "to work", "0011");
t("unrelated speech", "en", "I walk to work", "the weather is nice today", "0000");
t("nothing heard", "en", "I walk to work", "", "0000");
t("live: half way", "en", "She walks to work every morning.", "She walks to", "111---", { live: true });
t("live: mid word", "en", "She walks to work every morning.", "She walks to work every more", "11111-", { live: true });
t("live: wrong so far", "en", "She walks to work", "He", "----", { live: true });
t("Arabic marks and alef", "ar", "أَنَا طَالِبٌ", "انا طالب", "11");
t("Persian yeh / kaf", "fa", "كتاب خوبي است", "کتاب خوبی است", "111");
t("Hindi", "hi", "मैं घर जा रहा हूँ।", "मैं घर जा रहा हूँ", "11111");
t("Hindi wrong word", "hi", "मैं घर जा रहा हूँ।", "मैं घर आ रहा हूँ", "11011");
t("Turkish dotted I", "tr", "İstanbul çok güzel", "istanbul çok güzel", "111");
t("German", "de", "Ich heiße Müller.", "ich heiße müller", "111");
t("Chinese exact", "zh", "我喜欢喝茶。", "我喜欢喝茶", "11111-", { chars: true });
t("Chinese one wrong", "zh", "我喜欢喝茶。", "我喜欢和茶", "11101-", { chars: true });
t("Chinese extra char", "zh", "我去学校", "我想去学校", "1111", { chars: true });
t("Chinese same sound", "zh", "她是老师", "他是老师", "1111", { chars: true, same: soundSame({ "她": "tā", "他": "tā" }) });
t("Thai", "th", "ฉันรักคุณ", "ฉันรักคุณ", "111111", { chars: true });
t("Japanese reading", "ja", "私は学生です。", "わたしはがくせいです", "11111-", { chars: true, reading: "[私|わたし]は[学生|がく|せい]です。" });
t("Japanese katakana", "ja", "トムは行く", "とむはいく", "11111", { chars: true, reading: "トムは[行|い]く" });
// extra: said inside the sentence without being part of it. It still passes: the page shows it and waits.
function x(name, lang, target, heard, want, { live = false, chars = false } = {}) {
  const words = chars ? C(heard) : W(heard);
  const r = judge(prepare(target, lang), words, null, live);
  const got = words.filter((w, i) => r.extra[i]).map(w => w.text).join(" ");
  const good = got === want && (live ? r.done : passes(r));
  if (!good) fails++;
  console.log(good ? "ok  " : "FAIL", ("extra: " + name).padEnd(34), `[${got}]`, good ? "" : `(want [${want}], ${r.right}/${r.total})`);
}
x("Chinese negation", "zh", "我喜欢兔子", "我不喜欢兔子", "不", { chars: true });
x("Chinese, guessed ahead", "zh", "我喜欢兔子", "我不喜欢兔子的朋友", "不", { chars: true, live: true });
x("Chinese clean, guessed ahead", "zh", "我喜欢兔子", "我喜欢兔子的朋友", "", { chars: true, live: true });
x("Chinese clean, more after", "zh", "我喜欢兔子", "我喜欢兔子对不对", "", { chars: true });
x("a word inside", "en", "I walk to work", "I walk fast to work", "fast");
x("a word inside, live", "en", "I walk to work", "I walk fast to work", "fast", { live: true });
x("false start", "en", "I walk to work", "I want I walk to work", "");
x("something after", "en", "I walk to work", "I walk to work okay next", "");
x("said twice", "en", "I walk to work", "I walk to walk. I walk to work.", "");
x("exact", "en", "I walk to work", "I walk to work", "");
x("split differently", "en", "I like ice cream", "I like icecream", "");
x("Thai tone mark added", "th", "ทอมหล่อมาก", "ท้อมหล่อมาก", "");
x("Thai character added", "th", "ทอมหล่อมาก", "ทอมไม่หล่อมาก", "ทอมไม่หล่อมาก");
x("Hindi word inside", "hi", "मैं घर जा रहा हूँ", "मैं घर नहीं जा रहा हूँ", "नहीं");
x("a wrong word is not extra", "en", "one two three four five six seven", "one two three floor five six seven", "");
const r = judge(prepare("one two three four five six seven", "en"), W("one two three four five six heaven"));
console.log(passes(r) ? "ok  " : "FAIL", "7 words, 1 wrong passes"); if (!passes(r)) fails++;
const r2 = judge(prepare("one two three four five", "en"), W("one two three four hive"));
console.log(!passes(r2) ? "ok  " : "FAIL", "5 words, 1 wrong does not pass"); if (passes(r2)) fails++;
// a sentence read in several breaths: what each of them makes of the try
function b(name, lang, target, breaths, want) {
  let kept = []; const got = [];
  for (const h of breaths) { const a = attempt(prepare(target, lang), kept, W(h)); got.push(a.state); kept = a.state === "begun" ? a.words : []; }
  const good = got.join(" ") === want; if (!good) fails++;
  console.log(good ? "ok  " : "FAIL", name.padEnd(34), got.join(" "), good ? "" : `(want ${want})`);
}
const LONG = "He has two pencils, one is long, and the other one is short.";
b("in one breath", "en", LONG, ["he has two pencils one is long and the other one is short"], "passed");
b("in two breaths", "en", LONG, ["He has two pencils, one is long.", "And the other one is short."], "begun passed");
b("in three", "en", LONG, ["He has two pencils.", "One is long.", "And the other one is short."], "begun begun passed");
b("a breath, then from the start", "en", LONG, ["He has two", "He has two pencils, one is long, and the other one is short."], "begun passed");
b("the second half wrong", "en", LONG, ["He has two pencils, one is long.", "But my sister went home."], "begun missed");
b("wrong beginning", "en", LONG, ["He had ten apples"], "missed");
b("a wrong word at the end of it", "en", LONG, ["He has two cats"], "missed");
b("something else with a word of it", "en", "He is tall", ["Where is he"], "missed");
b("only the end", "en", "I walk to work", ["to work"], "missed");
b("Hindi in two", "hi", "मैं वे दस्तावेज़ देखना चाहूँगा।", ["मैं वे दस्तावेज़", "देखना चाहूँगा।"], "begun passed");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
