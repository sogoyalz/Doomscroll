# Current development status

23 December 2026, local branch `integration/next-build`. Cards and open problems are in the [tracker](TRACKER.md); this page says what they add up to.

## In one paragraph

The rules version counts Reels and time, labels captions with word lists, and gives four optional reminders. It is well tested on made-up pages and **not proven on Instagram**: the only signed-in session was one of 61 Reels on an older build, and its 1-minute reminder did not appear. On the current build a short visit without an account counted 30 of 30 views of three Reels, and the reminder appeared after 64 seconds. Whether the labels are right on real Reels has never been measured. The parts that would make recognition clearly better exist as tools and test builds, waiting for people to label Reels.

## How finished each card is

Percentages are a judgement of the card's own requirements, not measurements.

| Card | Done | Why not more |
|---|---|---|
| B01 Baseline, B02 Dependencies, B06 Records | 100% | – |
| B03 Reminders | 85% | Live check; false-reminder limit missed in 3 of 80 cases |
| B04 Tone | 80% | No real accuracy |
| B05 Capture | 85% | Live check of 98% capture |
| B07 Media safety | 85% | Ordinary laptop |
| B08 Labelling | 60% | Tool finished; no labels, second reader or ethics review |
| B09 Label list | 60% | Not frozen; the normal build does not use it |
| B10 Evaluation, B11 Baselines, B13 Confidence | 60% | Tools run end to end on made-up data; no result |
| B12 Language models | 50% | Three run in test builds; none can be chosen without labels |
| B14 New engine | 30% | The interface exists; no candidate has passed |
| B15 Media schedule | 80% | Ordinary laptop; benefit unproven |
| B16 On-screen text | 50% | Better on drawn frames; no real frames |
| B17 Speech and images | 20% | English speech only, in a test build; images only timed |
| B18 Insights page | 50% | Prototype outside the extension |
| B19 Limits | 60% | Reel limit works; topic goals need B14 |
| B20 Release | 60% | Prepared; needs the live test and owner decisions |

## How a Reel is judged today

1. **Capture.** The page script finds the Reel on screen, times it while the tab is in use, and reads its caption, hashtags and sound name.
2. **Labels.** Fixed word lists (version 24) score topics and tones. Negation, everyday uses of sad words, cut-off captions and conflicting tones are handled. With too little evidence it says unknown. The score is not a probability.
3. **Evidence for reminders.** Only labels from a whole caption, with a good score and no conflict, count. The person's own correction wins.
4. **Personalized reminder.** The last 30 Reels are compared with the previous 14 days. It needs one tone to dominate, to be well above usual, and to be unlikely by chance after allowing for how much that tone usually comes in runs.
5. **Time and Reel limits** use none of this and work from the first minute.

Test builds only: a language model on the caption, words read from one frame, and English speech.

## Measured

| What | Result | Limit set beforehand |
|---|---|---|
| False personalized reminders, worst case | 4.8% (was 8.3%) | 3.5%: **missed** in 3 of 80 cases (was 12) |
| Sudden real shift caught, 80% reliable labels | 47.7% (was 47.1%) | 40%: passed |
| Topic named on the owner's 61 Reels | 28 of 61. Coverage, not accuracy | none |
| Topic right on real Reels | **never measured** | 75% when answered |
| Watched tone right on real Reels | **never measured** | 90% |
| Views captured live | 30 of 30, as a visitor, three different Reels. Too narrow to decide | 98% |
| Text model, per caption (test build) | 0.55 to 1.4 s | 0.15 s: **missed** |
| Small E5, per caption (separate test build) | 0.055 s, 0.5 GB of memory | 0.15 s: passed. Whether it is right is unknown |
| Word lists, per caption | 2 ms, the first one 16 ms | none |
| 50,000 saved views, full reports | 0.32 s | none |
| Extra history read before a personalized reminder | 3.6 ms for 630 Reels | none |
| 30 Reels in 21 s with image and sound (test build) | All 30 saved, 4 ms median; analysis waited 12 s; most images and sound skipped as planned; 2.1 GB of memory for the whole browser | none |
| English speech, 2.8 s (test build) | 4.3 s warm, 5.1 s first time, in low-power mode; 7.7 s and 8.5 s before the sound was encoded only once | none |

All reminder figures come from simulated feeds. Speeds are from one fast laptop (Apple M5, 16 GB); an ordinary one was not available. Processor use of the normal build during real scrolling was not measured.

## Is it ready?

- **Rules version:** close to a small, supervised test. Not ready for the public: it needs the live test, a matching public privacy page and the owner's decisions.
- **Personalized reminders:** keep off by default.
- **Anything with a language model, image or sound:** a prototype. Too slow, too large and unproven.
