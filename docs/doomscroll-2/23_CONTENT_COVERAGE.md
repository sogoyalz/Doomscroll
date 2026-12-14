# Content understanding: extraction coverage vs classification coverage

**No real-feed proportions are claimed.** This repository holds no real Instagram history, and
none was collected for this report. Every figure below comes from the two developer-written
benchmark files. They show how the measurement works and how the current rules behave on known
cases. They do not show how often real Reels lack captions.

## The distinction

- **Extraction:** what the Reel offered. Possible gaps: no caption, a caption cut off at "… more",
  no subject hashtags, no audio title, an emoji-only caption, or a script the lexicon has no words
  for.
- **Classification:** what was recognised from what was offered. The outcome is classified,
  abstained (topic not recognized, not enough evidence, mixed signals) or wrongly named.

A better explanation of an abstention is not better recognition. Only the second half changes
when the classifier improves.

## Tool

`node scripts/coverage-report.mjs <export.csv | benchmark.json>` runs locally on a file the
person already has, and nothing is uploaded.
- It recomputes statuses with the current rules from the exported caption, hashtags and audio.
- It scores the label the extension stores, which is `classify()`, not the secondary tone.
- It judges "sufficient input" from the input alone: a complete caption with words, or at least
  one subject hashtag, in a supported script.
- It measures misclassification only against labels a person gave: the review columns of an
  export, or a benchmark's gold labels.
- If an export came from the experimental model build, it reports where the rules and the model
  disagree.

## Benchmark results (lexicon v15, rules build)

| Measure                                  | Dev (67)    | Holdout (48) |
| ---------------------------------------- | ----------- | ------------ |
| No caption                               | 0           | 0            |
| Caption cut off                          | 3 (4.5%)    | 3 (6.3%)     |
| No subject hashtags                      | 31 (46.3%)  | 24 (50.0%)   |
| No audio title                           | 58 (86.6%)  | 42 (87.5%)   |
| Emoji-only caption                       | 1           | 1            |
| Unsupported script                       | 0           | 0            |
| Sufficient input                         | 63 (94.0%)  | 44 (91.7%)   |
| Classified, of sufficient input          | 53/63 (84.1%) | 37/44 (84.1%) |
| Weak evidence (low confidence or mixed)  | 1           | 0            |
| Not right vs gold                        | 9 (13.4%)   | 7 (14.6%)    |
| … of which abstained                     | 6           | 6            |
| … of which named the wrong label         | 3           | 1            |

These agree with `scripts/eval-benchmark.mjs` (rules accuracy 0.866 dev, 0.854 holdout).

On this data, failures are mostly abstentions on readable English: 6 of 7 on holdout. Examples:
- "Making lentil soup in one pot #mealprep"
- "A backhand down the line to win the set #tennis"
- "A stressful week waiting for the test results"

That is a vocabulary limit of the lexicon, not missing input. The fix is not more status messages.

Things not measurable from these files:
- **Rules vs model disagreement:** the benchmark files carry no model output. The experimental
  build's accuracy on the same files is 0.91 dev and 0.938 holdout (eval-benchmark).
- **Hindi and Hinglish shares:** the benchmark files are effectively all Latin script. Two
  romanised Hindi captions are not flagged as Hinglish by `looksHinglish` because they contain
  only one marker word. See 26.

## What a real measurement needs

1. Export history (Settings → Export reels CSV) after a week of normal use.
2. Run the coverage report on the export. This gives real extraction proportions for this person's
   feed.
3. Review 100–200 Reels in the review card. The card stays blind: the prediction is hidden until
   saved. Rerun to get misclassification against the person's own labels.
4. Report per-person results with their sample sizes. Do not pool other people's content without
   consent.
