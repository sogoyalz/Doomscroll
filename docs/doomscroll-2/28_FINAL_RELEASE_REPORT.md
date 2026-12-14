# Final reliability, content-intelligence and release-preparation report (1.4.0)

Nothing has been pushed, merged, published or submitted.

Claims are labelled as follows:
- **[verified]**: checked by automated tests or a packaged-browser run on this tree.
- **[experimental]**: research tooling or a model, not shipped.
- **[unvalidated]**: needs live Instagram, real users or labelled data.

## 1. Branch, commits and artefact

- Branch `feature/content-analysis-and-reminders`, local only. `main` is unchanged at `c417a4e`.
- Commits, oldest first: `2f97414`, `6fcf008`, `0497584`, `e993146`, `e0c4e3a` (earlier work
  preserved), then `15371d9`, `c1a7f08`, `2d44755`, `c6fb174`, `60fd891`, `a30d012`, `945d4ea`,
  and the docs and version commit that adds this file.
- Production package: `doomscroll-1.4.0.zip`, rules-only, 129,164 bytes.
  - SHA-256 `aa8e9ad16e3368ef8b400cbcc13b05a10b2e48f96a7552139e15a67a9cfa4142`.
  - Two independent builds were byte-identical [verified].
- The experimental model build is separate (`DOOMSCROLL_MODEL=1`, `-model.zip`). It was not rebuilt
  for this report and is not a release candidate.

## 2. Notification lifecycle [verified in automation; unvalidated live]

See 21_NOTIFICATION_LIFECYCLE.md.
- Every time, personalized and test reminder ends in exactly one terminal state.
- Chrome accepting a desktop notification is recorded as `api-accepted`, never as seen.
- The page fallback cannot duplicate a reminder.
- The test notice writes no view, intervention row, cooldown, detector input or research data.

## 3. Notification simulation results [simulated]

See 22_REMINDER_TRADEOFF.md.
- The earlier 94.5% and 95.8% figures are per 2,000 sessions of exactly 100 reels, 70 of them
  after the shift.
- With realistic session lengths, separate dev and validation splits, and cooldowns across
  sessions, the shipped rule reminds in 48.9% (dev) and 57.8% (validation) of sudden-shift
  sessions. That rises to 88–89% when 50 or more reels remain.
- False reminders on stationary feeds: 0.1–1.4%, and 2.9–4.3% when the recommender repeats itself.
- "Five within thirty" can fire after a short pattern ends: in 181 and 187 of 2,000 sessions, a
  median of 8 reels late.

## 4. Classification and coverage [measured on developer-written benchmarks only]

See 23.
- Rules: 86.6% dev and 85.4% holdout.
- On holdout, 6 of 7 failures are abstentions on readable English text. The cause is vocabulary,
  not missing input.
- Real-feed proportions are unmeasured. The local tool `scripts/coverage-report.mjs` produces them
  from a person's own export.

## 5. ML experiment [experimental]

See 24.
- 67 training rows over 22 classes is too few to compare anything.
- The rules were developed against the same benchmark author's captions.
- The SVM's 0.010 was a bug, now fixed: it scores 0.235.
- The trainer now reports a majority-class floor, per-class support and fit on the training rows.

## 6. Semantic models [experimental]

See 25.
- No embedding model beats the rules or zero-shot NLI on English.
- multilingual-e5-small scored 7/8 on Hindi and Hinglish probes; rules 5/8, NLI 1/8. It costs
  118 MB and about 0.6 GB of resident memory.
- Not shipped.

## 7. Hindi and Hinglish [unvalidated]

See 26.
- The gaps are spelling variants, elongation, missing idioms ("dil toot gaya") and no Unicode
  normalisation.
- The next step is evaluated variant folding plus labelled data, not thousands of new words.

## 8. Subtitles, accessibility text, OCR, ASR and visual classification

See 27.
- OCR, ASR and visual classification are not supported. They need screen or audio capture, or
  circumventing cross-origin protection.
- Visible text tracks and accessibility text are possible later, after a live DOM observation
  shows they exist.

## 9. Performance [verified on this machine: Apple M5, Chromium 156]

`scripts/bench-browser.mjs`, rows seeded with stored analysis:

| Rows    | History report | Sessions | Stats (30 d) | getAll | Row size  | Origin estimate |
| ------- | -------------- | -------- | ------------ | ------ | --------- | --------------- |
| 1,000   | 17 ms          | 47 ms    | 8 ms         | 6 ms   | 726 B     | 1.5 MB          |
| 10,000  | 85 ms          | 42 ms    | 48 ms        | 66 ms  | 730 B     | 8.7 MB          |
| 50,000  | 464 ms         | 48 ms    | 48 ms        | 364 ms | 738 B     | 36.1 MB         |
| 100,000 | 867 ms         | 41 ms    | 49 ms        | 987 ms | 735 B     | 45.6 MB         |

