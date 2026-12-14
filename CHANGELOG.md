# Changelog

## 1.4.0 — unreleased

Not published. 1.2.0 and 1.3.0 were never published either; this follows the
project's one-minor-version-per-sprint convention. Every change is backward
compatible (stored data is migrated in place), so it is not a major version.

### Reminders
- Every reminder (time, personalized, test) now ends in exactly one recorded state: shown and answered, dismissed, snoozed, break taken, expired with no response, cancelled (tracking paused, left the feed, reminders switched off, replaced) or failed with a reason. A desktop notification Chrome accepted is recorded as accepted, never as seen.
- A reminder is shown on one channel only; if Chrome refuses a desktop notification, the page card is shown instead and the record says why.
- Reminder status in Settings reports each kind separately, in plain language.
- New installs get a "Choose your reminders" card: both kinds explained, time limit, personalized reminders with a sensitivity, where reminders appear, a preview and how to turn them off. Nothing is enabled unless chosen; "Not now" changes no settings. It can be reopened from Settings and starts from the current settings.
- The gentlest personalized reminder can be earned by 5 reels of the category in the 30-reel window once a pattern is detected, not only 5 in a row. In simulation with realistic session lengths it reaches about half of sudden-shift sessions (most of those with 50 or more reels after the shift); see docs/doomscroll-2/22_REMINDER_TRADEOFF.md.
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
