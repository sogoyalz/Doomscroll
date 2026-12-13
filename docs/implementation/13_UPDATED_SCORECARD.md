# 13 — Updated scorecard (same rubric as the audit)

| Category | Max | Audit | Now | Why it changed | Confidence |
|---|---:|---:|---:|---|---|
| Architecture | 8 | 6 | **7** | Build variants from one helper, one measurement module, minimal mode with no schema split, no new runtime deps | High |
| Code quality | 7 | 6 | **6** | Cleaner build and validation; the classifier gained more rules (documented) | High |
| Tracking reliability | 12 | 6 | **7** | Idle cap, non-negative spans, feed-scroller binding, orchestrator harness. Capped because live validation is still blocked | Low–medium |
| Security | 10 | 8 | **9** | 0 advisories, smaller surface, validated reminder payload, pinned CI. Detectability remains | High |
| Privacy | 10 | 7 | **9** | Retention choice (30-day default), minimal mode, disclosure. Pending-queue text remains | High |
| Performance | 7 | 5 | **6** | Package ~110 MB → 111 KB; no idle wake-ups. Classifier +10%; reclassification still blocks | Medium (no in-page profiling) |
| Testing | 8 | 6 | **7** | 996 + 8 + 19 e2e, simulation and timeline harnesses, a mutation-checked regression. Orchestrator below 80%; JS tests untyped | High |
| ML & classification | 8 | 3 | **4** | Reproduced false positives fixed, honest labels, evaluation tooling. **No real evaluation** | High |
| Scientific credibility | 10 | 3 | **5** | Claims corrected, frozen-evaluation and permutation infrastructure, simulation-validated detector. No points for synthetic results as findings | High |
| UX & accessibility | 5 | 3 | **3** | Clearer labels, duplicate chart removed. Insight sentence and accessibility audit not done | Medium |
| Product differentiation | 5 | 2 | **2** | No user evidence yet | Medium |
| Documentation | 3 | 2 | **3** | Synced, evidence status explicit, research docs | High |
| DevOps | 3 | 2 | **3** | Split, pinned CI with an independent model job. Not yet run on GitHub | Medium |
| Production readiness | 4 | 2 | **2** | Live gates, license and name still open | High |
| **Total** | **100** | **61** | **73** | Evaluation coverage ≈80% (tracking and UX partially evaluated); ±5 | |

Reaching 80–85 needs real evidence the code can't supply: two live sessions (+1–2 tracking), a frozen real evaluation (+2–3 ML/research), an accessibility pass with the insight text (+1 UX), and license/name decisions plus a store-ready build (+1–2 readiness).


## After sprint 2 (engineering/sprint-2, 1.3.0 candidate)

The audit's rubric is unchanged and applied category by category. A point is added only where evidence in this repository supports it. Live validation and real-data evaluation are still missing, so the categories that depend on them stay capped.

| Category | Max | Audit | Sprint 1 | Sprint 2 | Why | Confidence |
|---|---:|---:|---:|---:|---|---|
| Architecture | 8 | 6 | 7 | **7** | Chunked, resumable re-labelling and cross-session clustering history fit the existing layers; no new runtime dependencies | High |
| Code quality | 7 | 6 | 6 | **6** | Clearer validation helpers; detector and classifier rules grew again (documented) | High |
| Tracking reliability | 12 | 6 | 7 | **8** | Orchestrator 94%/89% covered by 31 timeline cases; page-close delivery is now synchronous and tested; id-less sender refused. Capped: no live validation | Low–medium |
| Security | 10 | 8 | 9 | **9** | 30-case regression suite (13 forged senders × every message, malformed input, prototype pollution); two validation gaps closed. Detectability by Instagram remains | High |
| Privacy | 10 | 7 | 9 | **9** | Minimal mode now keeps text out of the pending queue too. Aggregates kept until deletion; exports leave the extension; nothing checked on a live profile | High (static) |
| Performance | 7 | 5 | 6 | **6** | Re-labelling no longer blocks new views. But detection now reads up to 150 recent reels per reel for the clustering estimate, and the per-check cost rose ~45 → ~50 µs. Neither is profiled in a real browser | Medium |
| Testing | 8 | 6 | 7 | **7** | 1,097 unit + 19 packaged-browser + 8 research tests; mutation checks on new tests; weakened assertions restored. JS tests are still untyped and React UI is mostly uncovered | High |
| ML & classification | 8 | 3 | 4 | **4** | Truncated and soundtrack-only reads handled more honestly. **No real evaluation** | High |
| Scientific credibility | 10 | 3 | 5 | **5** | Detector corrected for clustering, and two earlier errors corrected in the docs (window 15, confidence overclaim). All detector evidence is synthetic | High |
| UX & accessibility | 5 | 3 | 3 | **4** | axe-core 0 violations, text alternatives, contradictory retention text fixed. No insight sentence; no manual screen-reader pass | Medium |
| Product differentiation | 5 | 2 | 2 | **2** | No user evidence | Medium |
| Documentation | 3 | 2 | 3 | **3** | Register, scorecard, validation write-up and manual protocol current | High |
| DevOps | 3 | 2 | 3 | **3** | Pinned split CI green on PR #11, including the experimental model build; the release package is byte-identical between the local build and GitHub's | High |
| Production readiness | 4 | 2 | 2 | **2** | Live gates, license, name and version decision open | High |
| **Total** | **100** | **61** | **73** | **75** | Evaluation coverage ≈80%; ±5 | |

**Why only +2.** Most of the sprint fixed correctness, privacy and test gaps inside categories already capped by missing real-world evidence.

The next points cannot come from code:
- Live sessions per the manual protocol: tracking +1–2.
- A frozen, independently labelled evaluation: ML +2–3, scientific credibility +1–2.
- License, name and version decisions plus a store-ready candidate: readiness +1–2.
- A manual screen-reader pass with the insight sentence: UX +1.
