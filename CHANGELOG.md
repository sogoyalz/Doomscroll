# Changelog

## Unreleased

- The package now carries the licence notices of the open-source software inside it, and a build without them is refused.
- A reminder chosen in the setup card is harder to lose: **Save** stays in view until you press it or put the choice back.
- After deleting history, Settings says that it is deleted and whether your limits stay on. It used to say that reminders were off even when a limit was on.
- An opened Reel has a button that shows its label and the reason. A review saved after that is marked `shown-prediction` in exports, so it is not counted as an independent judgement.
- The Start tracking card also names the guessed topic and tone, the caption text behind "more", and the reminder record. The text on minimal collection says what is still saved.
- The link to a Reel is readable on the dark page, and saving reminders no longer loses the keyboard position.
- Captions that Instagram cuts off at "more" are completed when the page already holds the rest, or when you open them yourself. Nothing is clicked or requested for you, and a caption that cannot be completed stays marked as cut off. Not yet confirmed on a signed-in page. See [what changed](docs/dom-notes.md#december-2026-captions-cut-at-the-first-line).
- Opened sessions and the inspector no longer list picture, speech and model results that the normal build never makes. Results saved by an earlier experimental build are still shown.
- Settings no longer offers an empty detection log. The normal build stopped running that check, but still said "Scroll some reels and come back". Entries from an earlier build can still be read and exported.
- 18 Hindi words and phrases on the word lists, such as साड़ी, पढ़ाई and नाराज़, could never match because of their dots. They are now read with or without them. No word was added. Classifier version 27; stored labels are re-read where the text was kept.
- A word with an invisible character inside, which some Hindi keyboards add, is read like any other word. The word lists are unchanged. Classifier version 26; stored labels are re-read where their text is still available. No label changed in 2,324 captions tried.
- Add a daily limit in minutes, in Reels, or both. It adds up every session of the day, so coming back later does not start it again. Optional: a warning at 50, 75 or 90%, and a harder-to-pass dialog. The popup shows what is used and left today. Off by default. See [limits](docs/reel-limit.md).
- After the computer's clock was set back, viewing time was not counted until it caught up. Fixed for every limit.
- If Chrome stops the extension in the middle of deleting everything, or of recounting past days after a session-gap change, the work is finished the next time it starts. Old history is also deleted on time when Chrome loses its daily alarm.
- After the computer's clock was ahead and then corrected, tracking, a break, a cooldown or a limit reminder could stay blocked until the wrong date arrived. Fixed.
- **Why no reminder?** now names what stopped the clock or held a due reminder back, and **Copy reminder report** gives the same as text: settings, counts and times only.
- The release candidate puts limits first and calls topic and tone labels guesses. Personalized detection missed its false-reminder target, so only experimental builds include it. Production ignores earlier opt-ins.
- [Performance](docs/research/PERFORMANCE.md) improvements reduce the wait after updates and speed up relabelling large histories.
- Settings is shorter: three groups (**Reminders**, **Tracking and your data**, **What you watched**), with everything else under **Advanced**. The setup box now takes the place of the reminder controls instead of repeating them, one test button follows the place you chose, and the page says why some Reels stay "Unknown". No setting was removed or changed. See [what moved](docs/simple-settings.md).
- Say plainly when the personalized reminder may never start: the popup, Settings, the setup box and **Why no reminder?** give the counts and suggest a time or Reel limit instead of "waiting for more history". When the reminder fires is unchanged. See [whether it can start](docs/reminder-visibility.md#whether-the-personalized-reminder-can-start).
- Name Reels about admissions, internships, coding and film edits, without hiding a feeling about them. One everyday Hindi word such as "khana" no longer names a topic alone. Classifier version 25; stored labels are re-read where their text is still available. On real history it adds little. See [results](docs/student-topics.md).
- Going back to a Reel no longer counts as new evidence for a personalized reminder: each Reel counts once per session. Totals still count every view. See [the same Reel](docs/reminder-reliability.md#update-23-december-2026-the-same-reel-and-similar-wording).
- People who update from a version before 1.9.2 are shown once what is newly saved. Tracking waits until they choose to continue, to save no text, or to stay off. This replaces "updates keep tracking as it was" for those versions.
- Experimental builds only: English speech is read about 44% faster with the same answers, by encoding the sound once instead of twice. Smaller speech models were tried and were not good enough. See [results](docs/research/SMALL_SPEECH_MODEL.md).
- Experimental builds only: a smaller runtime, and an optional smaller text model that answers like E5 Small with half the memory. See [results](docs/research/SMALL_TEXT_MODEL.md).
- Watch time no longer includes time the computer was asleep with a Reel on screen. It could add up to ten minutes to that Reel.
- With both limits set, the time reminder now comes at least one minute after the Reel reminder instead of ten.
- A time or Reel limit you set is no longer held back ten minutes by an automatic reminder, or lost when Chrome stops the background worker at the wrong moment. The popup names the limit in force. See [the 1-minute reminder](docs/reminder-visibility.md).
- Fewer false personalized reminders: a tone that always arrives in runs is no longer news. See [results and costs](docs/reminder-reliability.md#update-23-december-2026-repeated-runs).
- Name topics in Hindi captions: every topic has everyday words in Hindi script and Hinglish. Tones are unchanged. Classifier version 24; stored labels are re-read where their text is still available. See [Hindi topics](docs/hindi-topics.md).
- Experimental build only: read words on solid boxes, and fewer patterns as words. See [how the frame is read](docs/media-schedule.md#how-the-frame-is-read).
- Full review fixes: a Reel limit no longer counts Reels from before a pause; **Take a break** works on a reminder left open for a long time; two reminders reporting together no longer erase each other's status; the popup no longer says reminders are off while a Reel limit is on; deleting history also removes the last test-reminder marker; exports are guarded against two more kinds of spreadsheet formula; the small print on full-screen reminders is easier to read and each day of the chart is described to screen readers. The older labelling page offers all 22 topics.
- A new install records nothing until you press **Start tracking**, beside a list of what will be saved. Updates keep tracking as it was.
- Settings keeps tuning, diagnostics and logs under **Advanced**, and answers "Why no reminder?" and "Why no label?" in plain words. Switches in the reminder setup box no longer cover their text, and small headings have readable contrast.
- Keep reminder cards in front of the diagnostic panel, and mark unsaved reminder choices more clearly. See [the 1-minute reminder](docs/reminder-visibility.md).
- Update build and test tools to clear six high-severity advisories. Packages are byte-identical.
- Words with everyday literal uses ("broken", "closure", "stress", "left me") no longer give a Reel an emotional label unless the caption is about feelings. Hindi "mat" now negates. Classifier version 22; stored labels are re-read where their text is still available. See [evidence and limits](docs/tone-precision.md).
- Find Reels without relying on English interface labels, keep a view when one field cannot be read, and count cut-off, missing and unreadable captions separately. See [capture resilience](docs/capture-resilience.md).
- One uncertain label no longer cancels a pattern reminder. Uncertain labels are left out of both the recent window and the history, and your own corrections count. See [results and limits](docs/reminder-reliability.md).
- Exports show each saved analysis with the version that made it and never re-read old records. Builds carry a source ID, and Settings shows processing delay and the last problem. See [analysis provenance](docs/analysis-provenance.md).
- Experimental build only: stop using Hindi speech as evidence and say why; repair the media benchmark. See [media safety and benchmark](docs/media-benchmark.md).
- Stop reading 📈, 📉 and 🖤 as evidence, need a person after "in love with", and recognize breakup captions that borrow romance words. Classifier version 23. The reminder setup box offers 1 minute and says when choices are not saved.
- Experimental build only: save a view at once with the rules and improve its labels afterwards, so slow analysis no longer delays counting.
- Add an optional Reel limit per session, beside the time reminder. It counts saved views and does not depend on labels. Off by default. See [Reel limit](docs/reel-limit.md).
- Experimental build only: look at the picture three times and read the one frame most likely to show words, instead of always the first. See [media schedule](docs/media-schedule.md#which-frame-is-read).
- Experimental build only: read image and sound only when a view lasted long enough and its text says little, give up after a long wait, pause after repeated failures, and stop at once when switched off. See [media schedule](docs/media-schedule.md).
- Add a blind annotation workflow for research (not part of the extension): separate topic, tone, format and language labels, agreement, and leak-checked splits. See [workflow](docs/research/ANNOTATION_WORKFLOW.md).

## 1.9.2 — local candidate

- Verify collector and worker versions, warn on stale tabs and validate model replies.
- Separate original predictions from cache, maintenance and review labels. Record partial analysis and protect reminders against stale results.
- Default diagnostic downloads to redacted summaries. See [verification and limits](docs/v1.9.2.md).

## 1.9.1 — local candidate

- Handle praise slang, movie and relationship context, and short Hindi cues. Separate topic evidence from decorative emoji.
- Keep independent English text eligible for semantic classification alongside Hindi speech.
- Add an opt-in diagnostic CSV with per-channel status, recognized words, language, timing and decision details. Automatic download stops after ten views.

## 1.9.0 — local candidate

- Added event and genre terms, Hindi food and fitness words, and safeguards for weak or contradictory media evidence.
- Added a five-minute settings inspector. Diagnostic text stays in memory and is excluded from exports.
- Moved experimental inference to a dedicated worker. Limited queued media and rejected speech under two seconds.
- Added freshness and evidence checks for personalized interventions. See [validation](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/v1.9.0.md).


## 1.8.0 — experimental local build

- Added multilingual Whisper Base with Hindi and English decoding for mixed speech and Devanagari OCR.
- Recover matching full captions from the page and retry incomplete captions during playback.
- Filter duplicate subtitles, reserve space for each text source and report recognition by Reel.


## 1.7.0 — experimental local build

- Added opt-in, focused Reel sampling for Tesseract and Whisper Tiny English.
- Extended DeBERTa to all 22 topics. Session diagnostics report model use, OCR and speech separately.
- Bundled all inference assets locally. The default build remains rules-only.

## 1.6.2 — local candidate

- Recognize earnings phrases, airline crew tags and explicit song tags in lexicon v19.

## 1.6.1 — local candidate

- Recognize household stories, equine hashtags and additional skincare terms in lexicon v18.
- Show a reload prompt in the popup and settings when Chrome has an older unpacked version loaded.

## 1.6.0 — local candidate, 17 December 2026

- Added optional first-session repetition reminders and coordinated delivery with timers and personalized prompts.
- Added current-session coverage to the popup and a reminder mechanism column to intervention exports.
- Updated Hindi negation, spelling and duplicate text handling in lexicon v17. The 29 categories are unchanged.
- Isolated queue timing tests and updated Vite and semver in the lockfile.

See the [status at that time](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/archive/PROJECT_STATUS.md) for evidence and release gates.

## 1.5.0 — unreleased

Not published. Every change is backward compatible: no database schema change, the new setting
defaults to "not paused", and stored views are re-analysed once with lexicon v16. Minor version.

### Reminders
- **Pause reminders** from the popup, for 1 hour or the rest of today, without pausing tracking. A time reminder that falls due during a pause waits until it ends. Reminder status shows the pause.
- **Fresher pattern reminders.** "5 of the last 30" now also needs at least 2 of the last 5 classified reels to be in the category, so a reminder is not shown long after the pattern has stopped. In simulation, late reminders after a pattern ended fell from 181 to 98 (dev seeds) and 187 to 112 (validation seeds), median 8 → 5–6 reels late; sudden-shift sessions reminded fell by 1.4–2 points. A run of 5 in a row is unchanged. See [the comparison](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/doomscroll-2/22_REMINDER_TRADEOFF.md) §6.
- **Multiple tabs:** dismissing a test reminder in one tab removes it from every tab; a test reminder replaced by a real one is recorded as cancelled, not as no response; taking a break from another tab withdraws an open pattern reminder.

### Classification (lexicon v16)
- Spelling variation: Unicode normalisation (including Devanagari nukta and chandrabindu forms), elongated words ("sooo saddd"), simple English inflections ("cries" → "cry", "movies" → "movie") and romanised Hindi variants ("pyar"/"pyaar", "udas"/"udaas") match the existing vocabulary. No category was added. Romanised folding was checked against an English word list; 3 collisions are excluded.
- Compound hashtags ("#cricketlover") are split only when a part is already a known word.
- Short Hinglish captions are recognised more often (one Hinglish marker plus a known romanised term).
- **On-screen text:** when Instagram describes a reel's image as containing text, or the player has a subtitle track already loaded and showing, that text is used like the caption. Nothing is fetched, no track is switched on, and no audio or video is read. Minimal mode does not keep it.
- Synthetic benchmark (developer-written, not real accuracy): dev 58/67 → 61/67; holdout 41/48 → 43/48 (read once after the change was frozen; no new wrong labels).

### Dashboard
- **Correct a label:** a saved review replaces the automatic label in the session strip and in exports (new `effectiveCategory` column), marked "your label". It does not change daily totals, the baseline or past reminders, and trains nothing.
- Session summaries name repeated themes (groups of at least 3 reels with closely matching text; experimental) and how concentrated the labels were (top label's share and the effective number of kinds of content).
- Pause controls keep keyboard focus and are announced to screen readers. axe-core 4.14.1: 0 violations on the popup (active and paused) and on Settings (session open, review saved).

### Performance
- Text similarity uses only the non-zero entries of each vector: identical results, and session summaries are faster than in 1.4.0 even with themes added (about 25–30 ms against 45 ms for 15 sessions on the benchmark machine).

### Research tooling (not shipped)
- `scripts/selective-accuracy.mjs`: accuracy when the classifier answers, coverage and calibration error, from a benchmark file or a reviewed export.
- `scripts/fold-collisions.mjs`: checks romanised folding against an English word list.
- The reminder trade-off harness reports the shipped 1.5 rule.

## 1.4.0 — unreleased

Not published. 1.2.0 and 1.3.0 were never published either; this follows the
project's one-minor-version-per-sprint convention. Every change is backward
compatible (stored data is migrated in place), so it is not a major version.

### Reminders
- Every reminder (time, personalized, test) now ends in exactly one recorded state: shown and answered, dismissed, snoozed, break taken, expired with no response, cancelled (tracking paused, left the feed, reminders switched off, replaced) or failed with a reason. A desktop notification Chrome accepted is recorded as accepted, never as seen.
- A reminder is shown on one channel only; if Chrome refuses a desktop notification, the page card is shown instead and the record says why.
- Reminder status in Settings reports each kind separately, in plain language.
- New installs get a "Choose your reminders" card: both kinds explained, time limit, personalized reminders with a sensitivity, where reminders appear, a preview and how to turn them off. Nothing is enabled unless chosen; "Not now" changes no settings. It can be reopened from Settings and starts from the current settings.
- The gentlest personalized reminder can be earned by 5 reels of the category in the 30-reel window once a pattern is detected, not only 5 in a row. In simulation with realistic session lengths it reaches about half of sudden-shift sessions (most of those with 50 or more reels after the shift); see [the comparison](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/doomscroll-2/22_REMINDER_TRADEOFF.md).
- A retried reminder records the evidence it was shown for.

### Classification (lexicon v15, taxonomy v2)
- Explicit analysis statuses (no text, caption cut off, language not supported, topic not recognized, not enough evidence, mixed signals) instead of a silent neutral. Eight added topics.
- Each view stores its analysis; history is re-analysed once after updating.
- Per-reel diagnosis in the session view and review card: missing input, unsupported language, uncertain classification or a model failure.
- Synthetic holdout benchmark: 41/48 (was 42/48 with v14).

### Research tooling (not shipped)
- Reminder trade-off harness, coverage report, embedding feasibility check, and fixes to the offline text-baseline trainer (the linear SVM predicted a single class).

## 1.3.0 — unreleased

### Pattern detection
- Runs count as weaker evidence when this feed is known to repeat emotional categories back to back. That is estimated from earlier reels, across sessions, never from the window being judged, so a loop cannot discount itself and topic runs barely affect it. In simulated clustered feeds (ρ = 0.3), chance detections fell from 17.3% to 5.6%. Loop detection is unchanged, and clean shifts are caught 94% of the time. Shifts in a feed known to cluster are caught less often (91% → 71%). See docs/implementation/06_DETECTOR_VALIDATION.md.
- The validation script now uses the shipped settings (window 30). The 1.2.0 table had been produced with window 15.
- Detection logs and exports include the clustering estimate.

### Classification (lexicon v14)
- Truncated captions ("… more"): an emotional label from the visible first line needs corroboration (a curated hashtag, a phrase or two terms). Without it the reel takes a visible topic or is left unclassified rather than called neutral. **This is the part that changes detection:** such reels no longer count as emotional evidence, and, like every unreadable reel, leave the share's denominator and do not break streaks.
- Stored confidence is reduced for truncated captions (×0.75) and capped at 0.4 for labels resting only on the soundtrack title. Confidence is shown in review and exports; **detection does not use it**, so a soundtrack-only sad label still counts as sad there (by design: runs of heartbreak tracks are the narrowing the detector looks for).
- The experimental model build applies the same rules, at save time and when history is re-labelled.
- History is relabelled once after updating.

### Privacy
- Minimal collection mode now keeps page text out of the delivery backup copy as well. Switching it on strips text from copies already waiting.
- Unidentified reels are no longer counted as one shared "unique" reel in minimal mode.

### Reliability
- Relabelling history after an update runs in small chunks and resumes if interrupted. New views are saved between chunks instead of waiting for the whole pass, and are included in their day's totals.

### Security
- Interruption prompts require this extension's sender id exactly; a sender with no id was accepted before.
- Stricter checks on message inputs (ids, limits, break and dismissal values, settings patches). Health samples accept only known audio-selector names.
- New regression suite covering forged senders, malformed messages and privacy boundaries.

### Dashboard
- "Your data" states the configured retention (it said 90 days regardless).
- Text alternatives for the session strip and session colour bars; main landmarks; contrast fix; consistent switches and dropdowns. axe-core: 0 violations on the popup and settings page.

## 1.2.0 — unreleased

### Measurement
- Focused time stops counting after 90 s with no scroll, key, pointer or touch activity (only the time of the last interaction is kept).
- Exposure (≥250 ms) and sustained exposure (≥3 s) are reported separately; new views record a measurement version. Older views are labelled as measured before idle detection.
- Caption completeness (`complete` / `truncated` / `missing`) is recorded and exported.
- Scroll tracking binds to the reel feed's own scroller instead of the first scrollable element on the page.

### Classification (lexicon v13)
- Generic phrases ("how to", "guide", "hack", "explained", "what if", "how to make") no longer force a topic.
- Negated emotion words ("not sad", "isn't anxious", "nahi") are ignored; sales captions and ambiguous words ("ex", "lost", "mad", "crying 😂") need corroborating evidence.
- History is relabelled once after updating, as with earlier lexicon changes.

### Pattern detection
- A window is flagged only if it is statistically unusual for your own history (beta-binomial test, α = 0.01, corrected for the watched categories). In simulation this cut chance detections on unchanged feeds from 46–73% to ≤5%.
- Default window is 30 reels (was 15). Saved values are kept. Detection logs and exports include a p-value.

### Privacy and data
- Reel history retention: 7, 30 or 90 days. New installs default to 30; updated installs keep 90 until changed.
- Optional minimal collection mode (see PRIVACY.md).
- Deleting all history also rotates the minimal-mode secret.

### Build, security and performance
- The standard build contains no machine-learning model: ~110 KB package, no `offscreen` permission, no WASM in the CSP, builds offline. The experimental zero-shot model is a separate build (`DOOMSCROLL_MODEL=1`).
- The background worker no longer wakes every minute when there is nothing to deliver.
- Reminder messages are validated before display.
- Dependencies: 0 known advisories; ESLint 9; CI actions pinned to commit SHAs.

### Interface
- Popup labels: "Focused viewing", "reels shown", "3s+", "longest session (clock time)"; the duplicate category ring was removed.
- Reels saved in minimal mode are not offered for review.
