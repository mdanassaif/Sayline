// The whole page in a real browser, with a system voice as the learner (macOS: Chrome, `say`, ffmpeg).
//
//   node serve.mjs 4173 &            the page
//   node tools/browser-test.mjs es [folder for screenshots]
//
// Chrome is given a recording as its microphone: two sentences read right, then a wrong one, then that one right.
// The test checks that the page passes, marks and moves on as it should.
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { speak } from "./asr-node.mjs";
import { VOICES } from "./voices.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const id = process.argv[2] || "es";
const shots = process.argv[3] || mkdtempSync(path.join(tmpdir(), "sayline-shots-"));
const URL_ = process.env.SAYLINE_URL || "http://localhost:4173/";
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
mkdirSync(shots, { recursive: true });

// with Math.random() = 0 the page shows the first sentences of level 1 in order
// PAUSE=1: longer sentences, the second of them read with a pause in the middle
const level = process.env.PAUSE ? 3 : 0;
const rows = JSON.parse(readFileSync(path.join(ROOT, "data", id + ".json"), "utf8")).levels[level];
const [s0, s1, s2, other] = [rows[0][0], rows[1][0], rows[2][0], rows[5][0]];
const halves = s => { const w = s.split(" "), n = Math.ceil(w.length / 2); return [w.slice(0, n).join(" "), w.slice(n).join(" ")]; };
const quiet = sec => new Float32Array(Math.round(sec * 16000));
const parts = [quiet(1), speak(s0, VOICES[id]), quiet(4), ...(level ? halves(s1).flatMap((h, i) => i ? [quiet(1.2), speak(h, VOICES[id])] : [speak(h, VOICES[id])]) : [speak(s1, VOICES[id])]), quiet(4), speak(other, VOICES[id]), quiet(5), speak(s2, VOICES[id]), quiet(6)];
const pcm = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
parts.reduce((o, p) => (pcm.set(p, o), o + p.length), 0);
const work = mkdtempSync(path.join(tmpdir(), "sayline-test-"));
const wav = path.join(work, "mic.wav");
execFileSync("ffmpeg", ["-v", "error", "-f", "f32le", "-ar", "16000", "-ac", "1", "-i", "-", "-ar", "48000", "-c:a", "pcm_s16le", wav], { input: Buffer.from(pcm.buffer) });

const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(work, "profile")}`,
  "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${wav}%noloop`,
  "--disable-features=AudioServiceSandbox",  // lets the audio service read the recording
  "--window-size=1440,1000", "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = "") => { if (!ok) fails++; console.log(ok ? "ok  " : "FAIL", name, extra); };

