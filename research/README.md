# research/

Reproducible analysis of Doomscroll exports. Standard library only (Python 3.10+); `pytest` for tests.

```sh
python research/analyze.py --synthetic                  # demo on marked synthetic data
python research/analyze.py my-reels-export.csv --out results.json
python -m pytest research/tests
```

| Path | Contents | In Git? |
|---|---|---|
| `doomscroll_research/metrics.py` | coverage, shares, duration-weighted shares, normalized entropy (Miller–Madow), run lengths, transitions | yes |
| `doomscroll_research/permutation.py` | within-session permutation test for longest run (RQ2) | yes |
| `doomscroll_research/synthetic.py` | generator in the export schema, rows marked `SYNTHETIC-` | yes |
| `synthetic/` | synthetic labeled example for `scripts/eval-classifier.mjs` | yes |
| `raw/`, `processed/`, `results/private/` | your real exports and derived data | **no** (ignored) |

Research questions supported: RQ1 depth trend (per-position shares from `analyze.py` output), RQ2 permutation runs, RQ3 exposure vs sustained vs duration-weighted shares, RQ4 weekly entropy (run per week), RQ5 classifier validity (`scripts/eval-classifier.mjs`). **No real-data results exist yet.** Anything produced with `--synthetic` is a demonstration only. Read `docs/research/ETHICS.md` before analyzing anyone's data but your own.
