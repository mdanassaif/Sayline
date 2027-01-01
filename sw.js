// Keeps the page's own files, so that Sayline opens without a connection and a returning visitor asks the server for
// almost nothing. What is kept is used without asking again; the two stamps below change with the files (run
// `node tools/stamp.mjs` before publishing), and a new stamp makes the browser fetch them anew.
// The listening models are kept by js/engine.js instead.
const PAGE = "sayline-page-d04b955b";     // the page itself
const THINGS = "sayline-things-d544c6d3"; // sentences, recogniser, fonts, pictures: kept once they were used
const VOICE = "sayline-voice-1";          // recordings: a file never changes
const SHELL = ["./", "app.css", "icons.svg", "logo.svg", "manifest.webmanifest", "js/app.js", "js/engine.js", "js/langs.js", "js/match.js", "js/line.js", "js/progress.js", "voice/index.json"];
const base = new URL("./", self.location).href;
const ours = url => url.startsWith(base) && !url.startsWith(base + "models/") && !url.startsWith(base + "api/") && !url.endsWith("/sw.js");
const place = url => url.endsWith(".ogg") ? VOICE : /\/(data|engine|fonts|images)\//.test(url) ? THINGS : PAGE;
const local = /^(localhost|127\.0\.0\.1)$/.test(self.location.hostname);  // while working on it, always the newest file

self.addEventListener("install", ev => ev.waitUntil((async () => {
  // on a first visit the page has only just loaded these: the browser's own copy will do. A new version is fetched anew.
  const cache = self.registration.active ? "no-cache" : "default";
  await (await caches.open(PAGE)).addAll(SHELL.map(u => new Request(u, { cache })));
  await self.skipWaiting();
})()));
self.addEventListener("activate", ev => ev.waitUntil((async () => {
  for (const k of await caches.keys()) if (/^sayline-(page|things|voice)-/.test(k) && ![PAGE, THINGS, VOICE].includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));
const find = async q => { for (const k of [PAGE, THINGS, VOICE]) { const hit = await (await caches.open(k)).match(q, { ignoreSearch: true }); if (hit) return hit; } };
const keep = async (q, r) => { if (r.status === 200) await (await caches.open(place(new URL(q.url).href))).put(q, r).catch(() => {}); };
// what the page loaded before this worker was there
self.addEventListener("message", ev => ev.waitUntil((async () => {
  for (const u of new Set((ev.data?.keep || []).filter(ours))) if (!await find(u)) { const q = new Request(u); await fetch(q).then(r => keep(q, r)).catch(() => {}); }
})()));
self.addEventListener("fetch", ev => {
  const q = ev.request;
  if (q.method !== "GET" || !ours(q.url) || q.headers.has("range")) return;
  ev.respondWith((async () => {
    const kept = await find(q);
    if (kept && !local) return kept;
    try {
      const r = await fetch(q);
      ev.waitUntil(keep(q, r.clone()));
      return r;
    } catch (err) {
      const hit = kept || (q.mode === "navigate" && await find("./"));
      if (hit) return hit;
      throw err;
    }
  })());
});
