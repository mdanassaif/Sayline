#!/usr/bin/env python3
"""Builds data/<lang>.json: the sentences people read aloud, with their meaning in English.

Source: Tatoeba's weekly exports (https://tatoeba.org/en/downloads, CC BY 2.0 FR), unpacked into one folder:
  sentences_detailed.csv  links.csv  user_languages.csv  transcriptions.csv
and Unihan_Readings.txt (unicode.org) for the Chinese and Cantonese sound tables.

  python3 tools/build_data.py <tatoeba folder> <Unihan_Readings.txt>

Rules, the same for every language:
  - only the language's own script, no digits, no brackets or quoted speech (a recogniser writes those its own way)
  - a sentence must have an English translation (its meaning line); for English, translations into MEANING_LANGS
  - five levels by length; sentences by people who list the language as native come first
  - nothing violent, crude, political or religious (checked on the English side)
"""
import json
import os
import random
import re
import sys
import unicodedata
from collections import defaultdict

SRC, UNIHAN = sys.argv[1], sys.argv[2]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
PER_LEVEL = 110  # more than is kept: tools/verify-data.mjs drops those a clear voice isn't understood on
POOL = 5000  # candidates kept per language and level while reading (native, and as many again from others)
EN_PER_LEVEL, EN_EACH = 220, 45  # English: at most this many per level; this many per meaning language
EN_POOL = 400000  # English: nearly all of them, to find those translated into the rarer MEANING_LANGS
random.seed(7)

# our id -> (Tatoeba code, scripts its letters may be in)
L, C, A = ("LATIN",), ("CYRILLIC",), ("ARABIC",)
LANGS = {
    "en": ("eng", L), "es": ("spa", L), "it": ("ita", L), "pt": ("por", L), "fr": ("fra", L), "de": ("deu", L),
    "ru": ("rus", C), "uk": ("ukr", C), "uz": ("uzb", L), "fa": ("pes", A), "km": ("khm", ("KHMER",)),
    "ar": ("ara", A), "id": ("ind", L), "ms": ("zsm", L), "zh": ("cmn", ("CJK",)), "tr": ("tur", L),
    "az": ("aze", L), "hi": ("hin", ("DEVANAGARI",)), "mr": ("mar", ("DEVANAGARI",)), "ur": ("urd", A),
    "pl": ("pol", L), "cs": ("ces", L), "sk": ("slk", L), "bg": ("bul", C), "sr": ("srp", C), "hr": ("hrv", L),
    "bs": ("bos", L), "sl": ("slv", L), "mk": ("mkd", C), "ko": ("kor", ("HANGUL",)), "vi": ("vie", L),
    "nl": ("nld", L), "sv": ("swe", L), "no": ("nob", L), "nn": ("nno", L), "da": ("dan", L), "is": ("isl", L),
    "af": ("afr", L), "ja": ("jpn", ("CJK", "HIRAGANA", "KATAKANA", "KATAKANA-HIRAGANA")), "he": ("heb", ("HEBREW",)),
    "kk": ("kaz", C), "ky": ("kir", C), "th": ("tha", ("THAI",)), "lo": ("lao", ("LAO",)), "my": ("mya", ("MYANMAR",)),
    "gu": ("guj", ("GUJARATI",)), "bn": ("ben", ("BENGALI",)), "pa": ("pan", ("GURMUKHI",)),
    "si": ("sin", ("SINHALA",)), "or": ("ori", ("ORIYA",)), "as": ("asm", ("BENGALI",)), "ta": ("tam", ("TAMIL",)),
    "te": ("tel", ("TELUGU",)), "kn": ("kan", ("KANNADA",)), "ml": ("mal", ("MALAYALAM",)), "hu": ("hun", L),
    "fi": ("fin", L), "et": ("est", L), "ro": ("ron", L), "sq": ("sqi", L), "el": ("ell", ("GREEK",)),
    "ka": ("kat", ("GEORGIAN",)), "hy": ("hye", ("ARMENIAN",)), "yue": ("yue", ("CJK",)), "lt": ("lit", L),
    "lv": ("lvs", L), "kmr": ("kmr", L), "ckb": ("ckb", A), "tt": ("tat", C), "ba": ("bak", C), "mn": ("mon", C),
    "tg": ("tgk", C), "tk": ("tuk", L), "am": ("amh", ("ETHIOPIC",)), "be": ("bel", C),
}
CODE = {t: k for k, (t, _) in LANGS.items()}
# no spaces between words: length is counted in letters. (lo, hi) per level
HAN = {"zh", "yue", "ja"}
UNSPACED = {"th", "lo", "km", "my"}
WORD_LEVELS = [(2, 3), (4, 5), (6, 7), (8, 10), (11, 14)]
HAN_LEVELS = [(2, 5), (6, 9), (10, 14), (15, 20), (21, 28)]
UNSPACED_LEVELS = [(4, 9), (10, 16), (17, 24), (25, 34), (35, 48)]
# when the language learned is English, its meaning line can be in one of these
MEANING_LANGS = ["hi", "es", "pt", "ru", "ar", "zh", "fr", "de", "ja", "id", "tr", "ur", "bn", "vi", "ko", "it",
                 "fa", "pl", "uk", "nl", "mr", "ta", "te", "th"]

