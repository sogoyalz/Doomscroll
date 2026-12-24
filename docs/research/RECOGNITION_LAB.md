# Recognition lab

## Rules set before measuring (23 December 2026)

The captions, their split and this section were committed before any classifier read them.

**Data.** 1,200 captions written for this lab: 40 for each of 27 topics, 60 with a clear subject outside those topics (`other`), 60 with no subject. English, Hindi and Hinglish. The label is **the topic the author meant while writing a made-up sentence. It is not a human annotation of a Reel.** The author did not look up the word lists while writing. The overlap is measured below.

**Split.** Half `dev`, half `heldout`, drawn by a seeded hash inside every topic and language (`research/lab/captions/split.json`).

1. All choices use `dev` only: 5 folds, 3 repeats, the same folds for every candidate. Settings of a candidate are chosen inside its training folds.
2. `heldout` is opened at the end, once for all candidates, trained on the whole of `dev`. Every opening is recorded in `research/lab/results/heldout-openings.json`.
3. Main number: topic right, out of captions that have one. Always shown with: right when answered, share answered, macro F1, and a 95% interval that redraws whole groups.
4. Knowing when to stay silent: area under the risk–coverage curve, AUROC of in-scope against out-of-scope, and share answered at 75% right. The threshold comes from the training folds, so the share right that is actually reached is shown too. The best score is the one with the lowest area on `dev`.
5. Rules against model: the policy to test first on real labels has the most topics right on `dev` among those that are at least 75% right when they answer, and not less right than today's policy on the repository's older fixtures. If none is, there is no recommendation.

**What none of this can show:** accuracy on real Reels. One author wrote the training and the test sentences, so learned candidates look better here than they will on real captions.
