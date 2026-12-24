# Media schedule (experimental build)

See [save first](save-first.md) for how a view is stored before any of this runs.

Reading a frame and five seconds of sound takes seconds, and views are processed one after another. Before, the first three waiting views were always read, useful or not. Text is unaffected: it always runs, and every view is saved.

An image and sound job now runs only if none of these applies. The reason is saved with the view.

| Reason | When |
|---|---|
| `backed-off` | Two failures or timeouts in a row; lasts ten minutes, or until the setting is switched on again |
| `waited` | The view waited over 12 seconds |
| `short-view` | Watched under 3 seconds |
| `not-needed` | The whole caption or hashtags already name a topic with a score of at least 0.8 |
| `queue-full` | Three views already hold image or sound (unchanged) |

Switching off tracking, media or the experimental model, choosing minimal mode, or deleting history stops running work at once and closes its worker (`cancelled`). A cancelled view keeps its text label. Frames and sound stay in memory only, as before. No permission changed.

## Which frame is read

The first look at 0.45 s missed words that appear later. The page script now looks at 0.45, 1.8 and 3.6 s, scores each picture for lettering without reading it, and keeps one. Still one picture per view, so reading takes no longer. The others are dropped at once, and a player reused for the next Reel is never sampled.

`node scripts/bench-frames.mjs`, 300 drawn scenes whose words appear early or late:

| Background | First frame shows the words | Chosen frame shows them |
|---|---|---|
| Plain, gradient, shapes, fine texture (60 each) | 20 of 60 each | 60 of 60 each |
| Texture that changes between looks | 20 of 60 | 58 of 60 |

One look scores in 3 ms (95th percentile 6 ms) on an Apple M5. Drawn scenes are easy: this shows the choice works, not that words on real Reels are read correctly.

## How the frame is read

Experimental build only. The recognizer now looks twice. First it searches the frame for blocks of text, which finds words on a solid box; the old search for scattered words missed those almost completely. Only if that finds nothing does it search for scattered words, on the near-white pixels alone and with a stricter bar (80 instead of 65). Lines that only say things like "follow for more" or "link in bio" are dropped.

`node scripts/bench-reading.mjs --ways before,shipped`, 90 drawn frames per seed, neither seed seen before:

| Words found | Seed 20261229, before → now | Seed 20261230, before → now |
|---|---|---|
| English | 37 → 63 of 90 | 37 → 49 of 90 |
| Hindi | 44 → 47 of 102 | 59 → 74 of 102 |
| Hinglish | 37 → 60 of 90 | 40 → 50 of 90 |
| Wrong words on frames without text | 6 → 0 | 9 → 0 |
| Time, median / 95th percentile | 169 / 3,473 → 156 / 1,484 ms | 191 / 3,132 → 139 / 1,588 ms |

**The rule set beforehand was missed.** It asked for 5 points more in English and in Hindi on both seeds; Hindi gained 2.9 on the first. Earlier versions failed on other seeds and are listed in the script. It is used all the same, in the experimental build only, because nothing got worse on any seed. That is a judgement, not a pass.

Drawn frames are cleaner than Reels. This says nothing about accuracy on Instagram.

## Measured

30 views, one every 0.7 seconds, one in three with a clear caption, one in five short. One run each on an Apple M5, headless Chrome 156, `scripts/bench-rapid-views.mjs`:

| | Before | After |
|---|---|---|
| Views saved | 30 of 30 | 30 of 30 |
| Typical wait before processing | 18.9 s | 11.8 s |
| Longest wait | 26.6 s | 15.8 s |
| All views finished | 47.7 s | 36.8 s |
| Image and sound read | 6 views | 3 views |
| Peak memory, all browser processes | 2.7 GB | 2.5 GB |

## Limits

- **An overloaded feed still waits seconds for its final labels.** The text model still runs on every view. The view itself is saved at once.
- A view that turns out not to need its image or sound still holds one of the three places until its turn.
- The thresholds are engineering choices. No labelled data shows yet that image or sound helps at all.
- Not measured: an ordinary 8 GB laptop, battery, page smoothness on Instagram.
- Battery and memory pressure are not read. Repeated timeouts stand in for a slow computer.
