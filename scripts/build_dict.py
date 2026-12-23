#!/usr/bin/env python3
"""Rebuild dict.json: common English words, most frequent first.

Words come from the word-list npm package (a word must be in it to count as
a real word). Their order comes from pyspellchecker's English frequency data.
The 500 practice words are added at the end if they are missing.

Setup:
    pip install pyspellchecker==0.9.1
    npm pack word-list@4.1.0 && tar xzf word-list-4.1.0.tgz   # gives package/words.txt

Usage:
    python3 scripts/build_dict.py --words package/words.txt [--size 30000]
"""
import argparse
import gzip
import json
from pathlib import Path

import spellchecker

ROOT = Path(__file__).resolve().parent.parent

# Contractions written without the apostrophe, and slang, that the
# frequency data counts as words. They are misspellings in writing.
EXCLUDE = set("""
dont cant im ive didnt doesnt isnt youre thats whats theyre wouldnt couldnt
shouldnt wasnt arent youll youve weve theyve hadnt hasnt havent werent aint
gonna wanna gotta hes shes alot theres heres whos itll thatll dunno ya yall em
""".split())


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--words", required=True, help="path to word-list's words.txt")
    ap.add_argument("--size", type=int, default=30000)
    args = ap.parse_args()

    freq_path = Path(spellchecker.__file__).parent / "resources" / "en.json.gz"
    freq = json.loads(gzip.open(freq_path).read())
    valid = {line.strip() for line in open(args.words, encoding="utf-8")}

    ranked = sorted(freq.items(), key=lambda kv: -kv[1])
    words = [w for w, _ in ranked
             if w.isascii() and w.isalpha() and len(w) >= 2 and w in valid and w not in EXCLUDE]
    words = words[: args.size]

    present = set(words)
    for w in json.loads((ROOT / "data" / "words500.json").read_text()):
        if w.lower() not in present:
            words.append(w.lower())
            present.add(w.lower())

    (ROOT / "dict.json").write_text(json.dumps(words, separators=(",", ":")))
    print(f"wrote {len(words)} words to dict.json")


if __name__ == "__main__":
    main()
