# Changelog

All notable changes are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.14.0] - 2026-12-28

### Added
- **Remove look-ups and history.** On Look up, Recent look-ups → **Edit** puts a remove button beside each word, with Show all look-ups for more than the latest 20. A word's page has **Remove from history…**: its look-ups only (it stays in your Wordbook and practice if you've practised it), or its look-ups and practice answers. **Clear look-ups…**, in Settings → Your data and in Edit, removes the last hour, today, the last 7 days or everything, optionally with the practice answers from that time. An **Undo** bar stays at the bottom of the screen until your next action, and removals made one after another join one Undo.
  - A removal reaches backups you make afterwards and the copy in iCloud, so restoring a backup or syncing another device can't bring the words back. Each removal is kept as a small record holding an obscured form of the word, not the word itself. Restoring a backup says when its removals took rows away here or kept rows out.
  - Badges you've earned stay earned, and Sprint stays unlocked. Streaks, Daily five results and Sprint bests are recounted from what's left. A running round drops a word removed with its answers; a Daily five in progress can't have its answers removed until it's finished.
  - A removal can't reach backup files you've already downloaded, device backups restored later, a device still on an older version, or reminders already showing. The privacy page says so.

### Changed
- **Less scrolling on phones.** After a miss, the study view keeps the word, Hide and Check in view, even for long words. Look up's Learn card puts the suggested spelling above the keyboard, and the round summary leads with the next step. Nothing is placed under the status bar.

### Removed
- **The Google Sheet.** The Claude version could save to a Google Sheet through your Google Sheets connector. Nobody used it, it was less private than keeping your history on your device, and a backup file does the same job, so it's gone: the Settings field, the saving status for it, and the build option. History already saved in the browser stays; rows already in a sheet stay in the sheet. Letterwise clears the old sheet settings once.

## [0.13.1] - 2026-12-27

### Added
- **British and Canadian spellings count as right.** Letterwise still teaches American spelling, but "colour" for color, "centre" for center or "organise" for organize is right, with a note that waits until you move on ("colour is the British and Canadian spelling. Letterwise uses American spelling: color."). Spellings used in only one sense name it ("Tyre for a wheel. Letterwise uses: tire."). It works in rounds, the Daily five, Sprint, Learn mode and reminder answers, and the round summary lists the British spellings accepted. A British word searched or shared from another app leads to the American one. The pairs come from the macOS spell checkers, reviewed by hand (`data/uk-spellings.json`, `scripts/build_uk.py`).
- **Clearer word endings.** For words whose ending voices tend to swallow (twelfth, privileged, assistance, occurred and others), Letterwise says a short phrase after the word ("on the twelfth day"), and Slower now says the word slowly and then the phrase. Typing the near word ("privilege" for privileged) gets one replay and a second try, which counts as a hint; not in the Daily five.
- **"Hard to hear a word? Get a clearer voice"** by Hear and Slower in practice and in Look up: how to get a better voice on this device, a way to choose one, and Don't show again.
- **Room to type.** On a phone, when the keyboard is up, practice switches to a compact layout that fits above it: no header, a smaller Hear button, and the count, the tools, the answer box and Check all in view, with nothing scrolled away. Look up's Learn box and Sprint follow the same rule. A tap on blank space puts the keyboard away.

### Changed
- On the web, Letterwise picks the clearest voice it can: a downloaded Premium or Enhanced voice first, then (when online) the browser's natural online voices such as Google US English or Edge's Natural voices, then Samantha and other device voices. Novelty voices are never picked, online voices never offline, a voice that fails hands over to the next, and Settings marks online voices. The privacy page says that online browser voices send the word to Google or Microsoft, and that choosing a device voice avoids it.
- Reminder questions carry the other accepted spellings, so the iPhone and Android apps' replies agree with what's recorded.

## [0.13.0] - 2026-12-26

### Added
- **Family-friendly words**, on by default (Settings → Words): swear words, sexual terms and slurs are hidden everywhere: a look-up shows a short note with a Settings button instead, and they're never suggested, practised, put in reminders or Anki files, or added from a share or Siri. Words already in your history stay saved and come back if you turn it off. Letterwise's own word lists contain none of them.

## [0.12.0] - 2026-12-26

