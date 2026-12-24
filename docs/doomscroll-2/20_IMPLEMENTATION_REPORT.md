# Implementation report

## Files

New: `src/shared/analysis.ts`, `language.ts`, `similarity.ts`, `linear-model.ts`,
`notification-health.ts`; `src/content/notice.ts`; `src/options/NotificationHealthPanel.tsx`,
`CoveragePanel.tsx`; `scripts/train-text-baseline.mjs`, `scripts/bench-browser.mjs`; tests
analysis, similarity, linear-model, notification-health.

Changed: classifier (evidence sources, independent tone/topic, guarded v2 decision), lexicon v15,
taxonomy v2, palette, types/defaults/settings (`reminderChannel`), patterns/intervene (window
count, `levelFor`), background intervene/time-reminder/detect/index/db/reclassify, content index,
options UI (Sessions, DayStacks, ReelReview, TuningPanel, Options), popup, csv, insights, format,
simulate-detector, PRIVACY.md, README.md, docs/store-listing.md.

## Independent review: issues found in my own changes and fixed

| Finding                                                                                               | Severity | Fix                                                                                                 | Guard                                                   |
| ----------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Re-scoring every stored reel on dashboard load: 9 s at 50k (was 0.39 s)                               | High     | Analysis stored at write (both modes), backfilled by the chunked lexicon pass, on-read budget 2,000 | Benchmark; reclassify and router tests; mutation M5, M6 |
| Test reminder used `chrome.tabs.query`, contradicting the listing's no-tabs promise; packaging failed | High     | Storage-based request that content scripts already observe                                          | e2e test; packaging audit                               |
| v2 topic ties demoted existing labels to neutral (pets reel) and lowered confidences                  | High     | v2 result only replaces a legacy topic with a different non-neutral topic                           | Regression tests; mutation M3                           |
| Reclassify `changed` count inflated by analysis refreshes                                             | Medium   | Counted separately                                                                                  | Existing tests unchanged                                |
| Desktop e2e scenarios silently depended on the old default                                            | Medium   | Tests choose desktop via the new setting                                                            | e2e                                                     |
| Browser tests initially ran against a stale zip after a failed package step                           | Process  | Re-ran after a successful package; recorded                                                         | —                                                       |

## Known limitations (not fixed)

- `requested`/`expired` delivery states not written; timeouts leave rows `pending`.
- `respondToTimer` records interaction channel as `page` even if the person snoozed from the dashboard after a desktop notification.
- Notification-health writes from two contexts can lose one diagnostic record under a race.
- Similarity thresholds are provisional.
- Coverage of `src/background/time-reminder.ts` branches is still below the suite average.
