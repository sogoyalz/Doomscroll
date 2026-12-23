# Evaluation harness

Status: tool only. **No real accuracy exists yet**, because there are no human labels. Everything below has run on synthetic samples only.

One scorer for every classifier, so the rules, a simple baseline and a language model are judged on the same Reels in the same way. Labels come from the [annotation workflow](ANNOTATION_WORKFLOW.md) and use the [content contract](../taxonomy-contract.md). `scripts/eval-classifier.mjs` still serves the older single-label sheets; do not mix the two.

```sh
D=~/doomscroll-data/set-1            # a dataset built with scripts/annotation.mjs
node scripts/evaluate.mjs predict $D --split dev --name rules
node scripts/evaluate.mjs score   $D rules-dev
node scripts/evaluate.mjs compare $D rules-dev other-dev
node scripts/evaluate.mjs table   $D
```

Run names include the split, because predictions are saved as `predictions-NAME-SPLIT.jsonl`.

## Adding another classifier

Write `predictions-NAME-SPLIT.jsonl` into the dataset folder. The first line describes the run, then one line per sample:

```json
{"schema":1,"run":{"engine":"…","version":"…","config":"hash of settings and weights","dataset":"SHA-256 of tasks.json","split":"dev","where":"Chrome 156, laptop model"}}
{"id":"s-…","labels":{"topic":{"status":"unknown","reason":"weak-evidence"},"tone":{…},"format":{…},"language":{…}},"ms":12.5}
```

Every sample needs exactly one line. Abstaining is written down as `unknown`; a missing line is an error, not an abstention. A wrong dataset hash or split, a repeated or unknown sample, or a label outside the contract stops the scoring.

## The learned baseline

`node scripts/predict-baseline.mjs $D --split dev` trains TF-IDF with logistic regression on the `train` split and writes predictions as run `tfidf-dev`. Any larger model must beat it, not only the rules. It has only run on made-up samples: **there is no result yet.** The pilot is excluded from every split, so this needs the development and training sets from the annotation plan.

## What the numbers mean

| Number | Meaning |
|---|---|
| Topic right | Right main topic, out of Reels that have a subject. **Abstaining counts as a miss** |
| Right when answered | Right main topic, out of Reels given a specific topic. A topic for a Reel without a subject is wrong |
| Answered | Share of all Reels given a specific topic |
| Right broad group | Counted apart. It is never added to "topic right" |
| Silent when no topic | Reels without a subject that were left unlabelled |
| Watched tone right | Of Reels labelled sad, breakup, anxious or angry, how many were |

Example: 10 Reels, 5 answered, 4 right gives 50% answered, 80% right when answered, 40% topic right. A test checks this.

Misses are split into wrong topic, group only, read but not recognized, and nothing usable to read. The last one is a capture problem, not a classifier problem.

The JSON report also has macro and micro F1, balanced accuracy, per-topic counts, confusion, secondary topics, score calibration, time, and results by language, caption state, needed signal and ambiguity.

Intervals redraw whole creators and near-copies, not single Reels, because ten Reels by one creator are not ten independent facts. Any group under 30 Reels is marked as too few.

## Rules for a fair result

- Tune on `train` and `dev`. The `test` split opens only after a freeze and with `--final "reason"`. Each use is recorded in `evaluations.json`. If a test result changes the design, collect a new test set.
- The gates in `scripts/lib/evaluation.mjs` were fixed before any real result: more topics right with the interval above zero, topic precision of at least 75% and not below the baseline, watched tone precision of at least 90%, and no language more than 10 points worse.
- A gate with under 30 Reels says "not enough data". That is not a pass.

## Limits

- Not measured here: capture, caption extraction, on-screen text, speech, reminders, memory and processor use. The report lists them so that their absence is visible. `errorRate` (word and character errors) is ready for the speech and on-screen text work but has no command yet.
- Time comes from the prediction file. `predict` runs the rules in Node, which says nothing about Chrome. Browser speed is measured by `bench-browser.mjs` and `bench-media.mjs`, both of which now record the build ID.
- An ordinary laptop has not been measured.
- Annotators see captions with names and links removed, and so do the rules here. On-screen text is not in the task files.
