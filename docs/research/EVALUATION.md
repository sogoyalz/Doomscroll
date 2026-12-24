# Classifier evaluation protocol

## What exists today
| Dataset | Nature | Use | Status |
|---|---|---|---|
| `tests/fixtures/model/benchmark-{dev,holdout}.json` (67 + 48) | **Author-written synthetic** captions | Development / regression only | Rules: dev 58/67, holdout 42/48 (87.5%, 95% CI 75.3–94.1%). The holdout was created alongside lexicon edits, so it is **not independent** |
| `tests/classifier-challenge.test.js` (31 cases) | Hand-written failure cases | Regression only, tuned against | Never report as accuracy |
| Real, blind-labeled reels | — | Independent evaluation | **Not collected** (needs the owner's own exports, plus a second annotator) |

**No real-world accuracy figure exists.** Earlier "88% on 701 reels" wording isn't supported by any artifact in this repository and must not be used.

## Procedure for a real evaluation
1. Export reels from your **own** browser (Settings → Export reels). Keep it out of Git (`*.csv` is ignored).
2. Have a coordinator select ~400 rows stratified by predicted class so rare charged classes have support. Keep a separate simple random sample of ≥150 to estimate natural prevalence and report it separately. `scripts/pick-to-label.mjs` picks partly by classifier, so only its random part may be used for a test set.
3. Assign about 30% to `dev` and 70% to `test`, grouping duplicate Reels together. For each selected CSV use `node scripts/eval-classifier.mjs prepare selected.csv --split test > research/raw/blind-test.json` (use `--split dev` for the development set). The JSON includes the stable event ID and classifier inputs without labels, predicted class or explicit creator column. Caption and audio text can still identify people. Annotate locally with the guidelines, keep both sets out of Git and have a second blind annotator label ≥100 test rows. Merge the labeled JSON arrays into one dataset before freezing.
4. `node scripts/eval-classifier.mjs freeze data.csv --guideline 1.0` **before** anyone looks at classifier errors on `test`.
5. Tune only on `dev`. Then `node scripts/eval-classifier.mjs evaluate data.csv --json report.json`.
6. Report: accuracy, balanced accuracy, macro/micro/weighted F1 (bootstrap CI), per-class P/R/F1 with support, confusion matrix, coverage and abstention, charged precision/recall/FPR/FNR (Wilson CI), κ, and all baselines.
7. If any lexicon change is made after seeing `test` errors, relabel that set as `dev` and collect a new test set.

## Acceptance bar for changing the production classifier
A replacement (e.g. TF-IDF + logistic regression, or the experimental NLI model) must beat the rules on the frozen test set in **macro-F1 and charged precision**, with non-overlapping or clearly separated CIs. It must also keep charged recall within 5 points, run under 50 ms p95 per reel in the worker, add under 2 MB to the store package, and need no network. Nothing meets this today because no frozen real test set exists.


## Incomplete captions (1.3.0, lexicon v14)
The extractor records whether a caption was complete, truncated ("… more" visible) or missing. Since v14 the classifier uses it.

**Truncated captions.** An emotional label from the visible first line needs corroborating evidence: a curated hashtag, a phrase, or two terms. That is the same bar as for ambiguous or commercial captions. Without it, the reel takes a visible topic or is left **unclassified**. It is not called neutral, because nothing is known about the hidden text. The below-floor rescue never applies.

**Confidence.** It is reduced (×0.75 for truncated; capped at 0.4 when only the soundtrack title matched). Confidence is shown in review and in exports, but **pattern detection does not read it**. Only the category matters there, so the corroboration rule above is what changes detection. Unclassified reels leave the share's denominator and do not break streaks, as unreadable reels always have.

**No completeness field** (history before 1.2.0): classified as before.

Preserve the `captionCompleteness` field. The JSON report gives separate counts, coverage and label metrics for complete, truncated, missing and unknown rows with support. Real-world effects still require independent labels.
