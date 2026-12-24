# Sprint handoff · 23 December 2026

The sprint and the retention work are merged into `integration/next-build` (pushed, pull request open). The newest work is one step further: branch `fix/invisible-characters` in `~/Desktop/doomscroll-model`, local only. It holds, on top of `dff79db`:

- `fix/small-model-source`: the E5 Mini test build is made from the original MIT files with one command. Every number it gives is unchanged.
- Words with invisible characters are read (classifier version 26, word lists unchanged).
- The last multilingual and visual research results.

The original Desktop/Doomscroll folder has separate owner edits, and `dist/` in `doomscroll-next` is the owner's earlier tested build. Leave both untouched. The [release candidate](release-candidate.md) identifies the tested ZIP and its checks.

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

1. In a separate Chrome profile load `dist/` from this worktree and follow the [signed-in 30-Reel check](release-candidate.md#live-test-30-reels). If the one-minute reminder is missed, copy the reminder report immediately. The original incident remains unexplained.
2. Once the pilot is labelled, run the command below from this worktree. Use the 50 examples to improve the taxonomy and tooling. Reserve new creator-separated examples for independent evaluation.
3. Keep the [recognition lab](research/RECOGNITION_LAB.md), [multilingual experiments](research/MULTILINGUAL.md) and [visual experiments](research/VISUAL.md) outside production. An ordinary laptop and a real screen reader still need checks. The [tracker](TRACKER.md) lists open work.

```sh
node scripts/evaluate-pilot.mjs ~/doomscroll-data/pilot-1 --labels ~/Downloads/labels-reader-1.json
```

Publishing, any change to the live store listing and external data collection require owner approval. Update the public privacy text together with any release.
