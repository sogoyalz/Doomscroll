# Tracker

The one list of roadmap work. Where to continue: [handoff](HANDOFF.md). Update it at each merge. Last updated 23 December 2026.

"Joined" means merged into `integration/next-build`. **Nothing is merged into `main`.** Passing tests ran on made-up pages, not on real Instagram.

| Card | Branch | Status | Evidence | Still missing |
|---|---|---|---|---|
| B01 Baseline | `baseline/v1.9.2-reviewed` | Joined | [baseline](v1.9.2.md) | – |
| B02 Dependencies | `chore/ci-dependencies` | Joined | [audit](dependency-audit.md) | – |
| B03 Reminders | `fix/reminder-reliability` | Joined, live check open | [results](reminder-reliability.md) | Owner's 1-minute reminder did not appear on Instagram; [likely an unsaved choice](reminder-visibility.md), to confirm live |
| B04 Tone | `fix/tone-precision` | Joined | [results](tone-precision.md) | Real accuracy (labels) |
| B05 Capture | `fix/capture-extraction` | Joined | [results](capture-resilience.md) | Wider live check |
| B06 Records | `feature/analysis-provenance` | Joined | [description](analysis-provenance.md) | – |
| B07 Media safety | `fix/media-safety-benchmark` | Joined | [results](media-benchmark.md) | Ordinary laptop |
| B08 Labelling | `research/annotation-tooling` | Tool joined, **blocked** | [workflow](research/ANNOTATION_WORKFLOW.md) | Pilot labels, a second person, ethics review |
| B09 Labels contract | `feature/taxonomy-contract` | Draft joined | [contract](taxonomy-contract.md) | Freeze after the pilot |
| B10 Evaluation | `research/evaluation-harness` | Tool joined | [harness](research/EVALUATION_HARNESS.md) | Labels |
| B11 Baselines | `research/text-baselines` | Tool joined | [harness](research/EVALUATION_HARNESS.md#the-learned-baseline) | Labels for any result |
| B12 Language models | `research/multilingual-encoder` | Tool joined, speed measured | [candidates](research/TEXT_MODELS.md) | Labels for any choice |
| B13 Confidence | `research/calibration-fusion` | Tool joined | [decisions](research/DECISIONS.md) | Labels for any fit |
| B14 New recognition engine | – | **Blocked** | – | A candidate that passes the gate. Saving first and analysing later is already done: [save first](save-first.md) |
| B15 Media schedule | `feature/media-scheduler` | Joined, experimental build | [schedule](media-schedule.md) | Ordinary laptop |
| B16 On-screen text | `feature/ocr-frame-choice` | Better frame choice joined, experimental build; rest **blocked** | [which frame](media-schedule.md#which-frame-is-read) | Permitted reference frames and labels |
| B17 Speech and images | – | **Blocked** | – | Permission for reference audio and frames, and proof that text is not enough |
| B18 Insights page | `feature/content-insights` | Prototype joined, not in the extension. Step 5 done: Advanced section and plain answers in Settings | [prototype](content-insights.md) | B14; screen reader check |
| B19 Limits | `feature/repetition-and-goals` | Reel limit joined | [Reel limit](reel-limit.md) | Topic goals need B14 |
| B20 Release | `release/recognition-next` | Prepared, **not released** | [release candidate](release-candidate.md) | Live test and owner decisions |

Also joined: `fix/full-review` (a check of every source file), `fix/live-test-findings` ([label fixes](live-test-label-fixes.md)), `feature/save-first`, `feature/separate-corrections`, `fix/spa-return-test`, `feature/start-tracking`.

## What unblocks the most

1. Pilot labels → freeze the label list (B09) → development labels → first real results (B10–B13) → B14 → B18.
2. A 30-Reel live test of the rules build → B03, B05 and B20.
