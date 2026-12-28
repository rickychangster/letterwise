# Letterwise

Letterwise is a spelling recall trainer for people who know a word and can say it, but can't remember how it's spelled, sometimes not even well enough for autocorrect to help.

- **Look up:** say the word and see it spelled out large. Then type it once yourself before you copy it.
- **Practice:** the app says words from a list of 500 commonly misspelled words and you type them. Words you miss come back on a spaced schedule.
- **Track:** every answer, miss and look-up is logged on your device or in your browser.
- **Wordbook:** every word you've practiced, by how well you know it, with spoken "listen and spell" flashcards for Anki in one file.

**Get it:**
- **iPhone:** [Letterwise: Spelling Recall on the App Store](https://apps.apple.com/app/letterwise-spelling-recall/id6851325331), free.
- **Android:** a closed beta on Google Play; see https://letterwise.rickychang.com/#android-test.
- **Web:** https://rickychangster.github.io/letterwise/ (plain web page mode: results are saved in your browser).

More at https://letterwise.rickychang.com/.

![Practice card after a wrong answer: tiles show the two missing letters of "accommodate", the explanation says it has double c and double m, and the word is shown large, split into parts, with a button to hide it and type it from memory](docs/practice.png)

![Look-up result: "principle" shown large and split into parts, a note that it sounds like "principal" with the meaning of each, and a type-it-yourself box above a large Copy button](docs/lookup.png)

*Screenshots use sample data.*

## Features

**Practice**
- Rounds of 5 to 30 words, spoken aloud, in one focused card with a row of dots showing your progress through the round. For sound-alike words a short example phrase is spoken too ("principle, as in: a moral principle").
- A wrong answer shows letter tiles: dashed tiles are letters you missed and crossed-out tiles are letters you added. A plain explanation says what went wrong ("accommodate has double c and double m", "It ends in -ible, not -able").
- **Look, cover, write:** after a miss, study the word (split into parts, tricky spots underlined) for as long as you like, then hide it and type it from memory. Get it wrong and it comes back to study again; after two tries, **Move on** lets it come back later instead.
- **Hints in steps:** number of letters, then the first letter, then the tricky parts, then the whole word. Hints used are logged, and a word answered with two or more hints doesn't count toward learning it.
- Keyboard shortcuts: <kbd>Enter</kbd> check, <kbd>Space</kbd> hear again (<kbd>Shift</kbd>+<kbd>Space</kbd> slower), <kbd>?</kbd> hint, <kbd>Esc</kbd> show me. While studying a missed word, just start typing.
- **End round** stops early; the summary counts only the words you answered.
- The round summary leads with what went right ("17 of 20 spelled right", first try and hints, which words moved up), then lists each missed word with what you typed and a tip, plus **Practice these again now**.
- **Daily five:** the same five words for everyone each day, ending with the Word of the day, and a result to share that has no words in it.
- **Sprint**, unlocked once more than 20 words are mastered: as many words as you can in 1 or 2 minutes, or 20 with no timer. Just for fun: it never changes your progress.
- Missed words come back later in the same round, then after 1 day, 3 days, 1 week, 3 weeks and 2 months (a Leitner box schedule).

**Look up**
- A big microphone, with a <kbd>M</kbd> shortcut on computers. Say just the word, or ask naturally: "how do you spell necessary". Or type the word how it sounds ("nesesery", "fizishun"); the search covers about 30,000 common English words.
- **Quick** mode shows the word ready to copy. **Learn** mode has you type it once yourself before Copy unlocks.
- The word is shown large and split into parts (nec · es · sary), with commonly-missed spots underlined.
- Sound-alike words (principal/principle, their/there/they're and about 100 other groups) are flagged with a short meaning for each.
- Every look-up is saved and added to your practice rounds.
- **Family-friendly words** (on by default): swear words, sexual terms and slurs are hidden everywhere, with a note pointing to the setting.

**Wordbook**
- Every word you've practiced, by its rings: a word gains a ring when you get it right on a new day, and with 3 rings it's mastered.
- **Words to work on:** the words you've missed and haven't mastered yet, each with when it comes back, and **Practice these** to run them as a round.
- **Needs a refresh** for words that dropped after being mastered, the Mastered, Getting there and Learning groups, and **Words you've turned around**: missed before, mastered now.
- Tap any word for its full history, to hear it, look it up or practice just that word.

**Progress**
- A practice streak that forgives one rest day in any 7 ("12-day streak · rested Tuesday"), and your best streak.
- Badges for milestones (First steps, Fixed it, Perfect round, Comeback, Century and more), celebrated in the round that earns them.
- Answers, words mastered and look-ups.
- A practice calendar (one square per day, darker for more answers) and a weekly accuracy chart with a table view, plus the last 7 days.
- The kinds of mistakes you make.

**Anki export** (at the bottom of the Wordbook, and in Settings)
- A tab-separated `.txt` file with Anki's import headers, so File → Import needs no settings.
- *Listen and spell* cards: Anki's built-in text-to-speech says the word and you type it (note type *Basic (type in the answer)*).
- *Fix it* cards for missed words: your own most recent misspelling is shown crossed out, and you type the correct spelling.
- Importing the same file again skips cards you already have.

**Comfort and setup**
- Settings behind the gear: voice and speed, a choice of reading font (Lexend Deca or Atkinson Hyperlegible), letter spacing, text size, optional quiet sounds for right and wrong answers.
- A save indicator in the header ("Saved 2 min ago"); tap it to see where results go and anything waiting to be saved.
- A short introduction on first visit.
- On phones, the sections sit in a tab bar at the bottom of the screen.

## Ways to run it

Letterwise is one HTML page plus a dictionary file, with no server and no build step needed to use it. It runs in two modes.

| | Claude artifact | Plain web page |
|---|---|---|
| Voice input | Claude dictation | Chrome's Web Speech API |
| Spoken words | Device voice or Claude voice | Device voice |
| Where results go | Your browser (the artifact's storage) | Your browser only (`localStorage`) |
| Anki file | Download | Download |

### On your phone, as an app

The public copy can be installed as an app (a Progressive Web App). It gets a home-screen icon, opens full-screen, and works offline.

**Android (Chrome):** open https://rickychangster.github.io/letterwise/, then tap **Install** in the prompt, or open the menu (⋮) and choose **Install app** (sometimes **Add to Home screen**). You can also use **Settings → Install Letterwise** inside the app.

**iPhone or iPad (Safari):** open the same address in Safari, tap **Share**, then **Add to Home Screen**, then **Add**.

Things to know:
- The installed app saves your results on that phone. Use **Settings → Your data** to download a backup and to restore it on another device or browser.
- On iPhone, the home-screen app keeps its own storage, separate from Safari. Safari may clear data for sites you haven't opened for a week; the installed app's data is kept.
- Offline, practice, look-up by typing, word parts and progress all work. Voice input needs an internet connection, and spoken words use your phone's built-in voice.
- Updates arrive by themselves the next time you open the app while online.

### As a plain web page

The live copy at https://rickychangster.github.io/letterwise/ is served by GitHub Pages straight from the `main` branch. To host your own, fork the repository and enable Pages (Settings → Pages → Deploy from a branch → `main`, `/ (root)`), or run it locally:

```sh
python3 -m http.server 8000
# open http://localhost:8000 in Chrome
```

Voice input needs Chrome (or another Chromium browser) and an `https://` or `localhost` address. Chrome's speech recognition sends audio to Google to transcribe it. Results stay in that browser, so clearing site data deletes them.

### As a Claude artifact

On [claude.ai](https://claude.ai), Letterwise uses the artifact runtime (`window.claude.use(...)`) for dictation, Claude's voices and downloads, which it detects when the page loads. Your results are saved in the browser, as on the web; use **Settings → Your data** to download a backup. To run it this way, ask Claude to publish `index.html` and `dict.json` as an artifact and to declare these capabilities:

```json
{
  "dictation": {},
  "tts": {},
  "downloads": true,
  "ui": { "claims": "all" }
}
```

Without the artifact runtime, every one of these features turns off on its own and the plain web page mode takes over.

(Versions before 0.14 could also save to a Google Sheet. That was removed: it was less private than keeping your history on your device, and a backup file does the same job. Rows already in a sheet stay there; Letterwise no longer reads or writes them.)

## Importing into Anki

1. In Letterwise, open **Wordbook → Export to Anki** (also in Settings, and on the end-of-round summary), choose which words (missed, looked up, both, or all 500), and press **Download Anki file**.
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

The test serves the folder, fakes the Claude capabilities (dictation, downloads) and checks the main flows: the introduction, settings and reading options, practice with tiles, look-cover-write, hints and keyboard shortcuts, the end-of-round review, look-up in both modes, the sound-it-out search, the progress charts and word history, the Wordbook, the Anki export (byte for byte against 0.11.11), the streak, badges, the Daily five (pinned for days 1–200), Sprint, the phone layout, that nothing is requested from any other site, restoring a round after a reload, and the plain web page mode.

### Project layout

```
index.html               built page: commit it after every change to src/ or data/
privacy.html, support.html, licenses.html  built help pages (from src/pages/ and the license files)
manifest.webmanifest     app name, colors and icons for installing on a phone
sw.js                    service worker: offline support for the installed app
icons/                   app icons (any and maskable)
dict.json                ~30,000 common English words, most frequent first
hyphen.json              US English hyphenation patterns, used to split words into parts
src/template.html        page source with placeholders
src/page.html, src/pages/  template and text for the help pages
ADAPTER.md               contract for native shells
data/words500.json       the 500 practice words
data/hints.json          example phrases spoken for sound-alike practice words
data/homophones.json     sound-alike groups with short meanings
scripts/build.py         fills the placeholders and writes index.html
scripts/build_dict.py    rebuilds dict.json (see THIRD_PARTY_NOTICES.md)
scripts/build_hyphen.py  rebuilds hyphen.json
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

## Native apps

Native shells (such as the iOS app, developed separately) package this same code and connect their own features through a small platform adapter: storage, voice input, speech, file saving, haptics, a daily reminder and tips. See [ADAPTER.md](ADAPTER.md). Without an adapter, Letterwise runs exactly as described above.

## Privacy

Letterwise has no server, no account and no analytics. Your data stays on your device or in your browser. Voice input goes through Claude's dictation or Chrome's speech recognition, depending on how you run it. The full policy is on the [Privacy](https://rickychangster.github.io/letterwise/privacy.html) page; help is on [Help and contact](https://rickychangster.github.io/letterwise/support.html).

## Limitations

- Word parts come from hyphenation patterns, which mark where a word can be split. They are usually syllables, but not always.
- On phones, the keyboard's suggestions and autocorrect can show or fix the spelling while you practice. Pages can't fully turn this off, so practice on a computer for honest results.
- Voice input needs a Chromium browser.
- The sound-it-out search is a heuristic. It usually puts the right word in the top three, but not always first.
- The word lists are American English.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). The dictionary data comes from MIT-licensed projects; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
