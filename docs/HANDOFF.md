# Sprint handoff · 24 December 2026

Everything up to `38285d2` is in `integration/next-build` (pushed, pull request open, all checks passed). The owner's signed-in check passed on that build on 24 December 2026. What is left before a release is the owner's: privacy page, store page, version and date.

`integration/final-candidate` (local, not pushed) adds four branches to that: `fix/caption-extraction`, `fix/test-isolation`, `research/partial-text-recognition` and `engineering/final-release-validation`. Only the first changes the extension.

The original Desktop/Doomscroll folder has separate owner edits, and `dist/` in `doomscroll-next` and in `doomscroll-model` are builds the owner tested. Leave all three untouched. The [release candidate](release-candidate.md) identifies the tested ZIP and its checks.

| Work | Integrated local tip |
|---|---|
| release/limits-first | 48df201 |
| feature/daily-limit | 28df931 |
| engineering/reliability-hardening | 7f47c1b |
| engineering/performance-optimization | ff1f730 |
| research/annotation-and-evaluation | 1616c39 |
| research/semantic-recognition-lab | 9998ad4 |
| research/multilingual-recognition | a251a07 |
| research/visual-intelligence | 3fc3841 |
| engineering/retention-performance | dd10455 |

## Next checks

1. The [signed-in check](release-candidate.md#signed-in-check-by-the-owner) passed. If a reminder is ever missed, copy the reminder report immediately: the original incident remains unexplained.
2. Once the pilot is labelled, run the command below from this worktree. Use the 50 examples to improve the taxonomy and tooling. Reserve new creator-separated examples for independent evaluation.
3. Keep the [recognition lab](research/RECOGNITION_LAB.md), [multilingual experiments](research/MULTILINGUAL.md) and [visual experiments](research/VISUAL.md) outside production. An ordinary laptop and a real screen reader still need checks. The [tracker](TRACKER.md) lists open work.

```sh
node scripts/evaluate-pilot.mjs ~/doomscroll-data/pilot-1 --labels ~/Downloads/labels-reader-1.json
```

Publishing, any change to the live store listing and external data collection require owner approval. Update the public privacy text together with any release.
