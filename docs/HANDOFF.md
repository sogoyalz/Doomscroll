# Session handoff

Written 23 December 2026. Start here, then see the [tracker](TRACKER.md) for all 20 cards.

## State

- Folder: `/Users/souravgoyal/Desktop/doomscroll-next`, branch `integration/next-build`, no uncommitted changes. The last commit is the one that adds this file; the code was tested at `50297e9`.
- **Nothing from this session is pushed.** GitHub still has `178ed7f` on this branch. `main` is untouched. Pushing, a pull request, merging and releasing each need the owner's approval.
- `dist/` is the rules build `1.9.2/rules/capture-2/23735cd6f974`.
- One folder per card is listed by `git worktree list`; none of them has unsaved work. Do not touch the original `Doomscroll` folder: it has the owner's own unsaved files.

## Done this session

| Commit | What |
|---|---|
| `a6b7c34` | Reel limit no longer counts Reels from before a pause. A break is accepted from a reminder left open for a long time. Two reminders reporting together keep both statuses. Unknown exports are refused. Deleting history removes the last test marker |
| `a7e2d5a` | Exports guarded against two more kinds of spreadsheet formula. The package check refuses four more ways to use the network |
| `0450f3b` | Popup no longer says reminders are off while a Reel limit is on. Readable small print. Day chart described to screen readers |
| `f2c2556` | Older labelling page offers all 22 topics (10 were missing). `audit-live.mjs` expected classifier 21; it now reads the current version |
| `feature/ocr-frame-choice` | Experimental build: keeps the frame most likely to show words ([results](media-schedule.md#which-frame-is-read)) |
| `ad0d521` and later | Browser tests start reliably on Chrome 116 |

Every behaviour fix has a test that failed before it, except the version fix in `audit-live.mjs`, which has none and was not run.

## Tests

| Check | Result |
|---|---|
| Unit tests | 1,744 of 1,744 |
| Types, lint, private-data scan, dependency advisories | Pass, 0 advisories |
| Browser tests, rules build, with accessibility scan | 33 passed, 2 skipped (experimental build only) |
| Browser tests, experimental build, with accessibility scan | 35 passed |
| Chrome 116, rules build | 31 passed, 2 skipped, 2 accessibility scans not run |
| Two separate builds | Identical |

One notification test failed now and then on Chrome 116. The cause was the test's own first page load, not the extension. After the fix it passed 32 of 32 repeats.

Not run: Instagram itself, a real screen reader, an ordinary laptop, GitHub's checks. The detector simulations were not repeated because detection did not change.

## Known problems

1. The 1-minute reminder the owner missed on Instagram is [not confirmed as fixed](reminder-visibility.md).
2. The public privacy page is from 24 November and does not match this build.
3. `tools/annotate.html`: **Back** drops choices not yet saved on the current sample.

## Next tasks, no labels needed

1. Keep unsaved choices when going back in `tools/annotate.html`; run `scripts/audit-live.mjs` on a made-up export. Small.
2. One interface for recognition engines, so another model can be added without touching tracking, storage or reminders. `src/model/inference.ts`, `src/model/index.ts`, `src/background/model.ts`, `src/shared/content-contract.ts`. Then an E5 adapter in the experimental build only, off by default. `scripts/lib/encoder.mjs` has the offline version.
3. Reading words: drop Instagram's own button text, and measure reading on drawn English and Hindi frames. `src/model/recognize.ts`, `scripts/bench-frames.mjs`.
4. Hindi and Hinglish spelling: compare folding rules on made-up pairs, English collisions included. `src/shared/text-normalize.ts`, `scripts/fold-collisions.mjs`.
5. Picture recognition as an offline script on drawn or openly licensed pictures, after checking licences. `scripts/bench-vision.mjs`. Nothing in the extension.
6. Fresh detector simulations with seeds written down first. `scripts/reminder-tradeoff.mjs`, `scripts/simulate-detector.mjs`.

## Blocked by labels

Freezing the label list (B09), any accuracy figure (B10), training (B11), choosing a language model (B12), fitting confidence (B13), replacing the engine in the normal build (B14).

When `labels-reader-1.json` is in `~/doomscroll-data/pilot-1/`:

```sh
D=~/doomscroll-data/pilot-1
node scripts/annotation.mjs validate $D/tasks.json $D/labels-reader-1.json
node scripts/annotation.mjs build $D --labels $D/labels-reader-1.json --seed 2027
```

Then follow [evaluation](research/EVALUATION_HARNESS.md). Fifty Reels from one reader test the label list and the tools; they are too few for an accuracy figure.

## Blocked by the owner or a live test

Push and pull request; the 30-Reel live test; the public privacy page; version number and release date; Instagram's terms; permission for real reference frames and sound (B16, B17).
