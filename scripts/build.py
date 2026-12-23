#!/usr/bin/env python3
"""Build index.html from src/template.html and the JSON files in data/.

Usage:
    python3 scripts/build.py                 # public build, no Google Sheet ID
    python3 scripts/build.py --sheet-id ID   # personal build with your sheet as the default
"""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load(name):
    return json.dumps(json.loads((ROOT / "data" / name).read_text()))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sheet-id", default="", help="Google Sheet ID to use by default")
    ap.add_argument("--out", default=str(ROOT / "index.html"), help="output file")
    args = ap.parse_args()

    html = (ROOT / "src" / "template.html").read_text()
    for token, value in {
        "__WORDS__": load("words500.json"),
        "__HINTS__": load("hints.json"),
        "__HOMO__": load("homophones.json"),
        "__SHEET_ID__": json.dumps(args.sheet_id),
    }.items():
        if token not in html:
            raise SystemExit(f"placeholder {token} missing from template")
        html = html.replace(token, value)
    Path(args.out).write_text(html)
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
