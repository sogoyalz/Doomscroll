# Doomscroll development sprint

> **Old report, kept as a record.** It describes an earlier version. For today, see the [current status](../CURRENT_PROJECT_STATUS.md).

Baseline is commit `2c79d868a8583a29311529edd60825506f6e9c6f`. All verification uses synthetic data and isolated profiles. The original structural report remains the historical record.

## Baseline

| Check | Result before production edits |
|---|---|
| TypeScript and ESLint | Passed on Node 22.20.0 and npm 10.9.3 |
| Vitest | 52 suites, 1,097 tests passed in 9.95 seconds |
| Explicit application scope | 82.83% lines, 75.87% branches, 74.16% functions, 82.18% statements |
| Rules package | Two byte-identical builds in 5.79 seconds total, including validation and packaging. ZIP 112,868 bytes with SHA-256 `8ca76db98dcf3affd2e7ae3d358aa88bcfa22a2d0cd355221f92fcd32ec41efa`. |
| Model package | ZIP 73,880,017 bytes with SHA-256 `916039eb789286f27e3c72d63b15b9bedc97b84a6a33cf433ff914479a3da5fd`. Both builds wrote the same ZIP and digest paths. |
| Browser and Python | Historical same-commit runs passed 19 rules cases with one expected skip, all 20 model cases, and eight Python tests. The sandboxed Chromium attempt failed at process launch. Retest with isolated profiles and report that evidence separately. |
| Performance scope | Same-host packaging time and size establish a build baseline. Use fixed synthetic history and a repeated local performance harness for any change to query behavior. Live latency, Chrome memory and feed performance remain unmeasured. |

## Verification and implementation order

Each code defect needs a failing pre-fix assertion and a passing post-fix assertion. A condition requiring research data or dependent on a design choice stays open unless its evidence changes.

| Order | ID and current evidence | Files and test seam | Acceptance criteria / dependency |
|---|---|---|---|
| 1 | H1 confirmed by the alarm path. The router regression deleted the only 40-day-old row while a 90-day policy was saved. | `src/background/index.ts`, `src/shared/settings.ts`, `tests/background-router.test.js` | Rejected or malformed policy reads leave rows intact. A subsequent valid policy controls pruning. Serialize policy read, rollup and pruning. |
| 2 | H2 confirmed by install/update callbacks. No persistent fresh policy and 90 days for later or unknown updates. | `src/shared/settings.ts`, `src/background/index.ts`, router/settings tests | Fresh and later cohorts initialize 30, versions through 1.1.2 with no choice keep 90, explicit choices survive. Serialize with the settings write queue. Depends on H1. |
| 3 | H3 confirmed with a storage read that yields while another context queues a view. | `src/shared/pending-views.ts`, `src/background/index.ts`, pending and delivery tests | The post-read timestamp validates concurrent writes. Clock skew preserves valid backups. Irrecoverably invalid or expired records still clean up and replay stays idempotent. |
| 4 | M2 confirmed with debug toggle and raw rows from an earlier observation. The background cutoff is already broadcast through local storage and is ignored by the HUD. | `src/content/hud.ts`, `src/content/index.ts`, router and content tests | Raw rows require explicit debug and standard mode. Clear/pause/mode changes invalidate previous rows and late confirmation. Minimized or debug-off observations cannot later reveal metadata. Depends on H3 for delivery regression checks. |
| 5 | M7 confirmed by two real archives with the same output path and different digests. | Packaging, verification and Playwright selection under `scripts/` and `e2e/` | Preserve rules filename. Model ZIP and digest get a distinct name. Tests verify selected variant and version. Rules checks reject offscreen. |
| 6 | M1 confirmed by suppressed dirty marker errors. M3 confirmed by the cutoff and session queries. These cross the same write and maintenance boundary. | `src/background/aggregator.ts`, `src/background/db.ts`, router, aggregator and DB tests | Mark before mutating or persist atomically. Failures retain retry state. Rebuild and pruning agree at a cross-midnight cutoff. Preserve older aggregate-only history. Depends on H1. |
| 7 | M4 replay uses a global suffix and no independent clustering history. M5 has an incomplete adapter and a legacy prediction-bearing sheet. The legacy sheet is for development and is not itself evidence of contamination of an independently frozen test set. | Replay, shared detector, sheet/eval tools and research docs/tests | Compare worker-shaped chronological replay inputs with known synthetic results. State export limitations. Preserve completeness and IDs in a separate blinded evaluation path and exercise the CSV-to-frozen-set workflow. |
| 8 | M6 author and tuning reports each read all retained rows. Sorting/aggregation still require the full population when reporting all history. M8 Options imports the DB layer and the compatibility export has a test consumer. | Options, database cursor, shared tuning and insights tests | Improve duplicate reads or peak allocations only with output parity and measured benefit. Keep the existing export protocol. Avoid splitting the DB solely to move a file. |
| 9 | M9 outdated build instructions and hardcoded retention copy. M10 explicit source scope omits fewer entry points than the default. M12 Node 25 admitted despite locked engine ranges. A deprecation notice is maintenance evidence, not a runtime defect. | Docs, Options, Vitest, CI, package metadata and model preparation | Align candidate docs, use explicit coverage scope, run Python tests separately, and make supported Node range consistent with tested toolchains. Preserve model compatibility. Depends on M7 naming. |
| 10 | M13 MAIN bridge keeps the prior shortcode after unresolved identity. M14 context-local healthy state can hide later failures across contexts. | Content bridge/extractor and storage-health integration tests | Distinguish hydration from recycling with a deterministic fixture and do not publish stale identity. Clear storage errors only according to an observed recovery policy. Live frequency remains unknown. |
| 11 | L1 compatibility command remains in use by regression tests. L2 duplicate timing and mismatched shortcode claims vary by call site. L3 production uses chunked reclassification while a helper stays under tests. | Shared measurement, validation and reclassification test paths | Preserve old callers. Consolidate equivalent rules and prefer production-path tests. Only retire code if compatibility and parity are established. |
| Release gate | M11 requires independent labeled data and live Instagram checks. The seeded point estimate is a synthetic calibration result whose reported interval includes the 5% target. | Existing research and live validation protocols | Keep claims at synthetic scope. Require independent labels, consented data, supported-device validation and an artifact-specific release record. |

## Final review

After implementation, inspect each change separately for concurrent enqueue and pruning, settings ordering, interrupted worker writes, retry/pause/wipe interaction, privacy of stored or rendered diagnostics, and package variant mismatch. Run targeted tests first and then full application coverage, TypeScript, lint, Python, deterministic packaging and packaged browser tests where the environment permits. Record observed values, unresolved items, and any revisions to the original findings in the sprint reports.
