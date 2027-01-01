// Everything on the page that needs no voice: menus, levels, hard words, progress, settings, phone widths, models
// fetched from where they are published, and opening without a connection (macOS: Chrome). It serves a copy without
// models/, as the deployed site is, and takes about half a minute.
//
//   node tools/ui-test.mjs [folder for screenshots]
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = process.argv[2] || mkdtempSync(path.join(tmpdir(), "sayline-ui-"));
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
mkdirSync(shots, { recursive: true });

// the headers vercel.json sets, and no models/
const HEAD = Object.fromEntries(JSON.parse(readFileSync(path.join(ROOT, "vercel.json"), "utf8")).headers[0].headers.map(h => [h.key, h.value]));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".png": "image/png", ".ogg": "audio/ogg", ".avif": "image/avif", ".webp": "image/webp" };
const asked = [];  // every request that reaches the server
const server = createServer((req, res) => {
  if (!req.url.startsWith("/models/")) asked.push(req.url);
  let p = new URL(req.url, "http://x").pathname; if (p === "/") p = "/index.html";
  let body; try { if (!p.startsWith("/models/") && !p.includes("..")) body = readFileSync(path.join(ROOT, p)); } catch {}
  res.writeHead(body ? 200 : 404, { ...HEAD, "content-type": TYPES[path.extname(p)] || "text/plain", "cache-control": "no-cache" });
  res.end(body || "Not found");
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const PAGE = `http://sayline.localhost:${server.address().port}/`;

const work = mkdtempSync(path.join(tmpdir(), "sayline-ui-test-")), port = 9900 + Math.floor(Math.random() * 90);
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${work}`, "--window-size=1440,1000", "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = "") => { if (!ok) fails++; console.log(ok ? "ok  " : "FAIL", name, extra); };

try {
  let target;
  for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === "page"); } catch {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let seq = 0; const waits = new Map(), errors = [];
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id) { waits.get(m.id)?.(m); waits.delete(m.id); } else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  const send = (method, params = {}) => new Promise(r => { const i = ++seq; waits.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async e => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.result?.exceptionDetails) throw new Error((r.result.exceptionDetails.exception?.description || "error") + " in " + e); return r.result?.result?.value; };
  const until = async (e, ms) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await js(e)) return true; } catch {} await sleep(100); } return false; };
  const shot = async n => { await sleep(250); const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(path.join(shots, n + ".png"), Buffer.from(r.result.data, "base64")); };
  const click = id => js(`document.getElementById("${id}").click()`);
  const text = id => js(`document.getElementById("${id}").textContent`);
  const key = async (k, vk) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, windowsVirtualKeyCode: vk }); };
  await send("Network.enable"); await send("Network.setBlockedURLs", { urls: ["*coolanalytics.dev*"], urlPatterns: [{ urlPattern: "https://coolanalytics.dev/*", block: true }] });  // a test is not a visit
  const open = async hash => { await send("Page.navigate", { url: "about:blank" }); await send("Page.navigate", { url: PAGE + hash }); await until(`!!window.sayline`, 5000); };
  await send("Runtime.enable"); await send("Page.enable");

  // a learner with a month behind them
  await open("");
  check("a new visitor starts at the main page", await js(`window.sayline.state.view === "home"`));
  await js(`location.hash = "#progress"`); await sleep(100);
  await js(`[...document.querySelectorAll("#quick button")].at(-1).click()`);
  check("All opens every language", (await js(`document.querySelectorAll("#lang-list button").length`)) === 75); await click("picker-close");
  check("no language yet: progress leads to the main page", await js(`window.sayline.state.view === "home" && !document.getElementById("home").hidden`));
  await js(`(() => {
    const d = n => { const x = new Date(); x.setDate(x.getDate() - n); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
    const days = {}, right = {}; for (let i = 0; i < 28; i++) if (i % 9 !== 5) { days[d(i)] = 6 + (i * 7) % 23; right[d(i)] = [80 - i, 90]; }
    localStorage.setItem("sayline.p.es", JSON.stringify({ level: 1, recent: [true, true, false, true, true], words: [[5, 5], [4, 5], [5, 6], [6, 6]], pace: [92, 110, 101, 118], streak: 2, days, right, best: 14, done: {}, again: [],
      hard: { carta: [2, "carta"], siempre: [4, "siempre"], trabajo: [2, "trabajo"], quiero: [1, "quiero"] } }));
    localStorage.setItem("sayline.lang", '"es"'); localStorage.setItem("sayline.recent", '["es","ja","hi"]'); })()`);
  await open("");
  check("someone with a language lands in practice", await until(`window.sayline.state.view === "practice" && !!window.sayline.state.sentence`, 5000));
  check("the model comes from where it is published", await until(`document.getElementById("status-text").textContent.includes("read it aloud")`, 90000), await text("status-text"));
  await shot("practice");

  check("5 levels, 3 not reached", await js(`document.querySelectorAll("#levels .tile").length === 5 && document.querySelectorAll("#levels .shut").length === 3`));
  check("the level says what it is", (await text("lv-now")).includes("Level 2") && (await text("lv-now")).includes("Short sentences"), await text("lv-now"));
  check("one word is marked as next", await js(`document.querySelectorAll("#sentence .now").length`) === 1);
  await js(`document.getElementById("lang-btn").click(); document.querySelector('#lang-list button[data-id="en"]').click(); document.getElementById("picker").close()`);
  check("English has recordings", await until(`window.sayline.state.lang === "en" && window.sayline.state.clip`, 5000));
  check("the rhythm row has the voice's shape", await until(`window.sayline.state.line.model > 15`, 3000), JSON.stringify(await js(`window.sayline.state.line`)));
  await click("k-listen"); check("Listen plays the recording", await until(`window.sayline.state.sounding > 0.5`, 3000)); await shot("listening");
  const follows = `(async () => { const at = new Set(), s = document.getElementById("sentence"), t = Date.now(); let on = false; while (Date.now() - t < 15000) { const i = [...s.querySelectorAll(".u")].findIndex(e => e.classList.contains("say")); if (i >= 0) { on = true; at.add(i); } else if (on) break; await new Promise(r => setTimeout(r, 20)); } return { at: [...at], words: s.querySelectorAll(".u").length, over: !s.classList.contains("reading") }; })()`;
  const along = r => r.over && r.at.length === r.words && r.at.every((x, i) => x === i);
  await click("k-listen"); const rec = await js(follows); check("the line follows the recording, word by word", along(rec), JSON.stringify(rec));
  await click("k-slow"); check("and slowly", await until(`window.sayline.state.sounding > 0.2`, 3000));
  await js(`document.querySelector("#meaning button").click()`); await shot("meaning-picker");
  check("the meaning has its own languages", (await js(`document.querySelectorAll("#lang-list button").length`)) === 24);
  await js(`document.querySelector('#lang-list button[data-id="hi"]').click()`);
  check("the meaning is in the language chosen", await until(`/[\\u0900-\\u097f]/.test(document.querySelector("#meaning span")?.textContent)`, 5000), await text("meaning")); await shot("meaning");
  await js(`document.querySelector("#meaning button").click(); document.querySelector('#lang-list button[data-id="ar"]').click()`);
  check("and can be changed", await until(`/[\\u0600-\\u06ff]/.test(document.querySelector("#meaning span")?.textContent)`, 5000), await text("meaning")); await shot("meaning-ar");
  check("no robot voice for single words", !/^(Eddy|Flo|Grand|Reed|Rocko|Sandy|Shelley)/.test(await js(`window.sayline.state.voice`)), await js(`window.sayline.state.voice`));
  await js(`document.getElementById("lang-btn").click(); document.querySelector('#lang-list button[data-id="es"]').click(); document.getElementById("picker").close()`); await until(`window.sayline.state.lang === "es" && !!window.sayline.state.sentence`, 5000);
  await click("k-listen"); const dev = await js(follows); check("and the device's voice", along(dev), JSON.stringify(dev));
  await js(`window.realVoices = speechSynthesis.getVoices; speechSynthesis.getVoices = () => []; location.hash = "#help"`); await sleep(100);
  await js(`location.hash = "#practice"`); await sleep(100); await key("ArrowRight", 39);
  await js(`(async () => { const r = window.fetch; window.fetch = (u, o) => String(u).endsWith(".ogg") ? Promise.reject(new Error("no recording")) : r(u, o); document.getElementById("k-skip").click(); await new Promise(f => setTimeout(f, 600)); document.getElementById("k-listen").click(); window.fetch = r; speechSynthesis.getVoices = window.realVoices; })()`);
  check("Listen without any voice says why", (await text("status-text")).startsWith("No sound for this sentence"), await text("status-text"));
  await key("ArrowRight", 39);
  const edges = await js(`[".lesson", "#sentence", "#meaning", "#status", ".keys"].map(q => { const r = document.querySelector(q).getBoundingClientRect(); return Math.round(r.left) + "-" + Math.round(r.right); })`);
  check("every row has the same left and right edge", new Set(edges).size === 1, [...new Set(edges)].join(" "));
  const first = await js(`window.sayline.state.sentence`);
  await key("ArrowRight", 39); const second = await js(`window.sayline.state.sentence`);
  await key("ArrowLeft", 37);
  check("→ next, ← back to the one before", first !== second && (await js(`window.sayline.state.sentence`)) === first);
  await click("p-focus");
  let all = true; const seen = new Set();
  for (let i = 0; i < 12; i++) { const s = await js(`window.sayline.state.sentence`); seen.add(s); if (!/carta|siempre|trabajo|quiero/i.test(s)) all = false; await key("ArrowRight", 39); }
  check("hard words: every sentence has one", all && seen.size > 2, seen.size + " different sentences");
  check("and says so", await js(`!document.getElementById("focus").hidden`));
  await click("focus"); check("back to all sentences", await js(`!window.sayline.state.focus && document.getElementById("focus").hidden`));
  await js(`document.querySelectorAll("#levels .tile")[3].click()`);
  check("a level can be jumped to", await js(`window.sayline.state.level === 3 && document.querySelectorAll("#levels .shut").length === 1`));
  await js(`document.querySelectorAll("#levels .tile")[4].click()`); await shot("long-sentence");
  check("the top level has no next one", (await text("lv-text")).includes("top level"));

  await js(`location.hash = "#progress"`); await sleep(150);
  check("30 days in the chart", await js(`document.querySelectorAll("#chart .hit").length === 30 && document.querySelectorAll("#chart .bar").length === 25`));
  check("days in a row", (await js(`document.getElementById("p-row").textContent`)) === "5 days in a row.");
  await js(`document.querySelectorAll("#chart .hit")[20].dispatchEvent(new PointerEvent("pointerenter"))`);
  check("the last seven days, and today", await js(`document.querySelectorAll("#p-week li").length === 7 && document.querySelectorAll("#p-week .today").length === 1 && document.getElementById("p-today").textContent === "6"`));
  check("a day's figures on hover", await js(`!document.querySelector("#chart .tip").hidden`));
  await shot("progress");
  await js(`document.getElementById("k-reset").scrollIntoView()`); await shot("progress-end");
  await js(`history.back()`); await sleep(150);
  check("the browser's back button works", await js(`window.sayline.state.view === "practice"`));
  await js(`location.hash = "#help"`); await shot("help");
  await click("credits-link"); check("Credits are in Help", await js(`(r => r.top >= 0 && r.bottom <= innerHeight)(document.getElementById("credits").getBoundingClientRect())`)); await shot("credits");
  await click("brand"); await sleep(700); await js(`document.querySelector(".quote").scrollIntoView({ block: "center" })`);
  check("the quote has its picture", await until(`document.querySelector(".quote img").naturalWidth > 0`, 4000)); await shot("home-quote"); await js(`scrollTo(0, 0)`);
  const said = await js(`document.getElementById("demo").textContent`);
  check("the words in the bubble light up", await until(`document.querySelectorAll("#demo .lit").length > 1`, 5000)); await shot("home");
  check("and it goes on to another language", await until(`document.getElementById("demo").textContent !== ${JSON.stringify(said)}`, 6000));
  await click("lang-btn"); check("languages used before come first", await js(`!document.getElementById("recent").hidden && document.querySelectorAll("#recent button").length > 0`)); await shot("picker"); await click("picker-close");
  await click("home-go");

  await click("set-btn"); await shot("settings");
  check("settings show what is chosen", (await js(`[...document.querySelectorAll("#settings :checked")].map(e => e.value).join()`)) === "20,true,true,dark,m");
  check("every setting ends on the same edge", (await js(`new Set([...document.querySelectorAll("#settings .seg")].map(e => Math.round(e.getBoundingClientRect().right))).size`)) === 1);
  await js(`document.querySelector('#o-goal [value="50"]').click(); document.querySelector('#o-theme [value="light"]').click()`);
  await click("settings-close");
  check("the goal and the look can be set", (await text("s-today")) === "6 of 50 today" && await js(`document.documentElement.dataset.theme === "light" && getComputedStyle(document.body).backgroundColor === "rgb(252, 251, 248)"`));
  await js(`document.querySelectorAll(".stars .count").forEach(b => { b.lastElementChild.textContent = "31"; b.hidden = false; })`);
  check("the star box holds its words and its number", await js(`(a => a.scrollWidth <= a.clientWidth && a.getBoundingClientRect().right <= document.querySelector("nav").getBoundingClientRect().right)(document.querySelector("#side .stars"))`));
  await shot("light");
  await js(`localStorage.setItem("sayline.theme", '"dark"')`);

  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await click("set-btn"); await shot("390-settings");
  check("settings fit a phone", await js(`(d => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth)(document.getElementById("settings"))`)); await click("settings-close");
  for (const [w, h] of [[1440, 1000], [390, 844]]) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: w < 800 ? 2 : 1, mobile: w < 800 });
    await send("Page.navigate", { url: PAGE + "article.html" }); await until(`document.querySelectorAll("figure img").length === 5 && document.images[0].complete`, 5000);
    await js(`document.querySelectorAll("img").forEach(i => i.loading = "eager")`);
    check(`the article, ${w} px wide: its images load, nothing runs off the side`, await until(`[...document.images].every(i => i.complete && i.naturalWidth) && document.documentElement.scrollWidth <= innerWidth`, 5000)); await shot(w + "-article");
    await js(`document.querySelectorAll("figure")[1].scrollIntoView({ block: "center" })`); await sleep(100); await shot(w + "-article-2");
  }
  await open("#practice"); await until(`!!window.sayline.state.sentence`, 8000);
  for (const [w, h] of [[390, 844], [320, 640], [500, 840], [620, 900], [768, 1024], [880, 700], [1100, 700]]) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: w < 800 });
    if (w > 860) { await js(`location.hash = "#practice"`); await sleep(120); check(`${w} px wide: the buttons are in one row`, await js(`new Set([...document.querySelectorAll(".keys button")].map(b => (r => Math.round((r.top + r.bottom) / 2))(b.getBoundingClientRect()))).size === 1`)); }
    for (const v of ["practice", "progress", "home", "help"]) {
      await js(`location.hash = "#${v}"`); await sleep(v === "home" ? 2600 : 120);  // the headline is read out first
      check(`${w} px wide, ${v}: nothing runs off the side`, await js(`document.documentElement.scrollWidth <= innerWidth`), await js(`document.documentElement.scrollWidth`) + "");
      if (v === "practice") check(`${w} px wide: the level and the day fit in one row`, await js(`(() => { const a = document.getElementById("lv-now").getBoundingClientRect(), b = document.getElementById("goal-bar").getBoundingClientRect(), d = document.getElementById("s-today"), was = d.textContent; d.textContent = "135 today ✓"; const c = d.getBoundingClientRect(), box = document.querySelector(".lesson").getBoundingClientRect(); d.textContent = was; return a.right < (b.width ? b.left : c.left) && c.right <= box.right + 1; })()`));
      if (v === "home") check(`${w} px wide: the bubble is on the face and off the words`, await js(`(() => {
        const box = q => document.querySelector(q).getBoundingClientRect(), d = document.getElementById("demo"), was = d.innerHTML; d.textContent = "Je parle français.";
        const b = box("#demo"), p = box(".poster"), face = box(".poster img"), off = ["#headline", ".poster .lead", "#home-go"].every(q => { const r = box(q); return b.left >= r.right || b.right <= r.left || b.top >= r.bottom || b.bottom <= r.top; });
        d.innerHTML = was; const beside = innerWidth < 620 || ["#headline", ".poster .lead", "#home-go"].every(q => box(q).right <= face.left + face.width * .06); return off && beside && b.left >= 0 && b.bottom <= p.bottom && b.right - 20 > face.left + face.width * .2 && b.right < face.right; })()`));
      if (w === 390 || v === "home" || (w === 1100 && v === "practice")) await shot(`${w}-${v}`);
    }
  }
  await send("Emulation.clearDeviceMetricsOverride");

  // what a visitor asks of the server (free hosting has a monthly limit)
  await open("#practice"); await until(`!!window.sayline.state.sentence`, 8000); await sleep(1500);
  asked.length = 0; await open(""); await until(`document.getElementById("status-text").textContent.includes("read it aloud")`, 15000); await sleep(1200);
  check("coming back asks for next to nothing", asked.length <= 3, asked.join(" "));
  asked.length = 0; await js(`(async () => { for (let i = 0; i < 40; i++) { document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", repeat: i > 0, bubbles: true })); await new Promise(r => setTimeout(r, 25)); } })()`); await sleep(500);
  check("holding → asks for one recording at most", asked.length <= 1, asked.join(" "));
  check("the stamps in sw.js are up to date", (() => { try { execFileSync("node", [path.join(ROOT, "tools/stamp.mjs"), "--check"]); return true; } catch { return false; } })(), "else: node tools/stamp.mjs");

  // the server goes away
  await js(`location.hash = "#practice"`); await sleep(1500);
  await new Promise(r => { server.close(r); server.closeAllConnections(); });
  await open("");
  check("opens without a server, ready to listen", await until(`document.getElementById("status-text").textContent.includes("read it aloud")`, 15000), await text("status-text"));
  for (const e of errors) console.log("     page", e);
  check("no page errors", !errors.length);
  ws.close();
} finally { chrome.kill(); server.close(); }
console.log(fails ? `${fails} FAILED` : "all passed", "· screenshots in", shots);
process.exit(fails ? 1 : 0);
