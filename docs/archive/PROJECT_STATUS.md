# Doomscroll 1.9.2 · local candidate

> **Old report, kept as a record.** It describes an earlier version. For today, see the [current status](../CURRENT_PROJECT_STATUS.md).

Current state: [tracker](../TRACKER.md) and [release candidate](../release-candidate.md). Everything below documents an earlier release only.

## Archived 1.6.0 status

**17 December 2026 · Historical snapshot.** Ready for controlled validation. Public distribution remains on hold.

- Branch `feature/content-analysis-and-reminders`, source commit `d48c81a8377b185ef9520ed4c78a1638169bc433`, clean starting point `2b3024d3b16d0a4369213dd8c1f326f06e6c25ce`. At intake [draft PR 12](https://github.com/sogoyalz/Doomscroll/pull/12) was 26 commits ahead of main. It remains on 1.5.0. No push, merge or submission.
- Desktop Chrome, Manifest V3, declared minimum 116. This build was tested on Chromium 156.0.8078.4 on macOS, Apple M5, Node 22.23.5. Older browser acceptance remains open.
- Local artifact `doomscroll-1.6.0.zip`, 135,351 bytes, 25 files. SHA-256 `8d231d2bc027bb8fb4b4d01228517e8b96f2b53185ca6babc3d808d9e5947e71`. ZIP and checksum are generated locally and ignored by Git.
- **Next owner action** — resolve authorization for live testing, then use the [manual protocol](../doomscroll-2/16_LIVE_VALIDATION_PROTOCOL.md) with this exact ZIP and record anonymous aggregate results. Follow the [beta criteria](../beta-acceptance.md) with at least five consenting adults over two weeks. Reconcile at least 50 qualifying views per tester, target ≥95%, and investigate every disagreement. Do not collect raw viewing exports from participants.

## Decisions and release gates

| Status | Scope |
| --- | --- |
| IMPLEMENTED_AND_VERIFIED_LOCALLY | Focused exposure tracking, session reports, 29 local text categories, three independent opt-ins, delivery coordination, local history and deletion, deterministic rules package |
| IMPLEMENTED_LIVE_VALIDATION_PENDING | Instagram layouts, extraction and attribution, first-session guidance, wording thresholds, cross-tab behavior, actual OS notification visibility, assistive technology and unwanted prompt rates |
| EXPERIMENTAL | Descriptive text themes, provisional similarity cutoffs, optional NLI build, offline linear training and embedding research |
| BLOCKED_BY_REAL_DATA | Real precision, recall, confidence calibration, Hindi/Hinglish performance, template usefulness, semantic pairs, behavioral benefit and model promotion. The annotation plan targets at least 2,000 independently labelled Reels. |
| BLOCKED_BY_OWNER_DECISION | Instagram automation authorization, final disclosure and hosted policy checks, merge, distribution and store submission. See [policy review](../store-listing.md#candidate-policy-review-17-december-2026). |
| DEFERRED_OUTSIDE_SCOPE | Mobile, other platforms, recording, remote inference and cloud services |

## Before and after

Measurements are local or synthetic. A session with a reminder anywhere can include an alert before an injected loop. The historical simulator uses recorded categories and simulated successful dispatch. It does not exercise capture, text recognition or Chrome.

| Metric | 1.5.0 | 1.6.0 |
| --- | ---: | ---: |
| Vitest | 1,280 on rerun | 1,350 across 65 files |
| Packaged browser tests, comparable suite plus new functional test | 23 | 24 |
| Separate axe audit | Not rerun on baseline | Passed in three views |
| Personalized six-Reel scenario, any reminder in session | 645/2,000 (32.3%) | 645/2,000 (32.3%) |
| Same scenario, during loop | 626/2,000 (31.3%) | 626/2,000 (31.3%) |
| First-session wording option | Absent | 400/400 constructed six-view sequences admitted |
| Stationary clustered personalized reminders | 69/2,000 (3.5%) | 69/2,000 (3.5%) |
| Sudden shift, any personalized reminder | 1,132/2,000 (56.6%) | 1,132/2,000 (56.6%) |
| Late personalized prompts in ended-pattern scenario | 112/2,000 sessions (5.6 per 100) | 112/2,000 (5.6 per 100) |
| Wording duplicates and late prompts | N/A | 0 duplicates and 0 late across 6,400 synthetic sessions |
| Synthetic classifier holdout | 43/48 | 43/48 |
| Real accuracy including Hindi and Hinglish | Unknown | Unknown |
| ZIP bytes | 132,900 | 135,351 |
| Rules median, same short probes | 0.0625 ms | 0.0628 ms |
| Dashboard stats request, 1k / 10k rows | 11.1 / 57.4 ms | 9.3 / 51.7 ms |
| npm advisories | 2 (1 critical, 1 moderate) | 0 |
| Reclassification queue checks | Timeout then missing daily row in concurrent run | Passed under contention |
| Live acceptance | Pending | Pending |

### Why the short loop was missed

The historical test supplies the final six breakup labels directly at the end of 55-view feeds. The last check in 736/2,000 cases lacked dominance, 631 lacked statistical significance and 633 detected. None failed the baseline, sample, category selection or relative increase checks at that last observation. Six consecutive labels qualify for the gentle rung and freshness. Across the whole scenario 19 sessions already had a pre-loop reminder. The harness counted 475 repeated eligible checks suppressed by the session cap and zero by cooldown. Checks and sessions have different denominators. Capture errors, missing or incorrect labels inside the injected six, disabled settings and delivery failure cannot explain these results. They remain possible in the field.

The personalized defaults stay at 7 active days of 14, 20 emotional observations, 30 recent views, 8 readable, 5 emotional, 60% dominance among emotional labels, 1.5× usual share and a corrected 0.01 test. The window route still requires two of five recent classified matches. The validation text output was byte-identical before and after instrumentation. The personalized benchmark runs alone, so it excludes cross-mechanism suppression.

## Immediate repetition report

[RepetitionWindow](../../src/shared/repetition.ts) compares the newest completed exposure against up to five predecessors in the same document and session. It requires five distinct published identifiers, including a fresh newest one, in at most two minutes or the shorter session gap. One missing observation is tolerable. An overlap, document change, pause, deletion or worker restart clears evidence. A reload can therefore miss a run in progress. Duplicate writes and recovery cannot add support. Only fresh live inserts under ten seconds old are admitted. Standard collection is required. Minimal mode retains time and personalized features.

Each candidate needs three unique remaining words from caption or page-provided text, two shared words with the anchor and existing cosine similarity ≥0.5. The input is limited to the first 64 filtered word occurrences. Generic prompts, mentions, URLs, hashtags, soundtrack and creator are excluded. Identity replay is descriptive only. Theme summaries remain exploratory. A wording match makes no claim about subject equivalence, health or changes relative to prior viewing.

| Considered method | Decision and trade-off |
| --- | --- |
| Consecutive or rolling category counts | Cheap, explainable and dependent on correct labels. Common interests can dominate. Retained for personalized analysis only. |
| Exact normalized text | Cheap but brittle across wording and spelling. Even an exact generic match is insufficient. |
| Token sets, Jaccard, weighted keyword overlap | Shared unique words guard against hash collisions. Jaccard misses inflections. Reweighting curated words would bias coverage toward known languages. |
| Existing word and character trigram cosine | Reused with a bounded anchor comparison. Handles partial lexical variation across scripts. Cannot bridge translation, shared meaning without words or arbitrary transliteration. |
| TF-IDF, session clustering and similarity graphs | Corpus weights are unstable on day one. Full-session grouping costs more memory and permits stale or chained matches. Kept grouping for reports only. |

This is a design comparison. Only the selected algorithm was measured on the wording fixtures. The dev split used two seeds. The frozen validation split used four other seeds, 100 sessions each, English, Hindi, Romanized Hindi and mixed anchors. Related fixtures share three words and vary a fourth. No classifier output is required. Wilson intervals below describe the generator only. Many fixtures are deterministic and repeated seeds do not supply independent language evidence.

| Validation scenario | Sessions admitted, nominal 95% interval |
| --- | --- |
| 5, 6, 10, 20 related views, identical meaningful prose, or six with one missing | 400/400 each, 99.0–100% |
| Three related views, two missing out of six, replay, generic, tag-only, diverse, alternating, ordinary interest, stationary with varied wording | 0/400 each, 0–1.0% |
| Stationary with recurring three-word templates, 60 views, 0.4 persistence | **353/400, 88.3% (84.7–91.0%)** |

The last scenario genuinely repeats wording on an unchanged feed. This is a significant nuisance risk for template-heavy feeds. The low stationary target is not met if these prompts are unwanted. A real-user judgment study is needed. No threshold was retuned against validation. In the six-view test 800 qualifying observations produced 400 admissions, median first at view five. One missing moved this to six. Three unrelated trailing observations per session tested lateness. These admissions are distinct from Chrome delivery. One packaged cold-start scenario rendered one card, withdrew it on pause and logged no duplicate.

Time, repetition and personalized delivery share one serialized section and a persisted reservation. The first eligible delivery spaces other types by ten minutes. Personalized eligibility takes precedence on a tied view. Repetition shares the gentle session slot and cannot escalate. Timers stay due, subject to snooze and session expiry. Failed dispatch restores prior spacing. A lost acknowledgment may conservatively suppress a retry. In-page rendering, desktop API acceptance, cancellation, dismissal, expiry, failure and suppression have distinct diagnostics. Chrome acceptance cannot confirm visibility.

## Classification and language report

Lexicon v17 keeps the taxonomy. Reproduced false sadness on “main udas nahi hoon”, “मैं उदास नहीं हूँ” and “नहीं उदास” now yields no emotional match. “piyar” now matches “pyar” and “pyaar”. Added खुश, Hindi negation before and after the term, and protection against a conflicting emotional emoji. Existing folded spelling covers udas/udaas and tut/toot. Exact caption echoes and repeated subtitle cues no longer add duplicate evidence. Screen-only subject tags remain ordinary words. No new hashtag requirement or change to lower audio weighting. The extractor reads already loaded non-disabled tracks, including hidden tracks. It does not establish that every cue was visible at viewing time.

| Observation | How to interpret it |
| --- | --- |
| No caption, hashtag, subtitle or accessible description | Inspect extraction diagnostics against what was visible. An absent field alone cannot distinguish genuine absence from a selector or timing failure. No usable signals yield missing metadata. |
| Truncated caption | Incomplete if unresolved. A separate screen signal can still classify. |
| Unsupported writing system or language | A script check can flag unsupported input. Unrecognized languages using a supported script may look like vocabulary gaps. |
| Generic or unmatched text, weak tone, competing topics | No recognized topic, low confidence, unknown tone or ambiguity remain distinct in analysis. A legacy neutral value does not prove neutral meaning. |
| Wrong associations, exceptions, incorrect labels | Require a matched fixture or a reviewed observation. No real failure percentages are available. |

All 29 category lists were checked for exact overlaps. Seven word keys, two phrases, five hashtag keys and two emoji overlapped, including fashion/beauty, relationships/breakup and travel/vehicles. No category was split. Dev 61/67 and previously examined holdout 43/48 are synthetic regression checks. The [multilingual probes](../../tests/multilingual-review.test.js) are authored development examples. Negation scope, sarcasm, quotation, educational reporting, recovery and mixed-language ambiguity remain limited. The spelling collision script reported no unhandled dictionary collisions.

Corrections affect the session strip, mix, concentration and exported effective labels. Longest charged runs, automated coverage, historical daily counts, personal baselines and text comparisons retain their own evidence. Reviews do not train models or trigger historical reminders. Existing rules, engine/version metadata, uncertainty and local fallback remain the integration contract. No new model is approved without independent human labels, intervention precision, coverage, calibration, license, resource, privacy and fallback checks.

## Engineering verification

The first 1.5 queue test seeded 607 rows and ran four real pages against IndexedDB under a five-second runner deadline. It timed out during parallel checks. The following test found no day. A timed-out pass can outlive teardown and share the module-level in-flight promise. This is a plausible cascade, not proof of a production race. Injecting a ten-row page in the two scheduling tests preserves four steps, interleaving and daily total assertions. Production stays at 200 and restart fixtures still exercise that size. Five shuffled runs, four concurrent shuffled runs and the combined build/test run passed the affected checks. An unrelated calibration test once exceeded five seconds under heavy concurrent load. The final complete run passed with unchanged deadlines.

- TypeScript, ESLint, 1,350 Vitest tests, 8 Python research tests, package checks, permission and sensitive-data checks passed. Statement coverage 83.69%, branches 77.67%. npm audit returned zero after lockfile updates to Vite 7.3.8 and semver 6.3.2/7.8.6.
- Packaged tests on simulated pages passed 24 functional scenarios and an optional axe-core 4.14.1 check with zero violations in setup, settings and popup. One model-only test skipped. The model was neither bundled nor benchmarked.
- Three independent focused reviews covered evidence, privacy, timing, classification and delivery. Six isolated mutations were caught after strengthening two tests. These removed scope isolation, weakened current support, admitted short slogans, bypassed cooldown, bypassed ID deduplication or retained the deletion reservation.
- The detector adds no database scan or write per ordinary observation. It uses one in-memory window and the existing worker. Median/p95 milliseconds in Node were 0.021/0.042 typical, 0.019/0.052 over 50k, 0.019/0.072 at 260 ms intervals, 0.002/0.003 missing and 0.017/0.043 alternating tabs. Approximate retained memory was 30.5 KB per full sample window over 500 windows. Browser sessions requests at 1k/10k rows were 38.9/23.1 ms versus 39.9/28.4 previously. Single machine timings are indicative. No end-to-end paint, power or low-end device claim.
- Two builds matched byte for byte. Inspected ZIP contains only the manifest, worker, scripts, styles, icons and extension pages. No research files, weights, WASM or extra privileges. Storage and alarms required, notifications optional, host scoped to www.instagram.com. Package checks reject external request code. No live traffic audit was performed.

### Reproduction

Run `npm ci`, then `npm run typecheck`, `npm run lint`, `npm test`, `npm run package:verify`, `npm run test:browser`, `npm run security:check`, `npm audit` and `python3 -m pytest -q research/tests`. Use the project research requirements and Playwright Chromium. Set `DOOMSCROLL_AXE` to an external trusted axe.min.js path for the optional audit. Check `shasum -a 256 -c doomscroll-1.6.0.zip.sha256`.

Run `node scripts/reminder-tradeoff.mjs --split validation --json /tmp/doomscroll-validation.json` for historical scenarios and append `--wording` instead of the JSON flag for immediate results. Other checks use `node scripts/simulate-detector.mjs`, `node scripts/eval-benchmark.mjs holdout rules`, `node scripts/fold-collisions.mjs`, `node --expose-gc scripts/bench-repetition.mjs` and `node scripts/bench-browser.mjs --sizes 1000,10000`.

Historical evidence from 14 December 2026 remains in the [1.4 report](../doomscroll-2/28_FINAL_RELEASE_REPORT.md) and [1.5 report](../doomscroll-2/29_FINAL_PRODUCT_REPORT.md). See the [issue register](../doomscroll-2/ISSUE_STATUS.json) for remaining dependencies.
