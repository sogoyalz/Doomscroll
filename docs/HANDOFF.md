# Session handoff

Written 23 December 2026. Start here, then see the [tracker](TRACKER.md) for all cards and open problems, and the [strategic assessment](DOOMSCROLL_FINAL_STRATEGIC_ASSESSMENT.md) for the honest summary and the next steps. The task list below is older than that assessment.

## State

- Folder: `/Users/souravgoyal/Desktop/doomscroll-next`, branch `integration/next-build`, no uncommitted changes. The last code changes are `fix/tougher-practice` and `feature/small-text-model`.
- The branch is on GitHub with an open pull request to `main`; its checks are shown there. `main` is untouched. Merging and releasing each need the owner's approval.
- `dist/` there is the older rules build the owner tested, `1.9.2/rules/capture-2/3a4d5be1f091`.
- One folder per card is listed by `git worktree list`. Do not touch the original `Doomscroll` folder: it has the owner's own unsaved files.

## Done in the last sprint

| Branch | What |
|---|---|
| `fix/time-reminder-delivery` | A time or Reel limit is no longer lost after an automatic reminder or when Chrome stops the worker mid-delivery. The popup names the limit in force ([details](reminder-visibility.md)) |
| `feature/false-reminders` | Fewer false reminders when one label comes in runs ([details](reminder-reliability.md)) |
| `fix/correction-wording` | Privacy text now says that corrections count toward reminders. One test runs the whole labelling and evaluation chain on made-up data |
| `feature/hindi-topics` | Common Hindi and Hinglish topic words, word list 24 ([details](hindi-topics.md)) |
| `feature/ocr-buttons` | Experimental build: reads words on solid boxes, ignores more noise ([details](media-schedule.md#how-the-frame-is-read)) |
| `fix/limits-spacing` | With both limits set, the time reminder waits one minute after the Reel reminder, not ten. Found by a [rehearsal](release-candidate.md#rehearsal-on-a-made-up-page) |
| `fix/update-notice` | People who update from a version before 1.9.2 see once what is newly saved; tracking waits for their choice |
| `fix/duplicate-evidence` | A Reel watched again counts once as reminder evidence. Counting similar wording once was tried and refused ([results](reminder-reliability.md#update-23-december-2026-the-same-reel-and-similar-wording)) |
| `feature/student-topics` | Words for admissions, jobs, coding and film edits, word list 25; one everyday Hindi word names nothing alone. Almost no change on real Reels ([results](student-topics.md)) |
| `feature/honest-reminder-status` | Says when the personalized reminder may never start, and suggests a limit ([details](reminder-visibility.md#whether-the-personalized-reminder-can-start)). When it fires is unchanged |
| `release/limits-first` | Limits first in every text; the personalized reminder marked experimental; refreshed [release page](release-candidate.md) and screenshots; tests for three faults that went unnoticed |
| `feature/simple-settings` | Shorter Settings: three groups, each reminder in one place ([what moved](simple-settings.md)) |
| `chore/cleanup` | Old reports [archived](archive/README.md), developer tools updated, two research scripts repaired. The extension itself is unchanged |
| `fix/tougher-practice` | Watch time no longer includes time the computer was asleep. Nine [harder situations](release-candidate.md#harder-situations) tried |
| `feature/lighter-speech` | Test builds only: English speech about 44% faster with the same answers. Smaller speech models tried and refused ([results](research/SMALL_SPEECH_MODEL.md)) |
| `feature/small-text-model` | Test builds only: a smaller E5 that answers the same with half the memory ([results](research/SMALL_TEXT_MODEL.md)), and a smaller runtime |

## Tests

| Check | Result |
|---|---|
| Unit tests | 1,875 of 1,875 |
| Types, lint, private-data scan, dependency advisories | Pass, 0 advisories |
| Browser, rules build, with accessibility scan | 37 passed, 3 skipped |
| Browser, experimental build, with accessibility scan | 39 passed, 1 skipped |
| Browser, E5 Mini build, with accessibility scan | 37 passed, 1 skipped |
| Chrome 116, rules build | 34 passed, 4 skipped, 2 accessibility scans not run |
| Two separate builds | Identical |

The two experimental rows are from before `release/limits-first`. To run the browser tests in parts at the same time: `npx playwright test --fully-parallel --workers=1 --shard=1/4`, and so on.

Not run here: Instagram itself, a real screen reader, an ordinary laptop.

## Next tasks, no labels needed

1. Live test of the rules build, 30 Reels ([steps](release-candidate.md#live-test-30-reels)). Export settings and reminder status right after the 1-minute reminder. Owner.
2. Read GitHub's checks on the pull request and fix what fails. Merging waits for the live test and the owner.
3. If the live test shows a missed reminder, trace it from that export: `src/background/time-reminder.ts`, `src/background/coordination.ts`, `src/content/index.ts`.
4. Speed on an ordinary laptop: `scripts/bench-browser.mjs`, `scripts/bench-media.mjs`, `scripts/bench-rapid-views.mjs`.
5. Speech needs the most memory in the test builds, about 2 GB for the whole browser. Smaller models [were tried and refused](research/SMALL_SPEECH_MODEL.md). What is left is reading sound less often, or a check that skips music; the second needs new recordings.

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

Merging; the public privacy page; version number and release date; Instagram's terms; permission for real reference frames and sound (B16, B17).