- Legacy rows without a stored analysis: the history report takes 440 ms at 10k and 1,112 ms at
  100k. Rows are 397–402 B.
- The stored analysis adds about 321 B per row. Storing it costs bytes but saves re-analysis time
  on read.
- Chromium's origin estimate is approximate. It reported 68 MB for 100k legacy rows against
  45.6 MB with analysis, so it is not a reliable growth measure.
- Retention bounds growth. At 120 reels a day over the 90-day maximum that is about 10,800 rows,
  roughly 8 MB of row data.

## 10. Tests [verified]

| Check | Result |
| --- | --- |
| Vitest | 1,230 tests in 58 files pass; tsc and eslint clean |
| Playwright (packaged rules build) | 22 passed; 1 skipped (model-build test, needs the model build) |
| Sensitive-data scan | Passed, 264 files |
| AI-tool-name scan | Clean on every commit diff and message |
| Mutation checks | Lifecycle L1–L9 caught. This round, M1–M6 caught once the weak emoji-only test was fixed. Retry-evidence and SVM-bias mutations caught |
| Independent review | 9 findings: 1–6, 8 and 9 fixed with regression tests; 7 fixed for the tab-refusal case, with one residual gap documented (21) |

Regression tests were added for each defect found:
- retry evidence;
- blind review;
- setup reopen;
- stale-reminder ordering;
- multi-tab test notice;
- SVM bias;
- emoji-only diagnosis.

## 11. Issue register (this round)

| Id | Issue | Status |
| --- | --- | --- |
| R-1 | A retried reminder logged the first attempt's category | Fixed (2d44755) |
| R-2 | Review card hinted at abstentions before the review was saved | Fixed (945d4ea) |
| R-3 | Reopening setup could switch off existing reminders | Fixed (945d4ea) |
| R-4 | "Five within thirty" can remind a median of 8 reels after a short pattern ends; the candidate "recent 2/5" rule halves this at a 1–2 point cost in shift detection | **Open, owner decision** |
| R-5 | A 6-reel identical loop is reminded in only ~31% of sessions | Open; needs a detector change validated on new seeds |
| R-6 | Startup settle and desktop handlers raced history writes; retry timeout ran from the first attempt | Fixed (945d4ea) |
| R-7 | A late close of an older reminder replaced the newer one's status | Fixed (945d4ea) |
| R-8 | Test card replaced by a real card is settled as no-response after 30 min rather than cancelled | Open, minor |
| R-9 | Coverage report mis-scored the stored label and the sufficiency rule | Fixed (945d4ea) |
| R-10 | Trainer SVM predicted one class | Fixed (c6fb174) |
| R-11 | README cited 42/48; lexicon v15 scores 41/48 | Fixed (this commit) |
| R-12 | `looksHinglish` misses short Hinglish captions | Open; diagnostics only |
| R-13 | No NFC normalisation for Devanagari | Open (26) |

## 12. Release blockers

1. **B3, live validation.** The protocol in 16 has not been run. Delivery on a real feed, OS
   notification behaviour and extraction coverage are unvalidated.
2. **B1 / B2, labelled data.** There is no real accuracy figure in any language, so real accuracy
   cannot be stated in the listing (the listing makes no such claim).
3. **B4, approval.** No push, merge or submission without explicit owner approval.
4. **R-4.** Accept the late-reminder behaviour or adopt the candidate rule before release.

Not blockers: R-5, R-8, R-12 and R-13 are documented limitations.

## 13. Store readiness

What has been checked against behaviour this round [verified]:
- **Manifest permissions:** storage and alarms, optional notifications, and instagram.com only.
- **Code:** no tabs API calls and no network calls (`connect-src 'self'`; no fetch, XHR or
  WebSocket in the package).
- **Package contents:** no model or research data.
- **Documents:** README, PRIVACY and the store listing were updated for:
  - per-kind reminder records;
  - the setup-choice flag;
  - the test notice recorded under Reminder status;
  - the corrected benchmark figure.
- **Packaged-browser tests:** clean install, onboarding, deletion and minimal mode all pass.
- **Upgrade:** the stored-analysis migration is covered by unit tests.

Still needed before submission:
- Run 16.
- Re-check the Chrome Web Store privacy-practices form against PRIVACY.md.
- Update the screenshots in `store-assets/` to show the setup card.
- An upgrade test from an installed 1.3.0 profile in a real browser.
- A final owner read of the listing.

**Assessment: not ready to submit.** It is ready for owner live validation.

## 14. Version

1.4.0, with rationale in CHANGELOG.md:
- No version has been published; 1.2.0 and 1.3.0 are both unreleased.
- The project bumps the minor version once per sprint.
- All changes are backward compatible: stored data is migrated in place and no setting is removed.

This is not 2.0.0. The workstream's name is not a breaking change.
