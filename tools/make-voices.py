"""Records every sentence with an open voice model, for the "Listen" button: voice/<language>/<sentence number>.ogg

The model is Supertonic 3 (https://huggingface.co/Supertone/supertonic-3, 31 languages, about 400 MB, OpenRAIL-M).
It is only needed here, never by the page. Recordings that exist are kept, so it can be stopped and started again.

  pip install supertonic soundfile          and ffmpeg
  python3 tools/make-voices.py --model <folder with the model> [--voice F1] [--part 0/3] [language ...]
  node tools/check-voices-made.mjs          has the recogniser listen to each, deletes what was misread
  python3 tools/make-voices.py --voice M1 …  then reads those with another voice; check again

--part 0/3, 1/3, 2/3: three of these at the same time, each doing a third.
"""
import argparse, json, re, subprocess
from pathlib import Path
import numpy as np
from supertonic import TTS

ROOT = Path(__file__).resolve().parent.parent
LANGS = "en hi es fr de ja ko ar pt it ru id tr vi nl pl uk el sv da fi cs sk hu ro bg hr sl lt lv et".split()
a = argparse.ArgumentParser()
a.add_argument("langs", nargs="*"); a.add_argument("--model", required=True); a.add_argument("--voice", default="F1"); a.add_argument("--part", default="0/1")
a = a.parse_args()
part, parts = map(int, a.part.split("/"))
tts = TTS(model_dir=a.model, auto_download=False, intra_op_num_threads=2)
style = tts.get_voice_style(a.voice)

def said(row):  # Japanese by its reading: the model often picks the wrong one for a character
    return re.sub(r"\[([^|\]]+)\|([^\]]+)\]", lambda m: m[2].replace("|", ""), row[3]) if len(row) > 3 and row[3] else row[0]

for lang in a.langs or LANGS:
    out = ROOT / "voice" / lang; out.mkdir(parents=True, exist_ok=True)
    rows = [r for level in json.loads((ROOT / "data" / f"{lang}.json").read_text())["levels"] for r in level]
    made = 0
    for row in rows[part::parts]:
        to = out / f"{row[2]}.ogg"
        if to.exists(): continue
        try: wav, _ = tts.synthesize(said(row), voice_style=style, lang=lang, total_steps=8, speed=1.0)
        except Exception as e: print(lang, row[2], "failed:", e, flush=True); continue
        wav = np.asarray(wav, dtype=np.float32).squeeze()
        wav = wav * (0.8 / max(0.05, float(np.abs(wav).max())))
        tmp = out / f"{row[2]}.part{part}"
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(tts.sample_rate), "-ac", "1", "-i", "-", "-ar", "24000", "-c:a", "libopus", "-b:a", "20k", "-application", "voip", "-f", "ogg", str(tmp)], input=wav.tobytes(), check=True)
        tmp.rename(to); made += 1
    print(lang, "part", part, "made", made, flush=True)
