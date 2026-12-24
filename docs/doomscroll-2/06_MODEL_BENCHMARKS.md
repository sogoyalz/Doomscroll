# Model benchmarks

All numbers are on **synthetic or developer-written** examples. None is evidence of real-world accuracy.

## Existing benchmark (`scripts/eval-benchmark.mjs`, dev split, 67 examples)

| Engine          | Accuracy | Before this work              |
| --------------- | -------- | ----------------------------- |
| Rules           | 0.866    | 0.866 (output byte-identical) |
| NLI model build | 0.91     | 0.91                          |

## Trainer pipeline check (`scripts/train-text-baseline.mjs`, synthetic, 67 train / 48 test, 22 labels)

| Engine               | Macro-F1 (95% bootstrap CI) | ECE   | Brier |
| -------------------- | --------------------------- | ----- | ----- |
| Rules                | 0.827 (0.671–0.922)         | —     | —     |
| Logistic regression  | 0.131 (0.054–0.212)         | 0.055 | 0.885 |
| Linear SVM (Pegasos) | 0.010                       | —     | —     |

Leakage checks (shared group, exact and near duplicate) report 0; the trainer exits with code 2 on
leakage unless `--allow-leakage`. The results show the pipeline runs end to end; ~3 examples per
class cannot train anything. Required before shipping any trained model: ≥ 2,000 human-labelled,
deduplicated reels with creator-grouped splits (17_DATASET_AND_ANNOTATION.md).

## Runtime cost (Node, 3000 synthetic captions)

| Function                                                 | µs/reel |
| -------------------------------------------------------- | ------- |
| classify, before                                         | 133     |
| classify, after (larger lexicon, independent tone/topic) | 194     |
| detectScript                                             | 1.1     |