### Added
- Answers can carry where they came from and which round they belong to (round start, round size, Daily five number, Sprint length and clock). Backups, iCloud copies, restores and the Google Sheet keep these fields; a backup's values are checked and anything odd is dropped. The Sheet gains two optional columns, G (Round) and H (Sprint clock); older sheets keep working.
- Rings: each word's level is its box, 0 to 5 rings. Three rings is **mastered** (the old "solid"); five is locked in. From this version on, a word gains at most one ring per occasion, 20 hours apart, so "Practice this word" can't push a word to five rings in an afternoon. Earlier answers keep the old rule, so nobody's levels change on update.
- Words you got right the first time come back after 1 day and 3 days until they're mastered, at most 2 a round, after the words you missed.
- After 5 days away, the first round opens with a few words you've mastered.
- The plan line says what the round holds: "This round: 4 words you missed before, 2 you got right before, 1 you looked up, and 13 new."
- A word's history says its rings and when it comes back: "Practiced 7 times, missed 3. 2 of 5 rings, getting there. Comes back Thursday."
- **Wordbook** tab, in place of the Anki tab: every word you've practiced, by its rings. Words to work on (missed and not yet mastered, with when each comes back, and Practice these to run up to 20 of them), Needs a refresh, the Mastered, Getting there and Learning groups, and Words you've turned around.
- Anki export is a dialog, opened from the Wordbook, from Settings, or from "Make Anki cards from misses" on the round summary. The file it makes is unchanged.
- The Practice tab: a start card with the plan line and round sizes of 5, 10, 20 or 30 words, and two numbers beside it, practiced today and words to review. The round summary says which words moved up.
- A streak that forgives: one rest day in any 7 keeps it alive ("12-day streak · rested Tuesday"); two missed days in a row end it. The calendar outlines rest days, and with no streak now, Progress shows your best one instead of 0.
- Letter tiles flip into place after a right answer, with a light tap per tile on phones (at most 12) and a chime that rises with each right answer in a row. On a miss, the correct letters slide into the gaps. With Reduce Motion they simply appear.
- After a right answer the answer box stays open, so the keyboard stays up: start typing the next word, press Enter, or tap Next to move on.
- **Daily five:** the same five words for everyone each day, from a frozen list, ending with the Word of the day (shown in parts, with one line on why it's hard, once you've spelled it). Not shuffled, and a miss isn't asked again; leave partway and carry on later. Once done, the card says "Daily five #12 done · 4/5" with Share: a text-only result with no words in it, through the app's share sheet, the browser's, or copying. Words added during a Daily five join your next round.
- **Badges:** 15 to earn, from First steps and Fixed it to Perfect round, Comeback and Century, drawn as letter tiles in the app's own colours (no images). Progress shows the ones you have and the next three, with how to earn them. The round summary celebrates a badge only when an answer in that round earned it, so a restore or a merge from another device never sets off a pile of them. Badges you'd already earned show the first time, with one line saying how many.
- **Sprint**, a surprise once you've mastered more than 20 words: spell as many as you can in 1 or 2 minutes, or 20 words with no timer. It starts with a 3-2-1, a miss shows the spelling for a moment with the clock paused, and the end screen gives your score, "New best" when it is one, and Practice the words you missed. Sprint answers never change your progress, rings, streak or reminders. Leaving the app, switching tabs or opening a dialog ends a sprint early, and an early end is never a best.

### Fixed
- Restoring a backup in the Claude version wrote every answer to the Google Sheet as practice, so answers first typed into an iPhone reminder counted as practice after the next Sheet reload. The Sheet now gets each answer's real source and reads it back. A sheet trimmed to columns A–F keeps working.

