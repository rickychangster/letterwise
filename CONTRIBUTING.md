# Contributing to Letterwise

Thanks for helping. Bug reports, word list fixes, accessibility improvements and code changes are all welcome.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Reporting a bug or asking for a feature

Open an issue and pick a template. For bugs, include your browser and version, whether you run Letterwise as a Claude artifact or a plain web page, and the steps that cause the problem. Never paste your Google Sheet ID, sheet contents or anything else private into an issue.

Security problems go through [SECURITY.md](SECURITY.md), not public issues.

## Setting up

```sh
git clone <your fork>
cd letterwise
npm install
npx playwright install chromium
npm run build
npm test
```

You need Node.js 18 or later and Python 3.9 or later.

## Making changes

- Edit `src/template.html`, `src/pages/` and the files in `data/`, never the built `index.html`, `privacy.html`, `support.html` or `licenses.html` directly. Run `npm run build` and commit the rebuilt files with your change. The CI check fails if they don't match.
- Anything a native shell might do differently goes through the platform adapter (`ADAPTER.md`). Keep every capability optional, and add a check to the fake adapter in the tests.
- Keep the page as plain HTML, CSS and JavaScript, with no framework, bundler or minifier. Anyone should be able to read and edit it.
- Anything shown on the page that came from the user, the sheet or a connector must be escaped (`esc()` or `textContent`).
- The page must keep working with no Claude features at all (plain web page mode). Feature-detect, don't assume.
- If you add a file the app needs offline, add it to `CORE` in `sw.js`.
- Keep layouts usable at 360px wide and controls at least 44px tall.
- Add or update a check in `tests/smoke.test.js` when you change behavior.

## Changing the word data

- `data/words500.json`: every word must be correctly spelled in American English. Check new words against a dictionary. Keep the list at 500 words; to add one, remove one.
- `data/hints.json`: a short phrase that contains the word, spoken after it to tell sound-alike words apart. On screen the word is blanked out.
- `data/homophones.json`: groups of words that sound the same, written as `"word:short meaning"`. Keep meanings to a few plain words.
- `dict.json` and `hyphen.json`: generated; rebuild them with `scripts/build_dict.py` and `scripts/build_hyphen.py` rather than editing them by hand.

## Pull requests

1. Fork the repository and create a branch.
2. Make your change, rebuild, and run `npm test`.
3. Add a line under **Unreleased** in [CHANGELOG.md](CHANGELOG.md).
4. Open the pull request and fill in the template.

Small, focused pull requests are easier to review. By submitting a contribution you agree that it is licensed under the project's [MIT License](LICENSE).

## Releases

1. Update the version in `package.json` and move the **Unreleased** notes in `CHANGELOG.md` under the new version.
2. Make a GitHub Release with a tag like `v0.4.0` on that commit.
3. Move the `stable` branch to the same commit (`git push origin v0.4.0^{commit}:stable`, or fast-forward it on GitHub). Apps that build on Letterwise follow `stable`, so it should only ever point at a release.