BLOCK = re.compile(r"\b(" + "|".join("""kill killed killing kills murder murdered murderer suicide die died dies dying
dead death deaths sex sexy sexual rape raped naked nude porn drunk drug drugs gun guns shoot shot blood bloody damn
hell shit fuck fucking bitch bastard idiot idiots stupid hate hates hated terrorist terrorists bomb bombs war wars
weapon weapons stab stabbed corpse hang hanged prostitute whore penis vagina breasts slave slaves racist nazi nazis
hitler kidnap kidnapped abortion funeral grave prison jail ugly fat god gods jesus christ allah muslim muslims jew
jews jewish christian christians islam bible quran church israel palestine trump putin stalin communist communism
fascist beer wine whisky vodka cigarette cigarettes smoke smoking gamble gambling crazy insane cancer torture
tortured beat beaten slap slapped fart piss ass butt virgin lover affair divorce divorced pregnant devil satan
ghost ghosts blind deaf dumb moron fool loser condom underwear panties bra boobs horny erotic orgasm crap jerk
screw screwed""".split() + [r"sle(?:ep|pt|eping)\s+with", r"ma(?:k|d)e\s+love", r"in\s+bed\s+with"]) + r")\b", re.I)
NAMES = re.compile(r"\b(Tom|Mary|Tom's|Mary's)\b")
BAD_CHARS = set("@#%&*/\\\"")

_script = {}
def script_of(ch):
    s = _script.get(ch)
    if s is None:
        try:
            s = unicodedata.name(ch).split(" ")[0]
        except ValueError:
            s = "?"
        _script[ch] = s
    return s

_cat = {}
def cat(ch):
    c = _cat.get(ch)
    if c is None:
        c = _cat[ch] = unicodedata.category(ch)
    return c

def letters(text):
    return sum(1 for ch in text if cat(ch)[0] == "L")

def clean(text, lang, scripts):
    """The level (0-4) this sentence belongs to, or None when it can't be used."""
    if not text or len(text) > 160 or text != text.strip() or "\n" in text:
        return None
    n = 0
    for ch in text:
        c = cat(ch)
        if c[0] == "L":
            if script_of(ch) not in scripts:
                return None
            n += 1
        elif c[0] == "M":
            continue
        elif c[0] == "N" or c in ("Ps", "Pe", "So", "Sm", "Sc", "Sk", "Co", "Cn", "Cc") or ch in BAD_CHARS:
            return None
    if n == 0:
        return None
    if lang in HAN:
        if lang == "zh":
            try:
                text.encode("gb2312")  # Simplified only: what the recogniser writes
            except UnicodeEncodeError:
                return None
        levels = HAN_LEVELS
    elif lang in UNSPACED:
        levels = UNSPACED_LEVELS
    else:
        words = [w for w in text.split() if any(cat(ch)[0] == "L" for ch in w)]
        if any(len(w) > 22 for w in words) or (text.isupper() and len(text) > 3):
            return None
        n, levels = len(words), WORD_LEVELS
    for i, (lo, hi) in enumerate(levels):
        if lo <= n <= hi:
            return i
    return None

def rows(name):
    with open(os.path.join(SRC, name), encoding="utf-8", newline="\n") as f:
        for line in f:
            yield line.rstrip("\n").split("\t")

# ---- who is native in what
native = set()
for r in rows("user_languages.csv"):
    if len(r) >= 3 and r[1] == "5":
        native.add((r[0], r[2]))

# ---- reviewed Japanese readings: [漢字|かん|じ] with kana around it
readings = {}
for r in rows("transcriptions.csv"):
    if len(r) >= 5 and r[1] == "jpn" and r[2] == "Hrkt" and r[3]:
        readings[int(r[0])] = r[4]

# ---- pass 1: candidates per language and level (a bounded random sample; natives kept apart)
pools = defaultdict(lambda: [[], 0])  # (lang, level, is_native) -> [items, seen]
for r in rows("sentences_detailed.csv"):
    if len(r) < 4 or r[1] not in CODE:
        continue
    lang = CODE[r[1]]
    sid, text, user = int(r[0]), r[2], r[3]
    lv = clean(text, lang, LANGS[lang][1])
    if lv is None or (lang == "ja" and sid not in readings):
        continue
    p = pools[(lang, lv, (r[1], user) in native)]
    p[1] += 1
    cap = EN_POOL if lang == "en" else POOL
    if len(p[0]) < cap:
        p[0].append((sid, text))
    else:
        j = random.randrange(p[1])
        if j < cap:
            p[0][j] = (sid, text)

cand = {}  # id -> lang
for (lang, lv, nat), (items, _) in pools.items():
    for sid, _ in items:
        cand[sid] = lang
print("candidates", len(cand), file=sys.stderr)

# ---- links: what each candidate is translated to
links = defaultdict(list)
for r in rows("links.csv"):
    a = int(r[0])
    if a in cand:
        links[a].append(int(r[1]))
