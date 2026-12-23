# Session handoff

Written 23 December 2026. Start here, then see the [tracker](TRACKER.md) for all cards and open problems, and the [current status](CURRENT_DEVELOPMENT_STATUS.md) for the honest summary.

## State

- Folder: `/Users/souravgoyal/Desktop/doomscroll-next`, branch `integration/next-build`, no uncommitted changes. The code was tested at `ef9d9b5`; later commits change only documents.
- **Nothing from today is pushed.** GitHub has `178ed7f` on this branch, and its six checks passed. `main` is untouched. Pushing, a pull request, merging and releasing each need the owner's approval.
- `dist/` is the rules build `1.9.2/rules/capture-2/bb82d857a0ff`.
- One folder per card is listed by `git worktree list`. Do not touch the original `Doomscroll` folder: it has the owner's own unsaved files.

## Done in the last sprint

| Branch | What |
|---|---|
| `fix/time-reminder-delivery` | A time or Reel limit is no longer lost after an automatic reminder or when Chrome stops the worker mid-delivery. The popup names the limit in force ([details](reminder-visibility.md)) |
| `feature/false-reminders` | Fewer false reminders when one label comes in runs ([details](reminder-reliability.md)) |
| `fix/correction-wording` | Privacy text now says that corrections count toward reminders. One test runs the whole labelling and evaluation chain on made-up data |
| `feature/hindi-topics` | Common Hindi and Hinglish topic words, word list 24 ([details](hindi-topics.md)) |
| `feature/ocr-buttons` | Experimental build: reads words on solid boxes, ignores more noise ([details](media-schedule.md#how-the-frame-is-read)) |

## Tests at `ef9d9b5`

| Check | Result |
|---|---|
| Unit tests | 1,787 of 1,787 |
| Types, lint, private-data scan, dependency advisories | Pass, 0 advisories |
| Browser, rules build, with accessibility scan | 34 passed, 3 skipped |
| Browser, experimental build, with accessibility scan | 36 passed, 1 skipped |
| Browser, E5 build, with accessibility scan | 36 passed, 1 skipped |
| Chrome 116, rules build | 32 passed, 3 skipped, 2 accessibility scans not run |
| Two separate builds | Identical |

Not run: Instagram itself, a real screen reader, an ordinary laptop, GitHub's checks on this code.

## Next tasks, no labels needed

1. Live test of the rules build, 30 Reels ([steps](release-candidate.md#live-test-30-reels)). Export settings and reminder status right after the 1-minute reminder. Owner.
2. Push, and let GitHub run its checks. Owner approves.
3. If the live test shows a missed reminder, trace it from that export: `src/background/time-reminder.ts`, `src/background/coordination.ts`, `src/content/index.ts`.
4. Speed on an ordinary laptop: `scripts/bench-browser.mjs`, `scripts/bench-media.mjs`, `scripts/bench-rapid-views.mjs`.
5. A smaller text model for the experimental build. The interface is ready: `src/model/engines/`, [how](recognition-engines.md).

More detector tuning is not on the list. About 20 variants were tried; the remaining false reminders come from wrong labels, which the detector cannot see.

## Blocked by labels

Freezing the label list (B09), any accuracy figure (B10), training (B11), choosing a language model (B12), fitting confidence (B13), replacing the engine in the normal build (B14).

When `labels-reader-1.json` is in `~/doomscroll-data/pilot-1/`:

```sh
D=~/doomscroll-data/pilot-1
node scripts/annotation.mjs validate $D/tasks.json $D/labels-reader-1.json
node scripts/annotation.mjs build $D --labels $D/labels-reader-1.json --seed 2027
```

Then follow [evaluation](research/EVALUATION_HARNESS.md). Fifty Reels from one reader test the label list and the tools; they are too few for an accuracy figure.

## Blocked by the owner

Push and pull request; the public privacy page; version number and release date; Instagram's terms; permission for real reference frames and sound (B16, B17).
