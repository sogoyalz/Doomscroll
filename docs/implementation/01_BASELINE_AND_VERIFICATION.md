# 01 — Baseline and final verification

Environment : Node 22.23.5, npm 10.9.9, Linux, 2 vCPU Xeon @ 2.3 GHz, Chrome for Testing 158.0.8127.107 headless. No access to Instagram, huggingface.co or the Playwright CDN, so the local Chromium was used via `DOOMSCROLL_CHROME_PATH`.

| Check | Baseline @ 33d3208 | Final @ branch HEAD |
|---|---|---|
| `git status` | clean, = origin/main | 16 local commits on `engineering/production-readiness`, not pushed |
| typecheck | pass | pass |
| lint | pass (ESLint 8) | pass (ESLint 9 flat config, 130 files, same rules) |
| unit/integration | 903 pass | **996 pass** |
| coverage stmts/branches | 86.3 / 80.8 | **90.8 / 84.8** |
| `npm run build` | **fails** (model download) | pass, 1.3 s, offline |
| `npm run package` | fails (model assets required) | pass |
| `npm run package:verify` | not runnable | pass: two builds byte-identical |
| browser e2e | 19/20 (model blocked) | 19 pass, 1 skipped (model-only) |
| `npm audit` (all / runtime) | 16 / 0 | **0 / 0** |
| pytest (research) | — | 8 pass |
| rules benchmark dev/holdout | 58/67, 42/48 | 58/67, 42/48 |
| detector simulation | (audit script) | `evidence/detector-{legacy,new}.txt` |
| full-history CPU (50k events) | 5.9 s classify | 6.6 s (`evidence/bench-after.txt`) |
| synthetic eval demo | — | `evidence/eval-synthetic-demo.txt` |

Failures before vs. after: the only pre-existing failures (build, package, model e2e) came from the mandatory model download. None remain in the default pipeline. The only new failures during the work were caught and fixed: `use_dynamic_url` (reverted), the overly strict charged-evidence rule (replaced), the minimal-mode reclassification wipe, and the retention migration gap.
