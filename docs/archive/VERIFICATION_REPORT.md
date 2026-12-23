# Doomscroll sprint verification

> **Old report, kept as a record.** It describes an earlier version. For today, see the [current status](../CURRENT_PROJECT_STATUS.md).

[Plan](IMPLEMENTATION_PLAN.md) · [Change register](IMPLEMENTATION_REPORT.md) · [Updated structural report](UPDATED_STRUCTURAL_REPORT.md)

Starting commit `2c79d868a8583a29311529edd60825506f6e9c6f`. Tests and builds ran in a temporary copy with Node 22.20.0, npm 10.9.3, Python 3.12 and Playwright Chromium revision 1248 on arm64 macOS. Packaged browser runs used disposable profiles and intercepted Instagram fixtures. All viewing and annotation fixtures were synthetic.

## Verification results

| Check | Baseline | Final |
|---|---|---|
| `npm run typecheck` and `npm run lint` | Both passed | Both passed |
| Vitest | 52 suites, 1,097 passed | 53 suites, **1,120 passed** |
| Application lines | 2,341/2,826 (82.83%) | 2,472/2,932 (**84.31%**, +1.48 pp) |
| Application branches | 1,896/2,499 (75.87%) | 2,029/2,610 (**77.73%**, +1.86 pp) |
| Application functions | 491/662 (74.16%) | 522/684 (76.31%) |
| Application statements | 2,675/3,255 (82.18%) | 2,822/3,383 (83.41%) |
| `python -m pytest -q research/tests` | Eight passed | **Eight passed**, 0.02 s |
| Rules package | 112,868 bytes, identical across two builds | **114,792 bytes**, identical across two builds |
| Experimental model package | 73,880,017 bytes, shared the rules filename | **73,881,749 bytes**, distinct filename and digest |
| Packaged rules browser suite | 19 passed, one intentional model skip | **19 passed**, one intentional skip (1.3 min) |
| Packaged model browser suite | 20 passed in the original audit for the same commit | **20 passed** (1.8 min) |

The baseline denominator explicitly included `src/**/*.{ts,tsx}` and excluded declarations. That is the final default. JavaScript execution time was 9.95 seconds for the baseline run and 7.06 seconds for the final run. Host workload varied. The timings describe the runs and do not establish a general speedup. A sandboxed Chromium launch failed with host restrictions. The final browser results came from approved launches of both variants.

| Artifact | Verified SHA-256 |
|---|---|
| `doomscroll-1.3.0.zip` | `89fa248d92ca5c2c38a630248fa2c53d5bda63a8fe63461b2d6c8a3cd015c6bc` |
| `doomscroll-1.3.0-model.zip` | `d11caf419a7ea45cafd106de8d049be1eeb1fd9b49d4938bf4664de4095b9f43` |

The final two rules builds took 2.73 seconds total versus 5.79 seconds during the baseline run with concurrent checks. Cached model packaging took 7.54 seconds. These are host observations under different scheduling conditions. A direct rules packaging check pointed at model `dist/` and rejected the manifest before overwriting either ZIP. The subsequent Playwright runs verified the expected SHA-256 sidecar and variant for each archive.

## Red-to-green observations

| Case | Pre-fix observation | Final observation |
|---|---|---|
| Prune and cohorts | The alarm deleted a 40-day record when settings reads failed. An empty fresh install had no persisted policy. An untouched later update stored 90 days. | Failed and absent reads preserve history. Explicit 30-day pruning works. Fresh, legacy, explicit, later and unknown cohorts pass. |
| Queue and alarm race | Async enqueue was discarded when its timestamp was newer than the scan start. A stale reconciliation could clear the alarm after a new enqueue. | New views survive the scan and recovery re-arms after the forced interleaving. Worker replay stores the synthetic view once. |
| HUD and checkpoint | The debug panel displayed metadata collected while closed. Erasure left reclassification cursor IDs behind. | HUD shows raw metadata only under standard debug and clears it when prompted. Clear-data removes the local checkpoint. |
| Variant isolation | Real builds emitted identical paths with different digests. A naming contract test failed before the shared helper was added. | Both ZIPs coexist. The packaging and browser checks enforce expected variant and digest. |
| Rollup delivery and cutoff | A marker failure acknowledged the event and removed its backup. Cutoff pruned half a second from a later day's rebuild and left stale session totals. | Failed marker staging retains the backup. Replaying saves once and marks the right day. Reopen and repeated prune preserve carryover and repair session bounds. |
| CLI research | The rules adapter classified the truncated synthetic input `sad` as a category. Global replay borrowed views across sessions. The frozen evaluator scored a copied development input. | The input abstains, the split-aware fixture reports four insufficient-window decisions, and exact development overlap is excluded and counted. |
| Storage failure and recycled identity | Worker cache ignored another context's failure and recovery could erase a different failure at the same timestamp. The bridge kept a previous code after recycling with no new lookup. | Cache invalidation and separate acknowledgement preserve later failures. Verified changed player evidence clears the prior code. Transient same-player lookup loss still preserves it. |
| Reports and review links | The prior UI invoked two full-history reads. A 32-character valid captured identity was missing its review link. | Combined handler outputs match legacy responses using one read. The longest accepted current shortcode and legacy five-character links work, and pseudonyms remain unlinked. |

