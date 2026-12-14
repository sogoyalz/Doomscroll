# Browser performance (real Chromium)

`scripts/bench-browser.mjs` loads the built extension in Playwright's Chromium 156, seeds synthetic
reels into the extension's IndexedDB from its own service worker, and times dashboard requests
through the real message router. Machine: Apple M5, 10 cores, 16 GB. Single run per size.

## GET_HISTORY_REPORTS (tuning, authors, coverage), ms

| Reels   | Baseline 1.3.0 | First 2.0 attempt | 2.0, stored analysis | 2.0, history not yet backfilled |
| ------- | -------------- | ----------------- | -------------------- | ------------------------------- |
| 1,000   | 16             | 214               | 17                   | 204                             |
| 10,000  | 72             | 1,768             | 148                  | 407                             |
| 50,000  | 392            | 9,006             | 517                  | 740                             |
| 100,000 | —              | 18,970            | 888                  | 1,218                           |

The first attempt re-scored every stored reel on each dashboard load. Fix: the analysis is computed
once at write, the lexicon-version background pass backfills older rows, and on-read re-scoring is
capped at 2,000 reels per report (the remainder is shown as "still being re-read").
IndexedDB `getAll` alone takes 843 ms at 100k reels, so the remaining cost is mostly the read.

## Other requests, ms

| Request                    | 1k  | 10k | 50k | 100k | Baseline (1k–50k) |
| -------------------------- | --- | --- | --- | ---- | ----------------- |
| GET_SESSIONS (15 sessions) | 48  | 53  | 50  | 42   | 4–5               |
| GET_STATS (30 days)        | 9   | 64  | 52  | 46   | 7–41              |

GET_SESSIONS grew by ≈ 45 ms because of the per-session similarity summary; it scales with the
sessions shown, not with history size.

## Package size

| Build             | Baseline     | Now          |
| ----------------- | ------------ | ------------ |
| Store (rules) zip | 114,792 B    | 125,081 B    |
| Model zip         | 73,881,749 B | 73,892,090 B |
