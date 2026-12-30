#!/usr/bin/env python3
"""Drops from data/*.json every sentence the block list of build_data.py now catches (checked on the English
side). Run it after the list changes, instead of rebuilding everything:  python3 tools/clean_data.py"""
import glob
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, "build_data.py"), encoding="utf-8").read()
scope = {"re": re}
exec(src[src.index("BLOCK = re.compile"):src.index("NAMES = ")], scope)  # the list itself, nothing else of the build
BLOCK = scope["BLOCK"]

for path in sorted(glob.glob(os.path.join(HERE, "..", "data", "*.json"))):
    name = os.path.basename(path)[:-5]
    if name.startswith("sound-"):
        continue
    data = json.load(open(path, encoding="utf-8"))
    before = sum(len(lv) for lv in data["levels"])
    english = lambda row: row[0] if name == "en" else row[1]
    data["levels"] = [[row for row in lv if not BLOCK.search(english(row))] for lv in data["levels"]]
    after = sum(len(lv) for lv in data["levels"])
    if after != before:
        json.dump(data, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
        print(f"{name}: removed {before - after}")
