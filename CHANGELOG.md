# Changelog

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
