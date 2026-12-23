# Letterwise

Letterwise is a spelling recall trainer for people who know a word and can say it, but can't remember how it's spelled, sometimes not even well enough for autocorrect to help.

- **Look up:** say the word and see it spelled out large. Then type it once yourself before you copy it.
- **Practice:** the app says words from a list of 500 commonly misspelled words and you type them. Words you miss come back on a spaced schedule.
- **Track:** every answer, miss and look-up is logged, to your own Google Sheet or to your browser.
- **Anki:** export spoken "listen and spell" flashcards for Anki in one file.

**Try it:** https://rickychangster.github.io/letterwise/ (plain web page mode: results are saved in your browser).

![Practice screen after a wrong answer: the missing letters of "accommodate" are highlighted and the mistake is labelled "double letters"](docs/practice.png)

![Look-up screen: the spoken word "principle" shown large, with a note that it sounds like "principal" and the meaning of each](docs/lookup.png)

*Screenshots use sample data.*

## Features

**Look up**
- Say the word, or type it how it sounds ("nesesery", "fizishun"). The sound-it-out search covers about 30,000 common English words.
- Parts of the word that people often get wrong (double letters, ie/ei, silent letters, tricky endings) are underlined.
- Sound-alike words (principal/principle, their/there/they're and about 100 other groups) are flagged, with a short meaning for each, so you pick the right one.
- You type the word once before Copy unlocks, because writing it out helps you remember it better than copying.
- Every look-up is saved and added to your practice rounds.

**Practice**
- Rounds of 10 to 50 words, spoken aloud. For sound-alike words a short example phrase is spoken too ("principle, as in: a moral principle").
- A wrong answer shows exactly which letters you missed or added. It names the kind of mistake (double letters, ie/ei, vowel sounds, word ending, missing letter and so on) and asks you to type the word correctly once.
- Missed words come back later in the same round, then after 1 day, 3 days, 1 week, 3 weeks and 2 months (a Leitner box schedule).

**Progress**
- Answers, accuracy, look-ups, daily streak, most-missed words, and a breakdown of your mistake types.

**Anki export**
- A tab-separated `.txt` file with Anki's import headers, so File → Import needs no settings.
- *Listen and spell* cards: Anki's built-in text-to-speech says the word and you type it (note type *Basic (type in the answer)*).
- *Fix it* cards for missed words: your own misspelling is shown crossed out, and you type the correct spelling.
- Importing the same file again skips cards you already have.

## Ways to run it

Letterwise is one HTML page plus a dictionary file, with no server and no build step needed to use it. It runs in two modes.

| | Claude artifact | Plain web page |
|---|---|---|
| Voice input | Claude dictation | Chrome's Web Speech API |
| Spoken words | Device voice or Claude voice | Device voice |
| Where results go | Your Google Sheet (and the browser) | Your browser only (`localStorage`) |
| Anki file | Download | Download |

### As a plain web page

The live copy at https://rickychangster.github.io/letterwise/ is served by GitHub Pages straight from the `main` branch. To host your own, fork the repository and enable Pages (Settings → Pages → Deploy from a branch → `main`, `/ (root)`), or run it locally:

```sh
python3 -m http.server 8000
# open http://localhost:8000 in Chrome
```

Voice input needs Chrome (or another Chromium browser) and an `https://` or `localhost` address. Chrome's speech recognition sends audio to Google to transcribe it. Results stay in that browser, so clearing site data deletes them.

### As a Claude artifact (with Google Sheets)

On [claude.ai](https://claude.ai), Letterwise can save to your own Google Sheet through your Google Sheets connector. It uses the artifact runtime (`window.claude.use(...)`), which it detects when the page loads. To run it this way, ask Claude to publish `index.html` and `dict.json` as an artifact and to declare these capabilities:

```json
{
  "mcp": { "servers": [{ "server": "Google Sheets", "tools": ["get_values", "append_values"] }] },
  "dictation": {},
  "tts": {},
  "downloads": true,
  "ui": { "claims": "all" }
}
```

Without the artifact runtime, every one of these features turns off on its own and the plain web page mode takes over.

### Setting up the Google Sheet

1. Create a new Google Sheet.
2. Make three tabs named exactly **Practice**, **Missed** and **Lookups**.
3. Put these headers in row 1 of each:

   | Tab | A | B | C | D | E | F |
   |---|---|---|---|---|---|---|
   | Practice | Timestamp | Word | You typed | Result | Mistake type | Source |
   | Missed | Timestamp | Word | You typed | Mistake type | | |
   | Lookups | Timestamp | Word | Typed it back | | | |

4. Copy the sheet's URL (or just its ID) into **Progress → Settings → Google Sheet ID** and press **Save and reload data**.

Letterwise only appends rows and reads them back; it never edits or deletes. Typed text is stored with a leading apostrophe so that Sheets keeps it exactly as typed, instead of turning `=1+1` into `2`. If a save fails, the row waits in the browser and is retried every minute.

To build a copy with your own sheet as the default:

```sh
python3 scripts/build.py --sheet-id YOUR_SHEET_ID --out my-index.html
```

Keep that file to yourself; the public `index.html` contains no sheet ID.

## Importing into Anki

1. In Letterwise, open **Anki**, choose which words (missed, looked up, both, or all 500), and press **Download Anki file**.
2. In Anki on your computer, choose **File → Import** and pick the `.txt` file. The deck, note type and tags are set by the file.
3. Sync to study on your phone (AnkiDroid or AnkiMobile).

Cards are spoken by the device's own voice, so an English text-to-speech voice must be installed. Anki's AnkiConnect add-on would allow one-click syncing, but a page on claude.ai or GitHub Pages can't reach Anki on your computer, so the file import is used instead.

## Development

```sh
npm install                      # installs Playwright for the tests
npx playwright install chromium  # first time only
npm run build                    # src/template.html + data/*.json -> index.html
npm test                         # end-to-end smoke test in headless Chromium
```

The test serves the folder, fakes the Claude capabilities (Sheets, dictation, downloads) and checks the main flows: reading history from the sheet, practice logging, look-up with sound-alike words, the sound-it-out search, the Anki export, phone widths, and the plain web page mode.

### Project layout

```
index.html               built page: commit it after every change to src/ or data/
dict.json                ~30,000 common English words, most frequent first
src/template.html        page source with placeholders
data/words500.json       the 500 practice words
data/hints.json          example phrases spoken for sound-alike practice words
data/homophones.json     sound-alike groups with short meanings
scripts/build.py         fills the placeholders and writes index.html
scripts/build_dict.py    rebuilds dict.json (see THIRD_PARTY_NOTICES.md)
tests/smoke.test.js      end-to-end test
```

The page is plain HTML, CSS and JavaScript with no framework and no bundler, so it stays easy to read and edit.

### Rebuilding the dictionary

```sh
pip install pyspellchecker==0.9.1
npm pack word-list@4.1.0 && tar xzf word-list-4.1.0.tgz
python3 scripts/build_dict.py --words package/words.txt
```

The script reproduces the committed `dict.json` exactly.

## Privacy

Letterwise has no server, no account and no analytics. Your data stays in your browser and, if you set one up, in your own Google Sheet. Voice input goes through Claude's dictation or Chrome's speech recognition, depending on how you run it.

## Limitations

- On phones, the keyboard's suggestions and autocorrect can show or fix the spelling while you practice. Pages can't fully turn this off, so practice on a computer for honest results.
- Voice input needs a Chromium browser.
- If the connection drops just after a save, a row can be written to the sheet twice. Letterwise ignores the duplicate when it reads the sheet, but the extra row stays there.
- The sound-it-out search is a heuristic. It usually puts the right word in the top three, but not always first.
- The word lists are American English.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). The dictionary data comes from MIT-licensed projects; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
