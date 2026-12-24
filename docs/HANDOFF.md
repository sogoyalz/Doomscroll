# Sprint handoff · 23 December 2026

The sprint, the retention work and `fix/invisible-characters` are merged into `integration/next-build` (`d42b44a`, pushed, pull request open). The newest work is one step further: branch `fix/hindi-spelling` in `~/Desktop/doomscroll-model`, local only. It makes 18 Hindi terms match (classifier version 27, no term added). Of 2,324 stored test captions, 2 made-up ones changed and none of the owner's.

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