### Changed
- Encouragement: the round summary leads with what went right ("17 of 20 spelled right", then first try and hints, what moved up, and the words spelled right); a tough round says so kindly; the first round, a best round of a size and a retry that goes right each get their own line. Right answers can say "Fixed it", "Correct · now mastered" or "Got it, with a hint", and 5 and 10 in a row are noted. After two wrong retypes, Move on appears. After 3 misses in a row, one calm line, and a word you've mastered comes next. After 5 days away, the start card says Welcome back. Explanations say what the word has ("necessary needs a second s too") rather than what you left out, and a wrong answer's verdict is no longer amber.
- Daily reminders no longer show your own misspelling on the lock screen: missed words come up as gaps to fill.
- Privacy page: answers now also record which round, Daily five or Sprint they belong to; the Daily five is worked out on your device; a shared result holds only the squares, the score and the address; reminders no longer show your misspellings.
- The Practice sidebar is gone: its numbers are on the Practice tab and in Progress, and Your trickiest words gives way to the Wordbook. The Progress word table moves to the Wordbook too.
- Rounds of 50 words are dropped; 5 is new.
- A miss plays one soft, neutral note instead of a low tone. Letter tiles are read by screen readers as one label ("You typed recieve; correct: receive, i and e swapped") instead of letter by letter.
- Progress shows words mastered and the last 7 days' accuracy.
- Privacy page: drops a line about iPhone tips (Letterwise has no tips, purchases or payments) and says the home page, letterwise.rickychang.com, has no analytics. Support page: the phone apps' voice look-up works offline where the phone recognises speech on the phone itself, and the Android app turns keyboard suggestions off by itself.

## [0.11.11] - 2026-12-25

### Fixed (from App Store user feedback)
- **Check** buttons under the answer boxes in Practice and in Look up's "Type it yourself to unlock Copy". On a phone the only way to check an answer was the keyboard's own return key, so closing the keyboard another way (on iPhone, the ✓ Done on the bar above it) left no way to go on. Check does the same as the return key; with nothing typed it puts you back in the answer box and brings the keyboard back. In Practice it shows while you type a word you heard or type it from memory, not while studying or after a right answer; in Look up it gives way to Copy once the word is right.
- The text on the Practice start screen says "tap Check (or press Enter)" instead of only "press Enter".

### Changed
- README and the support page link Letterwise on the App Store (iPhone, live 25 Dec 2026) and the Android beta.

## [0.11.10] - 2026-12-25

### Fixed (from Android phone testing)
- A daily reminder that's off only because notifications are off (turned off since, or a restore onto a new phone, which brings the setting but not the permission) is no longer just a switch that's quietly off: Settings says it's paused, and turning it on asks again (adapter `reminders.get` → `blocked: 'not_granted'`).

## [0.11.9] - 2026-12-25

### Fixed (from iPhone and Android device testing)
- Voice names say their quality and region once: no more "Zoe (Premium) (Premium, United States)". Android's coded voice names ("English (United States) IOB") show as "voice 1, voice 2…".
- "Microphone not allowed" offers a button to open the phone's Settings, where the shell supports it (adapter `openSettings`).
- A reinstall or new phone whose history comes back from iCloud skips the introduction and says "Welcome back".
- Screen readers hear the letter-spacing slider as words ("Slight", "Wide"…) instead of "0.04".
- The font menu's names are short enough for the largest text sizes; the explanation is underneath.

## [0.11.8] - 2026-12-24

### Fixed
- A word shared from another app that isn't a real word (usually a misspelling: people share the words they can't spell) is no longer saved as a look-up, where it was shown, offered by Find and practised as the right spelling. Look up opens with the closest real words instead. Look-ups saved that way before are no longer offered by Find.
- After the microphone was refused, the microphone button stayed off until Letterwise restarted, even once it was allowed in the phone's settings. It now stays usable: the next tap asks again.

