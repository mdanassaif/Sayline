// A small static server for working on Sayline: node serve.mjs [port]
// It sends the two headers that let the recogniser use several threads (the page also works without them, on one).
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { GET as stars } from "./api/stars.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = +process.argv[2] || 4173;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".webmanifest": "application/manifest+json", ".json": "application/json; charset=utf-8", ".wasm": "application/wasm",
  ".gz": "application/gzip", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".ogg": "audio/ogg", ".avif": "image/avif", ".webp": "image/webp", ".ico": "image/x-icon" };

createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p === "/api/stars") { const r = await stars(); res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text()); }
  if (p.endsWith("/")) p += "index.html";
  const file = path.join(ROOT, path.normalize(p));
  let st;
  try { st = statSync(file); } catch {}
  if (!file.startsWith(ROOT + path.sep) || !st?.isFile()) { res.writeHead(404, { "content-type": "text/plain" }); return res.end("Not found"); }
  res.writeHead(200, {
    "content-type": TYPES[path.extname(file)] || "application/octet-stream",
    "content-length": st.size,
    "cache-control": "no-cache",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-embedder-policy": "require-corp",
  });
  createReadStream(file).pipe(res);
}).listen(PORT, "127.0.0.1", () => console.log(`Sayline: http://localhost:${PORT}`));
