<img src="logo.svg" width="56" alt="">

# Sayline

Learn to speak a language by reading it aloud. A sentence appears, you say it, and each word turns green when you
are understood. 75 languages. It listens inside the page: your voice never leaves your device, there is no
account and no server.

Speech recognition is [tinyasr](https://github.com/dkaraush/tinyasr) (WebAssembly, about 32 MB per language group,
downloaded once and kept by the browser). Sentences are from [Tatoeba](https://tatoeba.org).

## Run it

```bash
node tools/get-models.mjs        # the listening models, ~1.2 GB for all languages (or: get-models.mjs es hi ja)
node serve.mjs                   # http://localhost:4173
```

There is nothing to build and no dependencies: plain HTML, CSS and JavaScript modules. Any static host works.
`_headers` sets the two headers that let the recogniser use several threads (Cloudflare Pages and Netlify read
it); without them the page still works, on one thread. To keep the models in a bucket instead of next to the
page, set `<meta name="sayline-models" content="https://…/models/">`.

## How it works

- `js/match.js` decides what was understood. Both the sentence and what was heard become rows of letters
  (lowercase, no punctuation, word boundaries kept), the rows are aligned, and a word is right when all of it was
  heard and nothing else was heard inside it. The same rule serves every script. Where words are not spaced
  (Chinese, Japanese, Thai, Lao, Khmer, Burmese) the unit is a character. Chinese and Cantonese characters that
  are read the same count as the same; Japanese is compared by its reading, which is shown over the kanji.
- A sentence passes when at least 85% of it was understood: every word of a short one, all but one of a longer
  one.
- A word said inside the sentence that isn't in it ("I don't like it" for "I like it") doesn't fail it, since
  recognisers add words of their own. It is shown in red under the sentence, which then stays a little longer.
- Eight of the last ten sentences understood at the first try opens the next level (longer sentences). A
  sentence missed at the first try comes back a few sentences later.
- Progress is kept in the browser (`localStorage`), per language.

| Path | What |
| --- | --- |
| `index.html`, `app.css`, `js/app.js` | the page |
| `js/match.js` | what was said against what was to be read |
| `js/engine.js`, `engine/` | the recogniser's worker, its model files, the microphone |
| `js/langs.js` | the 75 languages and their models |
| `data/` | sentences per language, with their meaning in English |
| `tools/` | building and checking the sentences; tests |

## Sentences

`data/<language>.json` is built in two steps:

```bash
python3 tools/build_data.py <folder with Tatoeba's exports> <Unihan_Readings.txt>
node tools/verify-data.mjs       # macOS: needs `say` and ffmpeg
python3 tools/clean_data.py      # only after the block list in build_data.py changed: drops what it now catches
```

The first picks short sentences in the language's own script that have an English translation, in five levels
by length, preferring sentences by native speakers. The second has a system voice read every sentence and keeps
those the recogniser writes back word for word, so a learner isn't marked wrong for something the recogniser
can't write the way it is printed. Languages without a macOS voice skip that check (`"checked": false` in their
file) and will be rougher.

## Tests

```bash
node tools/match-test.mjs                 # the matching rules
node tools/check-voices.mjs 20 es hi ja   # a system voice reads sentences; how many are understood
node tools/browser-test.mjs es            # the whole page in Chrome, a voice as the learner (server running)
```

## What it is not

It tells you whether you were understood, word by word. It does not grade your accent or explain a sound, and a
recogniser is sometimes wrong in both directions. "Listen" uses the voices installed on your device, so it is
missing for languages your system has no voice for.

## Licenses

- Sayline's own code: MIT (`LICENSE`).
- `engine/*.wasm` and the models: tinyasr, Apache-2.0 (`engine/LICENSE-tinyasr`). `engine/asr-worker.js` and
  `engine/asr-helper.js` are adapted from its web demo.
- `data/*.json`: sentences and translations from Tatoeba, CC BY 2.0 FR. Each sentence keeps its Tatoeba number
  (the page links to it).
- `data/sound-*.json`: readings from the Unicode Han Database, Unicode License v3.
- `fonts/InterVariable.woff2`: Inter, SIL Open Font License 1.1 (`fonts/LICENSE-Inter.txt`).
