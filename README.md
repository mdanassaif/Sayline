<img src="logo.svg" width="56" alt="">

# Sayline

Learn to speak a language by reading it aloud. A sentence appears, you say it, and each word lights up when you
are understood. 75 languages. It listens inside the page: your voice never leaves your device, and there is
no account.

Speech recognition is [tinyasr](https://github.com/dkaraush/tinyasr) (WebAssembly, about 32 MB per language group,
downloaded once and kept by the browser). Sentences are from [Tatoeba](https://tatoeba.org).

## Run it

```bash
node tools/get-models.mjs        # the listening models, ~1.2 GB for all languages (or: get-models.mjs es hi ja)
node serve.mjs                   # http://localhost:4173
```

The first command is optional: a model that isn't in `models/` is fetched from where tinyasr publishes it.

There is nothing to build and no dependencies: plain HTML, CSS and JavaScript modules.

## Put it online

Any static host works. On Vercel: `vercel`, or import the repository; `vercel.json` has the settings and
`.vercelignore` leaves out the models, which are too big for a deployment. Cloudflare Pages and Netlify read
`_headers`. Both files set the two headers that let the recogniser use several threads; without them the page
still works, on one.

Before publishing a change, run `node tools/stamp.mjs`. Returning visitors use the files their browser kept, without asking
the server; the stamps tell it that there are new ones. A return visit is then about one request, a new sentence is one
small recording (7 KB).

The published site counts visits with a script from coolanalytics.dev (in the head of `index.html` and `article.html`; remove it in
a copy of your own).

Without `models/`, visitors' browsers get the models from tinyasr's GitHub repository, once per language. That is fine to
start with, but GitHub is not a file host and may slow or refuse heavy traffic. For many visitors, put the files
of `models/` in a bucket of your own (it must allow cross-origin requests) and name it in `index.html`:
`<meta name="sayline-models" content="https://…/models/">`.

## How it works

- `js/match.js` decides what was understood. Both the sentence and what was heard become rows of letters
  (lowercase, no punctuation, word boundaries kept), the rows are aligned, and a word is right when all of it was
  heard and nothing else was heard inside it. The same rule serves every script. Where words are not spaced
  (Chinese, Japanese, Thai, Lao, Khmer, Burmese) the unit is a character. Chinese and Cantonese characters that
  are read the same count as the same; Japanese is compared by its reading, which is shown over the kanji.
- A sentence passes when at least 85% of it was understood: every word of a short one, all but one of a longer
  one.
- A pause doesn't end a try: a beginning that was read right is kept, and judged together with what comes after it.
- A word said inside the sentence that isn't in it ("I don't like it" for "I like it") doesn't fail it, since
  recognisers add words of their own. It is shown in red under the sentence, which then stays a little longer.
- Eight of the last ten sentences understood at the first try opens the next level (longer sentences). A
  sentence missed at the first try comes back a few sentences later.
- A word missed at the first try becomes a hard word until it was right a few times. "Practice these" shows only
  sentences that have one.
- "Listen" plays a recording of the sentence in the languages listed in `voice/index.json`. For the others, and for single words, it uses
  a voice of the device.
- "Rhythm" shows the loudness of that recording above a line, and the learner's below it.
- "Hear me" plays back the last try. It is kept in memory only, until the next sentence.
- Progress is kept in the browser (`localStorage`), per language. `sw.js` keeps the page itself, so a language that
  was used once works without a connection.

| Path | What |
| --- | --- |
| `index.html`, `app.css`, `js/app.js` | the page |
| `article.html` | the article |
| `js/progress.js` | the progress page |
| `sw.js` | opening without a connection |
| `js/match.js` | what was said against what was to be read |
| `js/engine.js`, `engine/` | the recogniser's worker, its model files, the microphone |
| `js/langs.js` | the 75 languages and their models |
| `data/` | sentences per language, with their meaning in English |
| `js/line.js` | the "Rhythm" row |
| `voice/` | the sentences read aloud |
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

## Voices

`voice/<language>/<sentence number>.ogg` is made with Supertonic 3, an open model that runs on a normal computer:
`tools/make-voices.py` reads the sentences, `tools/check-voices-made.mjs` has the recogniser listen to each and deletes
what was misread. Both explain themselves at the top.

## Tests

```bash
node tools/match-test.mjs                 # the matching rules
node tools/pause-test.mjs en es           # long sentences read with a pause in the middle
node tools/check-voices.mjs 20 es hi ja   # a system voice reads sentences; how many are understood
node tools/browser-test.mjs es            # the whole page in Chrome, a voice as the learner (server running)
node tools/ui-test.mjs                     # everything that needs no voice, served as it is when deployed
```

## What it is not

It tells you whether you were understood, word by word. It does not grade your accent or explain a sound, and a
recogniser is sometimes wrong in both directions. Where there is no recording, "Listen" needs a voice
installed on the device.

## Licenses

- Sayline's own code: MIT (`LICENSE`).
- `engine/*.wasm` and the models: tinyasr, Apache-2.0 (`engine/LICENSE-tinyasr`). `engine/asr-worker.js` and
  `engine/asr-helper.js` are adapted from its web demo.
- `data/*.json`: sentences and translations from Tatoeba, CC BY 2.0 FR. Each sentence keeps its Tatoeba number
  (the page links to it).
- `data/sound-*.json`: readings from the Unicode Han Database, Unicode License v3.
- `fonts/InterVariable.woff2`: Inter, SIL Open Font License 1.1 (`fonts/LICENSE-Inter.txt`).
- `fonts/JetBrainsMono-*.woff2`: JetBrains Mono, SIL Open Font License 1.1 (`fonts/LICENSE-JetBrainsMono.txt`).
- `voice/`: made with [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) (model: OpenRAIL-M). It is a computer's
  voice, and whoever publishes it must say so, as the page does.
- `images/`: Rembrandt, two etchings of 1630 (Rijksmuseum and National Gallery of Art), Sharaku, 1794 (Cleveland Museum of
  Art) and the Tower of Babel (Rijksmuseum), all public domain; ears after Charles Le Brun,
  [Wellcome Collection](https://wellcomecollection.org/works/nk4avrmf), CC BY 4.0, recoloured.
- `icons.svg`: icons from [Lucide](https://lucide.dev), ISC License.
