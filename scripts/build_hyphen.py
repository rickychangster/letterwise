#!/usr/bin/env python3
"""Rebuild hyphen.json: US English hyphenation patterns used to split words into parts.

The patterns come from hyph_en_US.dic (LibreOffice/Hunspell, based on the Plain
TeX hyphenation table; BSD-style license, see THIRD_PARTY_NOTICES.md), as
shipped in the pyphen package.

Setup:
    pip download pyphen==0.19.0 --no-deps && python3 -m zipfile -e pyphen-0.19.0-py3-none-any.whl pyphen-x

Usage:
    python3 scripts/build_hyphen.py --dic pyphen-x/pyphen/dictionaries/hyph_en_US.dic
"""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dic", required=True, help="path to hyph_en_US.dic")
    args = ap.parse_args()
    lines = Path(args.dic).read_text(encoding="utf-8").split("\n")[5:]  # skip encoding and *HYPHENMIN headers
    patterns = [l.strip() for l in lines if l.strip() and not l.startswith("%")]
    # Keep plain patterns; drop the few that only handle typographic ligatures.
    patterns = [p for p in patterns if re.fullmatch(r"[.a-z0-9'’]+", p)]
    (ROOT / "hyphen.json").write_text(json.dumps(patterns, separators=(",", ":")))
    print(f"wrote {len(patterns)} patterns to hyphen.json")


if __name__ == "__main__":
    main()
