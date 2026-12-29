#!/usr/bin/env python3
"""Rebuild hyphen.json and hyphen-gb.json: hyphenation patterns used to split words into parts.

hyphen.json: US English patterns from hyph_en_US.dic (LibreOffice/Hunspell, based on
the Plain TeX hyphenation table; BSD-style license, see THIRD_PARTY_NOTICES.md).

hyphen-gb.json (spelling modes, slice 18): British English patterns from
hyph_en_GB.dic (LibreOffice/Hunspell conversion of ukhyphen.tex by Dominik Wujastyk
and Graham Toal). Used for British and Canadian forms (colour, realise). The
ukhyphen.tex conditions require a modified copy to carry the same conditions and
not to be named like the original, so the file is an object holding the license
text with the patterns: {"license": "...", "patterns": [...]}.

Both dictionaries are shipped in the pyphen package.

Setup:
    pip download pyphen==0.19.0 --no-deps && python3 -m zipfile -e pyphen-0.19.0-py3-none-any.whl pyphen-x

Usage:
    python3 scripts/build_hyphen.py --dic pyphen-x/pyphen/dictionaries/hyph_en_US.dic
    python3 scripts/build_hyphen.py --gb --dic pyphen-x/pyphen/dictionaries/hyph_en_GB.dic \
        --readme pyphen-x/pyphen/dictionaries/README_hyph_en_GB.txt
"""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def patterns_of(dic):
    lines = Path(dic).read_text(encoding="utf-8").split("\n")[5:]  # skip encoding and *HYPHENMIN headers
    patterns = [l.strip() for l in lines if l.strip() and not l.startswith("%")]
    # Keep plain patterns; drop the few that only handle typographic ligatures.
    return [p for p in patterns if re.fullmatch(r"[.a-z0-9'’]+", p)]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dic", required=True, help="path to hyph_en_US.dic (or hyph_en_GB.dic with --gb)")
    ap.add_argument("--gb", action="store_true", help="build hyphen-gb.json from the British patterns")
    ap.add_argument("--readme", help="with --gb: README_hyph_en_GB.txt, whose license sections are carried in the file")
    args = ap.parse_args()
    patterns = patterns_of(args.dic)
    if not args.gb:
        (ROOT / "hyphen.json").write_text(json.dumps(patterns, separators=(",", ":")))
        print(f"wrote {len(patterns)} patterns to hyphen.json")
        return
    if not args.readme:
        ap.error("--gb needs --readme (the license text travels with the patterns)")
    readme = Path(args.readme).read_text(encoding="utf-8")
    # The BSD-style license of the conversion, and the original ukhyphen.tex license and conditions, verbatim.
    lic = readme[readme.index("License"):readme.index("Conversion:")].strip()
    orig = readme[readme.index("Original License"):].strip()
    assert "must contain conditions identical to these" in orig, "the ukhyphen.tex conditions are missing"
    text = ("British English hyphenation patterns from hyph_en_GB.dic (version 2011-10-07, LibreOffice/Hunspell), "
            "as shipped in pyphen 0.19.0, converted to JSON for Letterwise (ligature-only patterns dropped).\n\n"
            + lic + "\n\n" + orig)
    out = {"license": text, "patterns": patterns}
    (ROOT / "hyphen-gb.json").write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    print(f"wrote {len(patterns)} patterns to hyphen-gb.json")


if __name__ == "__main__":
    main()