want = {b for bs in links.values() for b in bs}

# ---- pass 2: the text of those translations (English for every language; MEANING_LANGS for English)
m_code = {LANGS[k][0]: k for k in MEANING_LANGS}
trans = {}  # id -> (lang id, text)
for r in rows("sentences_detailed.csv"):
    if len(r) < 3:
        continue
    sid = int(r[0])
    if sid in want and (r[1] == "eng" or r[1] in m_code):
        trans[sid] = ("en" if r[1] == "eng" else m_code[r[1]], r[2])

def norm_key(text):
    return "".join(ch.lower() for ch in text if cat(ch)[0] in "LM")

def meanings(sid):
    return [trans[b] for b in links.get(sid, []) if b in trans]

# how seldom an English candidate has a translation into each of MEANING_LANGS (1 / how many do)
_have = defaultdict(int)
for (lang_, lv_, nat_), (items_, _) in pools.items():
    if lang_ == "en":
        for sid_, _ in items_:
            for l_ in {l for l, _ in meanings(sid_)}:
                _have[l_] += 1
rarity = defaultdict(float, {l: 1.0 / n for l, n in _have.items() if l != "en"})

def pick(lang):
    """Up to PER_LEVEL sentences per level: natives first, no near-duplicates, few Tom-and-Mary sentences.
    A level too thin to practise on (under 10) is folded into the one before it."""
    levels, seen = [], set()
    for lv in range(5):
        out, names = [], 0
        got = defaultdict(int)  # English: sentences so far that have a meaning in each of MEANING_LANGS
        for nat in (True, False):
            items = list(pools.get((lang, lv, nat), [[], 0])[0])
            random.shuffle(items)
            if lang == "en":  # those translated into the most of MEANING_LANGS first, the rarer ones counting more
                items.sort(key=lambda it: -sum(rarity[l] for l in {l for l, _ in meanings(it[0])}))
            for sid, text in items:
                if len(out) >= (EN_PER_LEVEL if lang == "en" else PER_LEVEL):
                    break
                key = norm_key(text)
                if key in seen:
                    continue
                tr = meanings(sid)
                if lang == "en":
                    ms = {}
                    for l, t in tr:
                        if l != "en" and l not in ms:
                            ms[l] = t
                    # kept while it adds to a language that is still short of EN_EACH at this level
                    if len(ms) < 3 or BLOCK.search(text) or all(got[l] >= EN_EACH for l in ms):
                        continue
                    name_text, meaning = text, ms
                else:
                    en = [t for l, t in tr if l == "en"]
                    if not en:
                        continue
                    meaning = min(en, key=len)
                    if BLOCK.search(meaning) or len(meaning) > 140:
                        continue
                    name_text = meaning
                if NAMES.search(name_text):
                    if names >= PER_LEVEL * 0.12:
                        continue
                    names += 1
                seen.add(key)
                if lang == "en":
                    for l in meaning:
                        got[l] += 1
                row = [text, meaning, sid]
                if lang == "ja":
                    row.append(readings[sid])
                out.append(row)
        if levels and len(out) < 10:
            levels[-1].extend(out)
        else:
            levels.append(out)
    return levels

os.makedirs(OUT, exist_ok=True)
summary = {}
for lang in LANGS:
    levels = pick(lang)
    summary[lang] = [len(x) for x in levels]
    if lang == "en":
        os.makedirs(os.path.join(OUT, "en-meaning"), exist_ok=True)
        for ml in MEANING_LANGS:
            with open(os.path.join(OUT, "en-meaning", ml + ".json"), "w", encoding="utf-8") as f:
                json.dump({row[2]: row[1][ml] for lv in levels for row in lv if ml in row[1]}, f, ensure_ascii=False, separators=(",", ":"))
        levels = [[[row[0], None, row[2]] for row in lv] for lv in levels]
    with open(os.path.join(OUT, lang + ".json"), "w", encoding="utf-8") as f:
        json.dump({"levels": levels}, f, ensure_ascii=False, separators=(",", ":"))

# ---- sound tables: two Han characters that are read the same count as the same when spoken
def sound_table(field, keep):
    out = {}
    with open(UNIHAN, encoding="utf-8") as f:
        for line in f:
            p = line.rstrip("\n").split("\t")
            if len(p) == 3 and p[1] == field:
                ch = chr(int(p[0][2:], 16))
                if keep(ch):
                    out[ch] = p[2]
    return out

def in_codec(codec):
    def ok(ch):
        try:
            ch.encode(codec)
            return True
        except UnicodeEncodeError:
            return False
    return ok

gb, big5 = in_codec("gb2312"), in_codec("big5hkscs")
for name, table in (("zh", sound_table("kMandarin", gb)), ("yue", sound_table("kCantonese", lambda ch: gb(ch) or big5(ch)))):
    with open(os.path.join(OUT, f"sound-{name}.json"), "w", encoding="utf-8") as f:
        json.dump(table, f, ensure_ascii=False, separators=(",", ":"))
    print("sound", name, len(table), file=sys.stderr)

for lang, counts in summary.items():
    print(f"{lang:4} {sum(counts):4} {counts}")