try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === "page"); } catch {}
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let seq = 0; const waits = new Map(), logs = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id) { waits.get(m.id)?.(m); waits.delete(m.id); }
    else if (m.method === "Runtime.exceptionThrown") logs.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    else if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) logs.push(m.params.type + ": " + m.params.args.map(a => a.value ?? a.description).join(" "));
  };
  const send = (method, params = {}) => new Promise(r => { const i = ++seq; waits.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async expr => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text + " in " + expr); return r.result?.result?.value; };
  const shot = async name => { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(path.join(shots, name + ".png"), Buffer.from(r.result.data, "base64")); };
  const until = async (expr, ms, what) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(expr)) return true; await sleep(100); } console.log("     timed out waiting for", what); return false; };
  const key = async (k, code, vk) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, text: type === "keyDown" && k === " " ? " " : undefined }); };

  await send("Runtime.enable"); await send("Page.enable");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "Math.random = () => 0;" + (level ? `localStorage.getItem("sayline.p.${id}") || localStorage.setItem("sayline.p.${id}", '{"level":${level},"top":${level}}');` : "") });
  await send("Page.navigate", { url: URL_ });
  await until(`document.getElementById("home")?.hidden === false && !!window.sayline`, 15000, "the main page");  // not there until the page has loaded
  check("first visit shows the main page", await js(`!document.getElementById("home").hidden && document.getElementById("practice").hidden`));
  await sleep(2500); await shot("1-home");
  await js(`document.getElementById("home-go").click()`);
  await sleep(300); await shot("2-picker");
  check("picker lists 75 languages", (await js(`document.querySelectorAll("#lang-list button").length`)) === 75);
  await js(`document.querySelector('#lang-list button[data-id="${id}"]').click()`);
  check("model downloads and loads", await until(`document.getElementById("status-text").textContent.includes("read it aloud")`, 90000, "the model"));
  check("the first sentence is shown", (await js(`window.sayline.state.sentence`)) === s0, s0);
  check("threads", true, `crossOriginIsolated=${await js("crossOriginIsolated")}`);
  await shot("3-ready");

  await key(" ", "Space", 32);
  check("Space starts listening", await until(`window.sayline.state.listening`, 8000, "the microphone"));
  check("the voice is drawn in the rhythm row", await until(`window.sayline.state.line.mine > 20`, 12000, "the line"), JSON.stringify(await js(`window.sayline.state.line`)));
  check("words light up while speaking", await until(`document.querySelectorAll("#sentence .u.lit").length > 0`, 12000, "lit words"));
  await shot("4-live");
  check("sentence 1 understood", await until(`document.getElementById("sentence").classList.contains("passed")`, 10000, "a pass"));
  await shot("5-passed");
  check("moves to sentence 2", await until(`window.sayline.state.sentence === ${JSON.stringify(s1)}`, 4000, "sentence 2"));
  check("sentence 2 understood, moves to 3", await until(`window.sayline.state.sentence === ${JSON.stringify(s2)}`, 20000, "sentence 3"));
  check("streak is 2", (await js(`window.sayline.state.progress.streak`)) === 2);
  check("a wrong reading is marked", await until(`!document.getElementById("heard").hidden && document.querySelectorAll("#sentence .u.miss").length > 0`, 20000, "a miss"));
  await sleep(250); await shot("6-missed");
  const secs = await js(`window.sayline.state.take`);
  check("the missed try can be played back", secs > 0.5 && secs < 15 && !(await js(`document.getElementById("k-me").disabled`)), secs + " s");
  console.log("     heard line:", await js(`document.getElementById("heard").textContent`));
  check("it stays on the sentence", (await js(`window.sayline.state.sentence`)) === s2);
  check("said again right: understood", await until(`window.sayline.state.sentence !== ${JSON.stringify(s2)}`, 25000, "the retry"));
  const st = await js(`window.sayline.state`);
  check("streak back to 0, 3 done today", st.progress.streak === 0 && Object.values(st.progress.days)[0] === 3, JSON.stringify({ streak: st.progress.streak, days: st.progress.days }));
  console.log("     figures:", await js(`document.querySelector(".lesson").innerText.replace(/\\n+/g, " ") + " pace " + window.sayline.state.progress.pace.map(Math.round)`));
  await key(" ", "Space", 32);
  check("Space stops", await until(`!window.sayline.state.listening`, 3000, "stop"));
  await js(`document.getElementById("brand").click()`);
  check("the name goes to the main page, which offers to continue", await js(`!document.getElementById("home").hidden && document.getElementById("home-go").textContent.startsWith("Continue with")`));
  await shot("6a-home-again");
  await js(`document.getElementById("home-go").click()`);
  check("and back to the same sentence", await js(`!document.getElementById("practice").hidden && !!window.sayline.state.sentence`));
  await js(`document.getElementById("k-reset").click()`);
  check("Start over asks first", (await js(`document.getElementById("s-today").textContent`)) === "3 of 20 today" && (await js(`document.getElementById("k-reset").textContent`)).includes("Clear"));
  await shot("6b-start-over");
  await js(`document.getElementById("k-reset").click()`);
  check("Start over clears the figures", (await js(`document.getElementById("s-today").textContent + "|" + window.sayline.state.progress.words.length + "|" + window.sayline.state.level`)) === "0 of 20 today|0|0");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(400); await shot("7-phone");
  await send("Emulation.clearDeviceMetricsOverride");
  await js(`document.querySelector('#o-theme [value="light"]').click()`);
  await sleep(300); await shot("8-light");
  for (const l of logs) console.log("     page", l);
  check("no page errors", !logs.some(l => l.startsWith("exception") || l.startsWith("error")));
  ws.close();
} finally {
  chrome.kill();
}
console.log(fails ? `${fails} FAILED` : "all passed", "· screenshots in", shots);
process.exit(fails ? 1 : 0);
