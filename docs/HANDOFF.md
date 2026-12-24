# Sprint handoff · 23 December 2026

Work in `~/Desktop/doomscroll-sprint` on `integration/sprint-2026-12-23`. The original Desktop/Doomscroll folder has separate owner edits. Leave it untouched. No push, main merge or publication was made for this sprint.

The [release candidate](release-candidate.md) identifies the tested ZIP, permissions and verification results. The last change to shipped source is `8043123`. The integrated checkpoint with the inherited-settings test and model recovery experiment is `dac2170`.

| Work | Integrated local tip |
|---|---|
| release/limits-first | 48df201 |
| feature/daily-limit | 28df931 |
| engineering/reliability-hardening | 7f47c1b |
| engineering/performance-optimization | ff1f730 |
| research/annotation-and-evaluation | 1616c39 |
| research/semantic-recognition-lab | 9998ad4 |
| research/multilingual-recognition | 692e29d |
| research/visual-intelligence | 9e0b0dc |

## Next checks

1. In a separate Chrome profile load `dist/` from this worktree and follow the [signed-in 30-Reel check](release-candidate.md#live-test-30-reels). If the one-minute reminder is missed, copy the reminder report immediately. The original incident remains unexplained.
2. Once the pilot is labelled, run the command below from this worktree. Use the 50 examples to improve the taxonomy and tooling. Reserve new creator-separated examples for independent evaluation.
3. Keep the [recognition lab](research/RECOGNITION_LAB.md), [multilingual experiments](research/MULTILINGUAL.md) and [visual experiments](../research/visual/README.md) outside production. An ordinary laptop and a real screen reader still need checks. The [tracker](TRACKER.md) lists open work.

```sh
node scripts/evaluate-pilot.mjs ~/doomscroll-data/pilot-1 --labels ~/Downloads/labels-reader-1.json
```

Publishing, any change to the live store listing and external data collection require owner approval. Update the public privacy text together with any release.
