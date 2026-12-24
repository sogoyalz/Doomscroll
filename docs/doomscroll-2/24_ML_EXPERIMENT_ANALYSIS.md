# The trained-text experiment (macro-F1 0.13 vs 0.83): what it does and does not show

**Conclusion:** the experiment cannot say whether a trained model would beat the rules. It shows
only that the training pipeline runs. It should not be read as evidence that machine learning is
worse than rules. No trained classifier is shipped.

## Setup as run

| Item             | Value                                                                                   |
| ---------------- | --------------------------------------------------------------------------------------- |
| Data             | `research/synthetic/SYNTHETIC-labeled-example.json`: the developer-written benchmark captions |
| Size             | 67 training rows (benchmark dev), 48 test rows (benchmark holdout), 0 validation rows    |
| Labels           | 22 classes, single label (`goldCategory`); `goldCategory2` exists but is ignored         |
| Per class, train | 2–9 (music 9; most classes 2)                                                            |
| Per class, test  | 1–6; 7 classes have a single test row                                                    |
| Features         | Word 1–2-grams, hashtags, character 3–5-grams; TF-IDF, L2-normalised; 3,753 features     |
| Models           | Softmax logistic regression (300 epochs, rate 1, L2 1e-4), linear SVM (Pegasos), multinomial Naive Bayes |
| Hyperparameters  | Fixed defaults, untuned: there is no validation split, so temperature stays at 1         |
| Leakage checks   | Shared group, exact and near duplicate: 0                                                |

## Results (rerun this round, after the fixes below)

| Model               | Accuracy | Macro-F1 (95% bootstrap CI) | Fit on its own training rows |
| ------------------- | -------- | --------------------------- | ---------------------------- |
| Majority class      | 0.125    | 0.010 (0.004–0.023)         | —                            |
| Rules (lexicon v15) | 0.854    | 0.874 (0.713–0.941)         | — (see below)                |
| Logistic regression | 0.229    | 0.131 (0.054–0.212)         | 0.985                        |
| Linear SVM          | 0.313    | 0.235 (0.135–0.341)         | 1.000                        |
| Naive Bayes         | 0.292    | 0.196 (0.104–0.303)         | 0.970                        |

The earlier summary reported the rules at 0.827 (lexicon v14) and the SVM at 0.010. It did not
report Naive Bayes.

## Why the comparison is not meaningful

1. **Dataset size.** With 2–3 examples per class, every model memorises its training rows (fit
   0.97–1.0) and generalises poorly: classic overfitting. 3,753 features for 67 rows makes this
   certain.
2. **Per-class counts.** Macro-F1 averages 22 classes, seven of which have one test row. One
   caption flips a class's F1 between 0 and 1, which is why the confidence intervals are wide.
3. **The rules are not independent of the test set.** The lexicon was developed by the person who
   wrote these benchmark captions, and was tuned against the dev set's failures. The rules
   therefore had, in effect, far more "training" than 67 rows, from the same author and style.
4. **Label semantics.** The gold label follows the rules' own convention: a charged tone wins over
   a topic, and a love song is music. A model must learn that convention from 2–3 examples. The
   rules have it built in.
5. **No tuning.** Regularisation, epochs and feature set were never selected on held-out data.
6. **Single label.** Reels often carry a topic and a tone. Forcing one gold label penalises a
   model that ranks the other one first.
7. **A bug.** The SVM's bias took Pegasos' unregularised 1/(λt) step (1,000 at t = 1). Nothing
   undid it, so the class updated first won every prediction. Its 0.010 was the majority-class
   floor, not a measurement. Fixed this round, with a regression test and a mutation check.

## Infrastructure changes (this round)

- The SVM bias fix.
- A majority-class floor is reported for every run.
- Per-class train and test support is reported, with a note when any class has fewer than 20
  training rows ("no comparison with the rules is meaningful until they do").
- Fit on the training rows is reported, so memorisation is visible.

## What a fair experiment needs

- At least 2,000 human-labelled, deduplicated Reels (17_DATASET_AND_ANNOTATION.md).
- Creator-grouped train, validation and test splits.
- A test set never used to edit the lexicon.
- Multi-label gold (topic and tone separately).
- Hyperparameters chosen on validation only.
- Per-class support of at least 20.
- A comparison on the same frozen test rows, with paired bootstrap intervals.

Until such data exists, the trained model stays research-only.
