#!/usr/bin/env python3
"""Build index.html, privacy.html, support.html and licenses.html from src/template.html and the files in data/.

Usage:
    python3 scripts/build.py                          # public build
    python3 scripts/build.py --sheet-id ID            # personal build with your Google Sheet as the default
    python3 scripts/build.py --support-url URL        # show a "Support Letterwise" link on the web (https only)
    python3 scripts/build.py --out path/index.html    # write somewhere else (licenses.html goes next to it)

Options can also come from environment variables: LETTERWISE_SHEET_ID,
LETTERWISE_SUPPORT_URL, LETTERWISE_SITE_URL.
"""
import argparse
import html
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SITE = "https://rickychangster.github.io/letterwise/"


def load(name):
    return json.dumps(json.loads((ROOT / "data" / name).read_text()))


def licenses_page():
    body = "".join(
        f"<h2>{html.escape(title)}</h2><pre>{html.escape((ROOT / name).read_text())}</pre>"
        for title, name in [("Letterwise", "LICENSE"), ("Third-party notices", "THIRD_PARTY_NOTICES.md")]
    )
    return (ROOT / "src" / "page.html").read_text().replace("__TITLE__", "Open-source licenses").replace(
        "__BODY__", "<h1>Open-source licenses</h1><p>Letterwise and the data it uses are open source. These are their licenses.</p>" + body
    )


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sheet-id", default=os.environ.get("LETTERWISE_SHEET_ID", ""), help="Google Sheet ID to use by default")
    ap.add_argument("--support-url", default=os.environ.get("LETTERWISE_SUPPORT_URL", ""), help="https link for the web-only Support Letterwise button")
    ap.add_argument("--site-url", default=os.environ.get("LETTERWISE_SITE_URL", DEFAULT_SITE), help="where privacy.html and friends are published")
    ap.add_argument("--out", default=str(ROOT / "index.html"), help="output file")
    args = ap.parse_args()
    if args.support_url and not args.support_url.startswith("https://"):
        raise SystemExit("--support-url must start with https://")
    if not args.site_url.endswith("/"):
        args.site_url += "/"

    version = json.loads((ROOT / "package.json").read_text())["version"]
    page = (ROOT / "src" / "template.html").read_text()
    for token, value in {
        "__WORDS__": load("words500.json"),
        "__HINTS__": load("hints.json"),
        "__HOMO__": load("homophones.json"),
        "__DAILY__": load("daily-words.json"),
        "__MATURE__": load("mature-words.json"),
        "__UK__": load("uk-spellings.json"),
        "__ENDINGS__": load("endings.json"),
        "__SHEET_ID__": json.dumps(args.sheet_id),
        "__VERSION__": json.dumps(version),
        "__SUPPORT_URL__": json.dumps(args.support_url),
        "__SITE_URL__": json.dumps(args.site_url),
    }.items():
        if token not in page:
            raise SystemExit(f"placeholder {token} missing from template")
        page = page.replace(token, value)
    out = Path(args.out)
    out.write_text(page)
    template = (ROOT / "src" / "page.html").read_text()
    pages = {"licenses.html": licenses_page()}
    for name in ["privacy", "support"]:
        body = (ROOT / "src" / "pages" / f"{name}.html").read_text()
        title = body.split("<h1>", 1)[1].split("</h1>", 1)[0]
        pages[f"{name}.html"] = template.replace("__TITLE__", html.escape(title)).replace("__BODY__", body)
    for name, text in pages.items():
        (out.parent / name).write_text(text)
    print(f"wrote {out} and {', '.join(pages)} (version {version})")


if __name__ == "__main__":
    main()
