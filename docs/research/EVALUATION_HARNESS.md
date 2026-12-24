# Evaluation harness

Status: tool only. **No real accuracy exists yet**, because there are no human labels. Everything below has run on made-up samples only.

One scorer for every classifier, so the rules, a simple baseline and a language model are judged on the same Reels in the same way. Labels come from the [annotation workflow](ANNOTATION_WORKFLOW.md) and use the [content contract](../taxonomy-contract.md). `scripts/eval-classifier.mjs` still serves the older single-label sheets; do not mix the two.

## The pilot: one command

```sh
node scripts/evaluate-pilot.mjs ~/doomscroll-data/pilot-1 --labels ~/Downloads/labels-reader-1.json
```

It works with 0, some or all labels, from any folder. It checks the labels, names problems by sample number, and runs:

| Name | What | Needs |
|---|---|---|
| `rules` | Today's word lists | Nothing |
| `most-common` | Always the most common label: the floor | Labels |
| `tfidf` | Word statistics with logistic regression | 30 labels, and 2 labels with 5 Reels each |
| `deberta`, `e5-small`, `e5-mini` | The three models of the test builds, with their own thresholds | Their files in `public/models` or `.dev/model-cache`, or `--models FOLDER` |
| `e5-described` | E5 Small with four sentences per topic, averaged: the best [lab](RECOGNITION_LAB.md) candidate that needs no labels. It almost always names a topic | The files of `e5-small` |
| any other name | `DIR/predictions/NAME.jsonl`, in the format below, with split `dev` | One line per labelled Reel |

`most-common` and `tfidf` learn from the pilot itself in five parts. Linked Reels (one creator, near-copies) are never in two parts, so no Reel is judged by a model that saw its creator. What cannot run is listed with the reason.

The result is `pilot-report.md` and `pilot-report.json` in the same private folder. Every score is given for the 6 broad groups and for the 28 topics. A group answer from the reader counts only at group level; "I can't tell" counts at neither; an open question is never a mistake.

**The pilot is a development set, not a test.** The command registers its Reels as development only, and refuses a folder that has a test split. Calibration is marked unusable under 100 scored answers.

## A dataset with splits

```sh
D=~/doomscroll-data/set-1            # a dataset built with scripts/annotation.mjs
node scripts/evaluate.mjs predict $D --split dev --name rules
node scripts/predict-baseline.mjs $D --split dev          # TF-IDF, trained on the train split
node scripts/evaluate.mjs score   $D rules-dev
node scripts/evaluate.mjs compare $D rules-dev other-dev
node scripts/evaluate.mjs table   $D
```

Run names include the split, because predictions are saved as `predictions-NAME-SPLIT.jsonl`. Any larger model must beat `tfidf-dev`, not only the rules.

## Adding another classifier

Write `predictions-NAME-SPLIT.jsonl` into the dataset folder, or `predictions/NAME.jsonl` for the pilot. The first line describes the run, then one line per sample:

```json
{"schema":1,"run":{"engine":"…","version":"…","config":"hash of settings and weights","dataset":"SHA-256 of tasks.json","split":"dev","where":"Chrome 156, laptop model"}}
{"id":"s-…","labels":{"topic":{"status":"unknown","reason":"weak-evidence"},"tone":{…},"format":{…},"language":{…}},"best":{"group":"living","topic":"food","score":0.41},"ms":12.5}
```

Every sample needs exactly one line. Abstaining is written down as `unknown`; a missing line is an error, not an abstention. A wrong dataset hash or split, a repeated or unknown sample, or a label outside the contract stops the scoring.

`best` is optional: the answer the classifier would give if it could not stay silent. It is used only for the trade-off between answering and being right, and for calibration. `topic` may be null when only the group is known.

## What the numbers mean

| Number | Meaning |
|---|---|
| Topic right ("right of all") | Right main topic, out of Reels that have a subject. **Abstaining counts as a miss** |
| Right when answered | Right main topic, out of Reels given a specific topic. A topic for a Reel without a subject is wrong |
| Answered | Share of all Reels given a specific topic |
| Right broad group | Counted apart. It is never added to "topic right" |
| Silent when no topic | Reels without a subject that were left unlabelled |
| Watched tone right | Of Reels labelled sad, breakup, anxious or angry, how many were |
| Paired test | Exact McNemar on Reels where only one of two classifiers was right. Silence on a Reel without a subject is right |

Example: 10 Reels, 5 answered, 4 right gives 50% answered, 80% right when answered, 40% topic right. A test checks this.

Misses are split into wrong topic, group only, read but not recognized, and nothing usable to read. The last one is a capture problem, not a classifier problem.

The JSON report also has macro and micro F1, balanced accuracy, counts per topic and group, confusion, secondary topics, calibration, time, and results by language, caption state, needed signal and ambiguity.

Intervals of F1 and of differences redraw whole creators and near-copies, not single Reels, because ten Reels by one creator are not ten independent facts. The pilot report uses Wilson intervals for shares, which assume independent Reels. Any group under 30 Reels is marked as too few.

## Rules for a fair result

- Tune on `train` and `dev`. The `test` split opens only after a freeze and with `--final "reason"`. Each use is recorded in `evaluations.json`. If a test result changes the design, collect a new test set.
- The gates in `scripts/lib/evaluation.mjs` were fixed before any real result: more topics right with the interval above zero, topic precision of at least 75% and not below the baseline, watched tone precision of at least 90%, and no language more than 10 points worse.
- A gate with under 30 Reels says "not enough data". That is not a pass.

## Limits

- Not measured here: capture, caption extraction, on-screen text, speech, reminders, memory and processor use. The report lists them so that their absence is visible. `errorRate` (word and character errors) is ready for the speech and on-screen text work but has no command yet.
- Time comes from the prediction file. These scripts run in Node, which says nothing about Chrome. Browser speed is measured by `bench-browser.mjs` and `bench-media.mjs`, both of which now record the build ID.
- An ordinary laptop has not been measured.
- Annotators see captions with names and links removed, and so do the classifiers here. On-screen text is not in the task files.
