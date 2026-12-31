// Writes the stamps in sw.js: they change when the files change, and tell returning visitors' browsers to fetch them.
//   node tools/stamp.mjs           before publishing        node tools/stamp.mjs --check   only says whether it is needed
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = dir => readdirSync(path.join(ROOT, dir), { withFileTypes: true }).filter(d => !d.name.startsWith(".")).flatMap(d => d.isDirectory() ? files(path.join(dir, d.name)) : [path.join(dir, d.name)]).sort();
const hash = list => { const h = createHash("sha256"); for (const f of list) h.update(f + "\0").update(readFileSync(path.join(ROOT, f))); return h.digest("hex").slice(0, 8); };
const sw = path.join(ROOT, "sw.js"), old = readFileSync(sw, "utf8");
const page = hash(["index.html", "article.html", "app.css", "icons.svg", "logo.svg", "manifest.webmanifest", "voice/index.json", ...files("js")]);
const things = hash(["data", "engine", "fonts", "images"].flatMap(files));
const now = old.replace(/sayline-page-\w+/, "sayline-page-" + page).replace(/sayline-things-\w+/, "sayline-things-" + things);
if (process.argv.includes("--check")) { console.log(now === old ? "the stamps are right" : "sw.js needs new stamps: node tools/stamp.mjs"); process.exit(now === old ? 0 : 1); }
writeFileSync(sw, now); console.log(now === old ? "nothing changed" : `page ${page}, things ${things}`);
