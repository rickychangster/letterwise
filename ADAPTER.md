# Platform adapter

Letterwise runs in three places: as a plain web page or installed web app, as a Claude artifact, and inside native shells such as the iOS app. A native shell connects its own features by defining `window.LetterwisePlatform` **before** Letterwise's script runs.

Everything is optional. Letterwise checks each capability before using it and falls back to browser features when something is missing, so a shell can start small and grow.

## Contract version

```js
window.LetterwisePlatform = { api: 1, name: 'ios', /* capabilities */ };
```

- `api` must equal the contract version this build of Letterwise speaks (currently **1**). If it doesn't match, Letterwise ignores the whole adapter, logs a warning, and behaves like the web app. A version mismatch can't crash the app; it can only lose native extras.
- `name` is shown in Settings → About (`'ios'` shows as "iOS").
- Any method may return a value or a Promise. If a method throws or rejects, Letterwise logs it and carries on as if that capability failed once.

## Capabilities

| Member | Signature | Used for | Without it |
|---|---|---|---|
| `storage` | `get(key) → string \| null`, `set(key, string)`, optional `remove(key)` | All saved data and settings. Keys start with `sb.` | `localStorage` |
| `listen` | `available() → boolean`, `start({ onPartial(text), onFinal(text), onState(state), hints, spelling })`, `stop()` | Voice look-up. `state` is `'listening'` or `'idle'`. Reject `start` with `{ code: 'not_granted' }` when the user refuses permission. `hints` is up to 100 words or phrases the person is likely to say (recent look-ups and misses); pass them to the recognizer if it accepts them. `spelling` (from 1.4, optional) is `'us'`, `'gb'` or `'ca'`: listen in US English for `'us'` (or when it's missing); for `'gb'` and `'ca'` the phone's English may be used, recognition on the phone first, so heard words come back in that spelling | Claude dictation, then the browser's speech recognition |
| `speak` | `speak(text, { rate, voice })`, resolving when speech ends. `voice` is an id from `voices()`, or missing for "best available"; fall back to your best voice if it's gone | Saying practice words, and spelling words out letter by letter | Browser speech, or Claude voice |
| `voices` | `voices() → [{ id, name, lang, quality }]`, `quality` `'premium'`, `'enhanced'` or `'default'` | "Which voice" in Settings, best first. Only English voices are listed | The browser's voices |
| `voiceHelp` | string | Shown under "Which voice" when no Premium voice is installed: where to download better voices | Nothing |
| `saveFile` | `saveFile(name, text, mimeType) → boolean` | Backups and the Anki file. Return `false` if the user cancels | Browser download |
| `copy` | `copy(text) → boolean` | Copy buttons | `navigator.clipboard` |
| `shareText` | `shareText(text) → boolean` | Sharing a Daily five result (text only: no words, nothing that identifies the user). Resolve `false` only when the user cancels; throw on any other failure, and Letterwise tries the next way | `navigator.share`, then copying, then the text shown to select |
| `haptic` | `haptic(kind)` with `kind` `'right'`, `'wrong'` or `'tap'` | Right and wrong answers. Adds a "Vibrate" setting | Nothing |
| `reminders` | `get() → { enabled, hour, minute, blocked? }`, `set({ enabled, hour, minute, quiz }) → { ok, reason? }` | Daily practice reminder in Settings. Use `reason: 'not_granted'` when notifications are off. When the reminder was chosen but notifications are now off (turned off since, or not restored onto a new phone), `get` returns `enabled: false, blocked: 'not_granted'`, and Settings says the reminder is paused. `quiz` is up to 30 `{ ask, answer, alt?, key? }` questions that never show the word (`alt`: other accepted spellings; `key`, from 1.4: the stored word when `answer` is another spelling of it, "color" for a British "colour" question, sent back with the `answered` action) ("Fill in the gaps: acco__odate"; from 1.3, never the learner's own misspelling); a shell that can take a typed answer from the notification uses one per day and reports each answer as an `answered` action. Letterwise calls `set` again with fresh questions after start-up and when the page is hidden (at most every 10 minutes) | Setting hidden |
| `support` | `products() → [{ id, title, price }]`, `tip(id) → { ok, cancelled? }` | "Tip the developer" in Settings. Tips must unlock nothing | Web shows a sponsor link if the build has one; otherwise hidden |
| `openURL` | `openURL(url)` | Opening Help, Privacy and Licenses pages outside the app's web view | Ordinary links |
| `openSettings` | `openSettings()` | An "Open Settings" button under "Microphone not allowed", opening this app's page in the phone's Settings | No button |
| `wipe` | `wipe()` | Called after Settings → Delete everything, once Letterwise has removed its own keys. Remove anything else the shell keeps: turn off the reminder, delete temporary files | Nothing |
| `actions` | `take() → [action]`, optional `onPending(callback)` | Siri, Shortcuts and Home Screen quick actions. `take` returns and forgets the queued actions; call the `onPending` callback when new ones are queued. Letterwise takes actions only while the page is visible: after start-up, on `onPending`, and whenever the page becomes visible. It takes at most 200 at a time. Actions: `{ type: 'listen' }` opens Look up and starts listening; `{ type: 'practice' }` starts a round (or shows the one running); `{ type: 'lookup', word }` shows a word's spelling; `{ type: 'looked-up', word, t }` adds a look-up done outside the app (such as by Siri) to the history. `{ type: 'shared', word, t }` adds a word sent from another app (a share sheet) to the look-ups, and so to practice. `{ type: 'answered', word, typed, t, key? }` records an answer typed into a reminder (`key`: the question's key, when it had one; Letterwise checks it belongs to the answer) (marked `from: 'reminder'` in the history). UI actions are ignored while the introduction is open; drop stale ones in the shell | Nothing |
| `onTextScale` | `onTextScale(callback)` | Call when the device's text size changes while Letterwise is open | Re-read on return only |
| `region` | `region() → string` (from 1.4) | The region spelling's default, the voices and the dates follow: the region of the first English language in the phone's languages (English (UK) on a phone in Germany is `'GB'`), else the phone's own region; `''` if neither is known. Letterwise asks once at start-up and waits at most 400 ms | The browser's languages |
| `textScale` | `textScale() → number` | The device's text size relative to its default (1 = default; iPhone: from Dynamic Type). Multiplied with Letterwise's own Text size (switch: "Follow my device's text size too"), capped at 2.4. Read again whenever the page becomes visible | Letterwise's own Text size only |
| `cloud` | `available() → boolean`, `read() → { text, others: [{ id, text }], stamp }`, `write(text, { resolveConflicts: [ids], ifStamp }) → { stamp }`, `remove()`, optional `account() → string`, `name` (e.g. `'iCloud'`) | One backup file in the user's own cloud storage. `read` resolves `text: null` only when the file certainly doesn't exist, and rejects when it can't tell or can't read it; `others` are conflicting copies to merge. Letterwise writes only after a read that worked, never an empty history, never over a copy it can't read (damaged, or `version` above 1), and resolves only the `others` it merged (by id). A save reads and merges first, except on leaving the app within 5 minutes of a read: then it writes with `ifStamp`, which must reject with `code: 'CHANGED'` if the copy changed since, and Letterwise then reads and merges first. A delete that fails is remembered for its account (from `account()`) and retried there before anything is merged again. The stamp must be taken in the same coordinated read or write as the text. It checks `available()` and `account()` after start-up and on every return; a changed account pauses the copy. `remove` must reject if the file is still there. Settings switch, on by default; Delete everything removes the copy | Nothing |
| `appVersion` | string | Shown in Settings → About as "Letterwise for iOS 1.0.0 (core 0.5.0)" | The core version alone |

## Rules for shells

- **Storage reads at start-up must succeed.** Letterwise reads every key before it lets anyone tap. If a read throws, or reads take longer than 8 seconds, Letterwise shows "couldn't open your saved history" and doesn't start, rather than starting empty and later overwriting real history. Return `null` for a key that doesn't exist; only throw for real failures.
- **Writes are batched and ordered.** Letterwise waits 150 ms, keeps only the latest value per key, and sends writes one at a time, so a slow write never lands after a newer one. Pending writes are sent at once when the page is hidden. If `set` throws, the header shows "Not saved on this device" until a later save of that key succeeds.
- **Deleting:** Letterwise calls `remove(key)` if you provide it, and otherwise `set(key, '')`. Treat `''` as "no value".
- **First launch:** if the shell's storage has no `sb.migrated` key, Letterwise copies any existing `localStorage` history into the shell's storage, then sets `sb.migrated`.
- **Don't show web-only features:** with an adapter present, Letterwise hides the install instructions and the web sponsor link, and doesn't register its service worker.
- **Tips stay tips:** `support` products must be consumable tips that unlock nothing. That's what keeps the iOS version inside the App Store rules (see the iOS repo's plan).
- **One backup format everywhere:** the backup JSON written through `saveFile` can be restored on the web, in Claude, or in any shell.

## Testing

`tests/smoke.test.js` includes a fake adapter that implements every capability. A shell should pass the same checks.