The 1,120 passing cases include all existing assertions. The hardcoded empty-session sentence was corrected by inspection, and the engine declaration was compared with lock metadata and exercised on Node 22. These do not have standalone failing-before application assertions. [Per-finding evidence](IMPLEMENTATION_REPORT.md)

## Performance experiment

Seed fake IndexedDB with identical fictional 1,500 ms views, 200 repeating authors and a fixed caption. Read `getAllReelEvents` twice concurrently for the old shape or once for the new shape. Pass both reads through the actual `buildTuningReport(events, 24)` and `authorBreakdown(events, 10)` reducers. Assert deep equality, warm both paths once, then alternate the order across nine timed trials at each size. Use `performance.now()` across read and reduction. The slowest of nine observations is shown instead of claiming a stable tail percentile.

| Rows | Two reads median / slowest (ms) | One read median / slowest (ms) |
|---:|---:|---:|
| 1,000 | 10.4 / 24.3 | 6.0 / 14.1 |
| 10,000 | 134.7 / 153.1 | 69.2 / 96.2 |
| 50,000 | 834.8 / 996.8 | 391.7 / 571.6 |

This compares the read shapes in-process with fake IndexedDB. It excludes Chrome storage, rendering, messaging and peak heap. To reproduce, use `fake-indexeddb/auto`, load `src/background/db.ts`, `src/shared/insights.ts` and `src/shared/tuning.ts` with `scripts/lib/sheet.mjs`'s `loadModule`, insert the fixtures in a `reelEvents` transaction and alternate `Promise.all([getAllReelEvents(), getAllReelEvents()])` with the single snapshot. The router test separately verifies the real handler calls the read API once.

## Research verification

- The original synthetic 115-row example still produced 48 scored test items. Rules accuracy was 42/48 (87.5%, reported interval 75.3–94.1%). Macro-F1 was 89.0% (74.0–95.7%). No duplicates or development overlaps occurred in that particular fixture. Agreement remained unavailable for one annotator. These labels are author-written examples.
- The 1,000-session-per-condition, seed-9001 baseline reported a 5.6% session flag point estimate in the stationary 30%-charged case at ρ=0.3 (4.3–7.2%) and a 1.3% notification-streak proxy. No detector threshold changed. The worker and CLI now share selection code, and the detector regression suite remained green.
- Robust estimates still need independent labels, comparable data splits, consent and manual checks. Exact matches miss semantic duplicates and different clips with near-identical text. Dataset intervals are descriptive on the selected evaluation sample and can understate uncertainty when rows cluster by feed or creator.

## Separate adversarial review

The review traced the changed data and maintenance paths from Chrome callbacks and user actions to local storage, IndexedDB and package outputs. It added deterministic checks for the alarm race, a missing persisted retention policy, cursor erasure, concurrent recovery acknowledgement, and development overlap. It also caught a new queue composition error during the sprint. Passing an optional-argument handler directly to a promise continuation could supply the previous queue result as the scan clock. The serial queue now invokes operations with no arguments, and the existing minimal-scrubbing test passes alongside the alarm-race case.

| Failure case reviewed | Outcome and remaining boundary |
|---|---|
| Worker eviction during migration | The policy is only committed once written to Chrome storage. Within a worker lifetime the pending initialization is retried. After eviction with no policy, automatic pruning skips. Recovery of the original version hint is not demonstrated across eviction. |
| Worker eviction between marker, event commit and acknowledgement | Pre-commit marking and transactional event IDs protect repair and session totals. An extra marker after an interruption may trigger one redundant rollup. In a storage outage that prevents both durable backup and marker staging, the view may still be lost. |
| Races between scrub, wipe and replay | Worker scrub uses the history queue. Pending copies from another tab still arrive independently. The cutoff prevents re-ingestion of pre-wipe views. An in-flight page write can temporarily leave a pending record until worker cleanup. |
| Retention reaggregation | Repeated prune does not add the same carryover again. The tested cutoff path preserves archived duration and repairs the session. DST/time-zone changes and interrupted upgrades need broader Chrome coverage. |
| Debug, errors and handoff | The active HUD resets on cutoff, and stale replies cannot refill its counters. An occurrence acknowledgement cannot suppress a different simultaneous failure. Debug rendered before wipe can still be observed by the page when the user explicitly enabled standard-mode debug. |
| Packaging and inputs | Rules packaging rejects a model manifest. Browser tests read exact archives and verify their sidecars. Since builds use a shared `dist/`, concurrent builds in one checkout remain unsupported. |

## Rerun

```sh
npm ci
npm run typecheck
npm run lint
npm test
python -m pytest -q research/tests
npm run package:verify
npx playwright install chromium
npm run test:browser
DOOMSCROLL_MODEL=1 npm run package
DOOMSCROLL_MODEL=1 npm run test:browser
```

Isolate Python dependencies with `research/requirements.txt`. Model builds may need the pinned public assets on first run. This sprint did not run a new advisory query, run GitHub CI remotely, use a live Instagram profile, publish a store release, or verify deployment policy.
