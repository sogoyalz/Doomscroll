# 00 — Implementation summary

**Branch:** `engineering/production-readiness` (16 local commits on `33d3208`, **not pushed**) · **Date:** 2026-12-13
**Diff:** 78+ files, about +3.5k / −0.9k lines · Machine-readable status: [`ISSUE_STATUS.json`](ISSUE_STATUS.json)

## Before → after (same machine, same methods)
| Measurement | Audit (33d3208) | Now (verified) | Evidence |
|---|---:|---:|---|
| Engineering score | 61/100 | **73/100** | [13](13_UPDATED_SCORECARD.md) |
| Unit/integration tests | 903 (40 files) | **996 (48 files)**, all pass | `npm test` |
| Python research tests | — | 8 pass | `python -m pytest research/tests` |
| Packaged-browser tests | 19/20 (model blocked) | **19 pass + 1 skipped** (model test only runs in the model build) | `npm run test:browser` |
| Statement / branch coverage | 86.3% / 80.8% | **90.8% / 84.8%** | `npm test` |
| `content/index.ts` coverage | 40% / 38% | **72% / 65%** (target 80% not reached) | same |
| False alarms, stationary 13% / 30% / 40% charged (100-reel sessions) | 4.5% / 45.7% / 72.7%* | **1.4% / 4.3% / 3.4%** | [06](06_DETECTOR_VALIDATION.md) |
| Sudden-shift detection | 94.8% | 90.0% | same |
| Synthetic benchmark (rules) | 58/67, 42/48 | 58/67, 42/48 (unchanged) | `scripts/eval-benchmark.mjs` |
| Independent real-world accuracy | unverified | **still unverified** (needs real labels) | [EVALUATION.md](../research/EVALUATION.md) |
| Advisories runtime / all | 0 / 16 | **0 / 0** | `npm audit` / `npm audit --omit=dev` |
| Default build needs model download | yes (fails offline) | **no** | `npm run build` (offline) |
| Store zip | ~110 MB with model (≈7 MB zip without weights) | **110,925 B** zip, 303 KB unpacked, 0 WASM | `evidence/package-size.txt` |
| Permissions / CSP | +`offscreen`, `'wasm-unsafe-eval'` | `storage`, `alarms` (+optional `notifications`); no WASM | `evidence/manifest-summary.txt` |
| Idle-aware tracking | no | **yes** (90 s) | `tests/idle.test.js`, harness |
| Retention | fixed 90 d | **7/30/90**, default 30 (updates keep 90) | tests |
| Minimal collection mode | no | **yes** | `tests/delivery-alarm.test.js` |
| Background wake-ups with nothing pending | 1,440/day | **0** (alarm only while pending) | tests + e2e |
| Classifier cost | 120 µs/reel | 132 µs/reel (+10%, negation masking) | `evidence/bench-after.txt` |
| Live Instagram validation | partial | **blocked** (no account or host access here) | [14](14_BLOCKERS_AND_DECISIONS.md) |
| Public release | NO-GO | **NO-GO** (private alpha: GO with conditions) | [12](12_RELEASE_GATES.md) |

\*Legacy numbers re-measured on the same held-out seed as the new detector; the audit's 1.9/54.6/76.8% used a different generator and seed.

## Answers
1. **Implemented:** rules-only default build; lexicon fixes plus negation, commercial and ambiguity guards; a statistical detector gate; idle-aware watch time; exposure and sustained measurement plus measurement versioning; caption completeness; nearest-ancestor scroll binding; configurable retention; minimal collection mode; on-demand delivery alarm; reminder validation; 0-advisory toolchain on ESLint 9; SHA-pinned split CI; a frozen-dataset evaluation tool; a Python sequence-analysis pipeline; annotation, evaluation and ethics docs; docs sync; clearer popup.
2. **Resolved:** 15 issues verified, 6 partially verified (see the register).
3. **Audit findings that were wrong or outdated:** the recommended `use_dynamic_url` fix breaks the extension. Raising the minimum charged sample to 10 destroys detection power. The audit's own null-sim numbers were seed-specific (legacy re-measured at 45.7% vs 54.6%).
4. **Remaining:** real-data evaluation, live validation, detector behaviour under autocorrelation, chunked reclassification, the insight sentence and accessibility audit, JS test typing, license, name.
5. **Files changed:** `git diff --stat 33d3208..HEAD`. Key ones: `src/shared/{classifier,lexicon,patterns,measurement,settings}.ts`, `src/content/{index,idle,dom,extractor,reminder-message}.ts`, `src/background/{index,minimize,reclassify,classify}.ts`, `vite.config.ts`, `manifest.json`, `scripts/*`, `.github/*`, `research/*`.
6. **Architecture decisions:** build variants from one manifest helper; one pure measurement module; minimal mode as a write-time transform with **no schema split**; no new runtime dependencies.
7. **Regression tests added:** build-variant, classifier challenge (31), detector calibration (9), idle (6), orchestrator timeline (7), delivery alarm and minimal mode (3), reminder validation (15), metrics (7), retention, caption completeness, scroll container, the reclassification guard (mutation-checked), and pytest (8).
8. **Measured before/after:** the table above.
9. **Package:** ~110 MB → 111 KB (with model); 27 MB dist → 303 KB (without weights).
10. **Detector:** 30%-charged null false alarms 45.7% → 4.3%; 40% sad-heavy 72.7% → 3.4%.
11. **Tracking:** unattended loops capped at 90 s; spans can't go negative; feed-scroller binding fixed; orchestrator now tested end to end in jsdom.
12. **Privacy:** shorter default retention, minimal mode, honest detectability disclosure, fewer permissions.
13. **Security:** smaller attack surface, validated reminder payload, pinned CI, 0 advisories.
14. **Runtime dependencies:** 0 known advisories (`npm audit --omit=dev`, 2026-12-13).
15. **Development dependencies:** 0 advisories; policy and override documented in [08](08_SECURITY_PRIVACY_CHANGES.md).
16. **Default build without model download:** yes, verified with huggingface.co unreachable.
17. **Installable:** the packaged zip loads in Chromium 158 headless and passes the browser suite. Clean-profile install on real Chrome for Windows/macOS hasn't been done (blocked here).
18. **Historical observations:** preserved. Old rows read as measurement v1 / caption "unknown"; retention migration keeps 90 days. Bumping the lexicon to v13 relabels history once, as designed, and minimal rows are protected.
19. **Research pipeline reproducible:** yes, on synthetic data (seeded, tested). No real-data results exist.
20. **Needs real data:** classifier accuracy, dwell-threshold calibration, detector false-alarm rate on real feeds, RQ1–RQ4.
21. **Needs human annotation:** ~400 blind-labeled reels, with ≥100 double-coded.
22. **Needs live browser testing:** detection, captions, audio, idle, scroll binding and caption-completeness markers on real Instagram (two sessions minimum).
23. **Needs owner approval:** license, name, pushing and merging, the version bump to 1.2.0, the IRB/HRPP consult, and the second annotator.
24. **Release blockers:** see [12](12_RELEASE_GATES.md).
25. **Private alpha:** CONDITIONAL GO (conditions in 12).
26. **Public beta:** NO-GO.
27. **Stable release:** NO-GO.
28. **Next priority:** run the live-session protocol twice on your own account, then collect and freeze the real evaluation set.
