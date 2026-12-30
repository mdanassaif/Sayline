// Downloads the listening models into models/ (about 1.2 GB for all 75 languages; they are not kept in this
// repository). They come from tinyasr, at the commit the bundled engine/*.wasm was built from.
//
//   node tools/get-models.mjs            every language
//   node tools/get-models.mjs es hi ja   only these
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { LANGS } from "../js/langs.js";

const COMMIT = "c2e03f26442ab2e4b9e14c3919a85eede2f86d84";
const BASE = `https://raw.githubusercontent.com/dkaraush/tinyasr/${COMMIT}/models/`;
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "models");
const only = process.argv.slice(2);
const files = new Set(["silero_vad.onnx.gz"]);
for (const l of LANGS) if (!only.length || only.includes(l.id)) files.add(l.model + ".gz");

mkdirSync(OUT, { recursive: true });
for (const f of files) {
  const to = path.join(OUT, f);
  if (existsSync(to)) { console.log("have", f); continue; }
  const r = await fetch(BASE + f);
  if (!r.ok) { console.error("failed", f, r.status); process.exitCode = 1; continue; }
  writeFileSync(to, Buffer.from(await r.arrayBuffer()));
  console.log("got ", f);
}