### Changed
- Privacy page: covers the Android app (storage and Android's own backup, speech recognition on the phone where supported, on-device voices, the reminder, sharing words to Letterwise, help pages in the browser, and deleting a Google backup). The app's behaviour is unchanged.

## [0.11.7] - 2026-12-24

### Fixed (adversarial review round 7: minor)
- iCloud messages: with the switch off, a delete that keeps failing no longer points to a hidden button; a single failure isn't counted twice; a "Continue" answer is restored when a delayed delete goes through; and the Delete everything message updates once the iCloud copy is deleted later.

## [0.11.6] - 2026-12-24

### Fixed (adversarial review round 6)
- iCloud: a delete owed from Delete everything runs as soon as its account is signed in, even with the iCloud switch off, and Settings says it's still owed. A wiped history can no longer survive in iCloud because the switch was turned off.
- A Delete everything whose iCloud delete succeeds at once no longer brings back the "Continue" question.
- The "different account" note clears when you're back in the copy's account.

## [0.11.5] - 2026-12-24

### Fixed (adversarial review round 5)
- iCloud: a delete left over from Delete everything is remembered for each account separately. "Continue" in one account, or a delete in another, no longer cancels an earlier account's delete, so its wiped history can't come back. Each account's own delete runs before anything else there.
- Every write after a read is conditional too: if the copy changed between the read and the write, Letterwise reads and merges again.
- "Delete the copy there" only shows for the copy in the account signed in now.

## [0.11.4] - 2026-12-24

### Fixed (adversarial review round 4)
- iCloud: the quick save on leaving the app only writes if the copy is still the one read (adapter `stamp` / `ifStamp`); if another device or a newer version changed it, Letterwise reads and merges first, so nothing of theirs is replaced. A failed read always means the next save reads first.
- Delete everything never deletes another iCloud account's copy: if iCloud is paused for a different account, the delete waits for the original one. A delete left over for an account Letterwise can't match (another account, or the same one under a new id) waits for you to confirm with "Continue".
- Accessibility text sizes: the word history and weekly accuracy tables stack; statistics, the Settings title, the spacing sample, long buttons and word chips wrap instead of overflowing.

## [0.11.3] - 2026-12-24

### Fixed (adversarial review round 3, and the 1.2 Simulator pass)
- iCloud: a delete remembered after Delete everything belongs to its account, and is never carried out on another iCloud account's copy. If it keeps failing, Settings says so and offers "I deleted it" after deleting the folder in Files. Each step checks the account is still the same before reading.
- Leaving the app saves straight away when a read worked in the last 5 minutes, so the save doesn't need background time for a read too.
- Accessibility text sizes: on Progress the figures stack, the calendar and chart labels keep a readable fixed size, the mistake bars sit under their labels, and long words wrap whole with table labels above values. In Settings the letter-spacing slider gets its own row and menus fit. The answer box stays a usable size.
- Delete everything also clears the last look-up search and its suggestions; its iCloud message doesn't overwrite a later one.
- Restoring a backup that only marks look-ups as typed back says so.

## [0.11.2] - 2026-12-24

### Fixed (adversarial review round 2)
- iCloud: the save on leaving the app could wait on a read that waited on it, so after a Delete everything (or a failed read) nothing reached iCloud again until the app restarted. Every step now runs in one queue that never waits on itself and keeps going after errors.
- Delete everything says whether the iCloud copy was really deleted. If iCloud can't be reached, the delete is remembered and done before anything is merged again, so the history can't come back.
- A look-up typed back on one device is marked on the others; two devices no longer overwrite each other's version of it.
- Every save reads and merges first, so it never replaces what another device added meanwhile. Only the conflicting copies that were merged are resolved (adapter: conflict ids).
- The iCloud note also shows on a device whose history was already in iCloud.

## [0.11.1] - 2026-12-24

### Fixed (adversarial review of 0.10–0.11)
- iCloud copy: Letterwise writes only after a read that worked, so a failed or uncertain read (common on a brand-new iPhone before iCloud has synced) can no longer replace the copy with an empty history. A copy it can't read, or one saved by a newer version, is left alone and Settings says so. It never writes an empty history, writes only when the copy lacks something, and merges conflicting copies before resolving them. A Delete everything during a read no longer brings the history back.
- Delete everything keeps your iCloud and text-size choices (it used to turn the iCloud copy back on), and says what happens on other devices.
- A different iCloud account pauses the copy; iCloud being turned on or off is noticed on return; save and read failures show in Settings; turning the copy off offers to delete it; a one-time note says the copy exists.
- Large text: the end of each page clears the tab bar at 2.4x, tab labels stop growing past 14px, and the save label hides; the text size also follows changes made while the app is open (adapter `onTextScale`).
- Accessibility: the listening microphone has an amber ring (visible with Reduce Motion); the selected phone tab is a navy pill; every practice-calendar level stands out at least 3:1 from an empty day.
- Look-ups up to 80 letters survive merging; a look-up typed back later is saved to iCloud too.
- Privacy page: where the iCloud copy is described, and how to delete it (uninstalling doesn't).

## [0.11.0] - 2026-12-24

### Added
- Follow the device's text size: in the iPhone app, Letterwise's text grows with the iPhone's own text size (multiplied with Settings → Text size, up to 2.4 times). A Settings switch turns it off. Adapter `textScale`.
- A copy in iCloud: in the iPhone app, Letterwise keeps one backup in your own iCloud Drive and adds in anything new from it, so your history comes back on a new iPhone. On by default when iCloud Drive is available; a Settings switch turns it off; Delete everything removes it too. Adapter `cloud`.
- Words sent from another app (a share sheet) join your look-ups and practice. Adapter action `shared`.
- Support page: an email address, letterwise@rickychang.com, as well as GitHub issues.

### Fixed
- Text-field borders and placeholder text now meet contrast guidelines (3:1 and 4.5:1); the placeholder used the browser's pale grey.
- On small phones, Start practice is a full-width button of its own instead of wrapping under "Words this round".

## [0.10.2] - 2026-12-24

### Fixed
- After a miss, the letter tiles for a long word ("accommodate") stay on one line on a 6.3-inch iPhone; with the larger text and the card's new padding, the last tile wrapped. Found in the iPhone Simulator.

## [0.10.1] - 2026-12-24

### Changed
- New icon in the Harbour Deep look: a white "L" on deep navy, underlined in amber like the app's tricky letters.

## [0.10.0] - 2026-12-24

### Changed
- New look, "Harbour Deep": deep navy and sea-glass teal on a quiet grey, in light and dark. Mistakes are warm amber instead of red; right answers are teal. Rounded cards, pill buttons and inputs, a softer tab bar. Every text colour meets 4.5:1 contrast; an accessibility scan of the main screens finds no problems in either mode.
- The standard font is now Lexend Deca (designed for easier reading), and text is a step larger (17px base). The font menu offers Standard (Lexend Deca) or Atkinson Hyperlegible; anyone who had chosen Archivo or Lexend moves to the new standard.
- The help pages, the installable app's colours and the browser bar colour match.

## [0.9.3] - 2026-12-24

### Fixed
- Reminder questions use each word's most recent *close* misspelling, so a later wild guess no longer hides an earlier useful one. Found by the iOS end-to-end test in CI.

## [0.9.2] - 2026-12-24

### Fixed (adversarial review and Simulator testing of 0.7–0.9)
- Voice look-up says "Didn't catch that" when nothing was heard, instead of silently going back to "Tap the microphone".
- The download-better-voices hint hides when an Enhanced voice is installed, not only a Premium one.
- Spell it out: digits are spoken, decomposed accents are joined first, "ß" stays one letter, and empty input says nothing.
- Reminder answers: a right answer typed into a reminder no longer moves a word on in practice (iOS may have autocorrected it there); curly apostrophes match; empty answers are ignored.
- Reminder refresh uses Settings' latest time (a refresh can't undo a change just made), and skips rescheduling when the questions haven't changed (the gap questions keep the same order all day).
- Privacy page: reminder questions can show on the lock screen.

## [0.9.1] - 2026-12-23

### Fixed
- Reminder questions only use misspellings close to the word, so a wild guess ("zzz") never becomes an unanswerable "Fix the spelling" question.

## [0.9.0] - 2026-12-23

### Added
- Reminder questions: with the daily reminder on, Letterwise gives the shell up to 30 questions that never show the word: your own past misspellings to fix ("Fix the spelling: acomodate"), then the tricky parts of practice words as gaps ("Fill in the gaps: a__o__odate"). They are refreshed after start-up and when you leave the app.
- Answers typed into a reminder (adapter action `answered`) are recorded as practice, marked `from: 'reminder'`.
- ADAPTER.md: `reminders.set({ …, quiz })` and the `answered` action.

## [0.8.0] - 2026-12-23

### Added
- Voice look-up passes the words you're likely to say (recent look-ups, then recent misses; at most 100) to the shell as `hints`, so a recognizer that accepts them hears those words right. ADAPTER.md updated.
- Privacy page: from Letterwise for iOS 1.1, voice look-up asks for recognition on the iPhone itself when supported.

## [0.7.0] - 2026-12-23

### Added
- **Which voice** in Settings: English voices listed best first (Premium, then Enhanced), with "Best available" as the default. Uses the device's voices in the iPhone app and the browser's voices on the web. When only basic voices are installed, the iPhone app says where to download better ones.
- **Spell it out**: hear a word spelled letter by letter ("N. E. C. E. double S. A. R. Y.") from the look-up result, the word details, and the study step after a miss.
- Adapter: `voices()`, `voiceHelp`, and a `voice` option for `speak` (ADAPTER.md).

## [0.6.1] - 2026-12-23

### Fixed (adversarial review of 0.5.2 to 0.6.0)
- Restoring a backup kept Siri look-ups but relabelled them; they stay Siri look-ups now.
- A look-up recorded early (on leaving for another tab, Settings, or another app) is corrected if you then type the word back.
- Voice input is ready before start-up actions run, so "Say a Word" from Siri or the Home Screen works on a cold start.
- Actions are taken only while the app is on screen, and "listen" waits a moment so Siri or the Home Screen can hand back the microphone; the microphone button gets focus.
- Privacy page: what happens when you ask Siri to spell a word.

## [0.6.0] - 2026-12-23

### Added
- Adapter `actions` (optional): a shell can queue actions for Letterwise, so Siri, Shortcuts and Home Screen quick actions can open Look up and start listening, start practice, show a word's spelling, or add a look-up done by Siri to the history. See ADAPTER.md.

## [0.5.6] - 2026-12-23

### Fixed
- The accuracy chart's week marker hides together with its tooltip.

## [0.5.5] - 2026-12-23

### Fixed
- The page's top and bottom spacing never applied (a general layout rule overrode it), so on phones the end of a page could stay hidden behind the bottom tab bar, as "Your trickiest words" did on a 6.3-inch iPhone. Pages now have room above and clear the tab bar (and the home indicator) at the bottom. Found in the iPhone Simulator.
- The accuracy chart's last date label ends at the chart's edge, and its tooltip hides when the page scrolls.

## [0.5.4] - 2026-12-23

### Fixed (third iPhone Simulator run)
- Big words are measured and shrunk to fit on one line; "accommodate" no longer breaks before its last letter.
- The last hint button reads "Show word", so the buttons stay on one row.
- Empty messages in Settings no longer leave gaps.
- The weekly accuracy chart covers the same weeks as the practice calendar; calendar month labels are spaced at least four weeks apart.

## [0.5.3] - 2026-12-23

### Fixed (second iPhone Simulator run)
- With the keyboard open, iOS shifts the page up; the strip behind the status bar and Dynamic Island now follows the visible screen, so nothing shows under the clock.
- After "Delete everything", the reminder confirmation is cleared too.
- Switching tabs starts the new tab at the top.
- The practice calendar no longer labels a sliver of a month at its left edge.
- Hint blanks shrink to stay on one line; the empty reminder message no longer leaves a gap in Settings.

## [0.5.2] - 2026-12-23

### Fixed (found by running the iOS app in the iPhone Simulator)
- On phones with a notch or Dynamic Island, scrolled content and dialogs no longer go under the clock: an opaque strip covers the status bar, and dialogs stay inside the safe area.
- Opening Settings focuses its heading instead of the first picker, which iOS was popping open by itself.
- After "Delete everything", the open Settings shows the reminder off straight away, and old messages are cleared when Settings reopens.
- A looked-up word now counts as soon as you move to another tab or open Settings, not only at the next look-up.
- The reminder confirmation uses the same clock format as the time picker.

## [0.5.1] - 2026-12-23

### Fixed
- Inside a native shell, voice input uses only the shell's speech recognition. The web view's own version exists on iOS but never works, so a shell without voice input now shows "not available on this device" instead of a microphone that does nothing.
- If a native shell fails to speak a word, the browser voice says it instead.

## [0.5.0] - 2026-12-23

### Added
- Two optional adapter members for native shells: `wipe()`, called after "Delete everything" so a shell can remove its own data (such as a daily reminder), and `appVersion`, shown in Settings → About.

### Changed
- Third-party notices list the three fonts and their Open Font License; the privacy page says the iPhone app includes its fonts and doesn't contact Google.

## [0.4.1] - 2026-12-23

### Fixed
- Accessibility: the app name is now the page's main heading; hint blanks are read out letter by letter ("9 letters: n, blank, …"); the Anki preview can be scrolled with the keyboard. An automated scan (axe) of every screen and dialog, light and dark, now finds no violations.
- People upgrading from 0.1 no longer see the first-run introduction when they already have history.

### Checked
- 10,000 answers and 1,000 look-ups: usable in under a second and about 100 ms per answer, even at phone speeds; about 850 KB of storage.
- Data saved by 0.1, 0.2 and 0.3 loads correctly, including unsent Google Sheet rows (now an automated test).

## [0.4.0] - 2026-12-23

### Added
- A platform adapter (`window.LetterwisePlatform`, documented in `ADAPTER.md`) so native shells such as the iOS app can provide storage, voice input, speech, file saving, copying, haptics, a daily reminder, tips and page opening. Without an adapter nothing changes.
- Settings → Your data → **Delete everything on this device**, with a confirmation step.
- Settings → About, with the version and links to new **Help and contact**, **Privacy** and **Open-source licenses** pages (`support.html`, `privacy.html`, `licenses.html`).
- An optional web-only **Support Letterwise** link, set at build time with `--support-url`.

### Changed
- Saved data loads before the app accepts taps.
- The voice chooser only appears where a Claude voice exists.

### Safety
- If saved data can't be read at start-up, Letterwise stops with a clear message instead of starting empty and overwriting history later.
- Native saves are batched, sent in order, and flagged in the header if they fail.

## [0.3.0] - 2026-12-23

### Added
- Installable on phones and computers as an app (Progressive Web App) from the public site: app manifest, icons, and a service worker so it opens offline.
- Settings → Install on your phone, with an Install button where the browser offers one and step-by-step text for iPhone.
- Settings → Your data: download a backup of your history and restore it on any device. Restoring only adds what's missing.

### Changed
- The installed app opens from its saved copy if the network doesn't answer within 3 seconds.
- The word list and word-parts files load from the saved copy and refresh in the background, saving mobile data.
- The app asks the browser to keep its data only once it's installed.
- Voice input says when it needs an internet connection.
- Safe-area padding for phones with notches and for the Claude iOS app.

## [0.2.1] - 2026-12-23

### Added
- An **End round** button during practice. The round summary counts only the words you actually answered.
- Typing while studying a missed word hides it and starts the from-memory step with your letter.
- Voice look-up understands "how do you spell …", "spell …" and "how is … spelled".
- Tapping the practice calendar or accuracy chart on a touch screen shows its details.
- Arrow keys, Home and End move between the section tabs.

### Changed
- "Practice this word" during a round adds the word to that round instead of replacing it.
- On a plain web page, nothing is queued for a Google Sheet, and the sheet setting is hidden.
- The phone tab bar hides while you type.
- The third hint says so when a word has no tricky parts.
- Chart labels follow the text-size setting; the letter-spacing setting is labelled as applying to words.

### Fixed
- A new round started within a second of a correct answer could skip its first word.
- The dark-mode "Copied" button was hard to read.

## [0.2.0] - 2026-12-23

### Added
- Practice: one focused card with progress dots, letter tiles for wrong answers, plain-language explanations of each mistake, a look, cover, write step after a miss, step-by-step hints (logged with each answer), keyboard shortcuts, and an end-of-round review with "Practice these again now".
- Look up: a large microphone with an M shortcut, Quick and Learn modes, words split into parts, and a large Copy button that confirms when copied.
- Progress: a practice calendar, a weekly accuracy chart with a table view, and a word history dialog for any word.
- Settings behind a gear button, including reading font (Archivo, Atkinson Hyperlegible, Lexend), letter spacing, text size and optional quiet sounds.
- A save indicator in the header with saving details, and a short introduction on first visit.
- A bottom tab bar on phones.
- `hyphen.json` and `scripts/build_hyphen.py` for splitting words into parts.

### Changed
- Red now marks mistakes only; correct answers and confirmations use blue.
- Anki "fix it" cards use your most recent real misspelling, even if you later chose "Show me" for that word.
- The M shortcut works after using the Quick and Learn switch.

### Fixed
- A round saved by an earlier version can be restored after a reload without breaking the page.

## [0.1.0] - 2026-12-23

### Added
- Look up: say a word (or type how it sounds) to see its spelling, with commonly-missed parts underlined, sound-alike warnings with meanings, a type-it-once step before Copy, and a capital-letter toggle.
- Practice: dictation rounds from 500 commonly misspelled words plus your look-ups, a letter-level diff of wrong answers, mistake types, a retype step, and spaced review of missed words.
- Progress: answers, accuracy, look-ups, streak, most-missed words and mistake types.
- Saving to your own Google Sheet (Practice, Missed and Lookups tabs) when run as a Claude artifact, with retries for failed saves. Browser storage otherwise.
- Anki export of spoken "listen and spell" cards and "fix it" cards for missed words.
- Sound-it-out search over about 30,000 common English words.
- Plain web page mode with Chrome speech recognition and browser downloads.
- End-to-end smoke test.
