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
