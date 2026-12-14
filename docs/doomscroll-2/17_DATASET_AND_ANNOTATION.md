# Dataset and annotation

## Status

There is **no human-labelled Instagram dataset**. None was created or simulated as if real.

## Tooling that exists

- In-dashboard human review (topic and tone) per reel, persisted and exported; predictions are hidden
  until the reviewer saves, to limit anchoring.
- `scripts/train-text-baseline.mjs` accepts JSON or CSV with `split` (train/dev/test) and `group`
  (e.g. creator) columns, runs leakage checks, trains and evaluates; synthetic inputs are stamped.

## Plan

1. Collection: owner and consenting alpha testers export their own reviewed rows (standard mode only).
2. Guidelines: one topic (or "none of these"), optional secondary topics, tone of the content
   (or "none" / "cannot tell"); never a judgement about the viewer.
3. Double annotation on 20%; report Cohen's kappa per dimension; adjudicate disagreements.
4. Splits grouped by creator; near-duplicate removal (similarity ≥ 0.9).
5. Size target: ≥ 2,000 reels, ≥ 50 per topic, before any trained model is compared to the rules.
6. Bias caveat: reviewed rows are self-selected corrections, so they over-represent errors; they are
   used for evaluation only after re-sampling, never as a raw training set.
7. Nothing is shared externally without explicit authorization.
