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
- One browser test (`real content scripts record scrolling…`) fails about 1 time in 12 on a busy computer, on this branch and on the one before it. It waits a fixed 1.2 seconds. Not caused by this change and not fixed here.
