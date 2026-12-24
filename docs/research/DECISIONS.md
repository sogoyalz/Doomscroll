# Combining rules and a model (B13)

Status: tool only. **No real result exists**, because no human-labelled Reels exist yet.

A rule strength and a model share are different numbers, and neither is a probability. `scripts/decide.mjs` uses them only to look up how often such an answer was right on human-labelled development Reels.

```sh
node scripts/decide.mjs fit   $D rules e5 --name fused            # uses predictions-rules-dev and predictions-e5-dev
node scripts/evaluate.mjs compare $D rules-dev fused-dev
node scripts/decide.mjs apply $D rules e5 --name fused --split test   # locked, only after the dataset is frozen
```

Make the model run with `--accept 0`, so weak answers are judged here and not hidden earlier.

## How it decides

Each axis (topic, tone) is in one situation: both agree, they conflict, or only one answers. For each situation:

| Evidence on dev Reels | Result |
|---|---|
| At least 30 labelled cases, and right often enough at this score | That answer, with its measured chance of being right |
| At least 30 cases, but not right often enough | Silence, or the broad group when two topics share one |
| Fewer than 30 cases | The rule answer stays as it is today, marked uncalibrated. A model answer alone is not used |

"Often enough" is 75%, and 90% for sad, breakup, anxious and angry, because those can cause a reminder. These are the release gates, fixed before any result. So a model may overrule a rule, but only in a situation where labelled Reels show it is right.

`--policy` gives the simpler choices to compare with: `rules-first`, `model-only`, `agreement`.

## Kept honest

- Dev results come from judging each Reel without its own creator and near-copies.
- The final decision is locked in `decision-NAME.json`. On the test split it is refused if the rules, the model, the dataset or the thresholds changed.
- `calibrated: true` appears only on answers backed by at least 30 labelled cases.

## Limits

- One text model at a time. Image text, speech and images are not combined, because nothing shows yet that they help.
- One curve per situation, not per topic or language: that needs far more labels.
- With 50 pilot Reels almost every situation has under 30 cases, so the result would be the rules unchanged. That is intended.
