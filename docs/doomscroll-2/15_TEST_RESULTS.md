# Test results

| Check                                     | Baseline (c417a4e)            | Now                               |
| ----------------------------------------- | ----------------------------- | --------------------------------- |
| `npm run typecheck`                       | pass                          | pass                              |
| `npm run lint`                            | pass                          | pass                              |
| Unit (`npm test`)                         | 1120/1120, 53 files           | **1187/1187, 57 files**           |
| Coverage stmts / branches / funcs / lines | 83.41 / 77.73 / 76.31 / 84.31 | 83.25 / 76.25 / 76.16 / 84.04     |
| Packaged browser tests, rules build       | 19 passed, 1 skipped          | 20 passed, 1 skipped (model-only) |
| Packaged browser tests, model build       | 20 passed                     | 21 passed                         |
| `npm audit` (prod / all)                  | 0 / 0                         | 0 / 0                             |
| Python research tests                     | 8 passed                      | 8 passed                          |
| eval-benchmark (synthetic dev)            | rules 0.866, model 0.91       | identical output                  |
| Sensitive-data check                      | —                             | passed                            |

## New tests

tests/analysis.test.js (status semantics, v2 topics, detector invariance, pets regression, coverage
budget), tests/similarity.test.js, tests/linear-model.test.js (incl. trainer leakage exit code),
tests/notification-health.test.js, plus additions to reclassify, background-router,
background-intervene, pipeline, content-intervene, time-reminder-worker and e2e
(page reminder test via storage; desktop scenarios now choose the desktop channel explicitly).

## Changed assertions (none weakened)

- Pattern notify on page: tests that expected `shown: false` for notify now expect a non-modal
  notice and `shown: true`; desktop behaviour is tested under an explicit desktop channel.
- "no text ×1" → "not classified ×1" (dashboard wording).
- Reclassify: `changed` still counts label changes only; analysis refreshes are asserted separately.

## Mutation checks (each change applied alone, suite run, change reverted)

| Mutation                                          | Caught        |
| ------------------------------------------------- | ------------- |
| Remove window-count notify rung                   | yes (2 tests) |
| Page notify reports not shown                     | yes (1)       |
| Allow neutral v2 result to replace a legacy label | yes (1)       |
| Report unmatched text as classified               | yes (2)       |
| Skip analysis backfill in reclassify              | yes (2)       |
| Ignore coverage re-scoring budget                 | yes (1)       |
| Report desktop acceptance as rendered             | yes (1)       |
| Remove decision de-duplication                    | yes (1)       |
