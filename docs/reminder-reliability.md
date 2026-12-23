# Pattern reminders with uncertain labels

Synthetic feeds only. These numbers describe the reminder logic, not real Instagram use or label accuracy.

## Problem

In 1.9.2 one uncertain view of the dominant category cancelled the whole reminder. Many correct labels rest on one word and score below the 0.6 bar, so genuine shifts were mostly silenced.

## Change

- An uncertain view is left out. It neither supports a reminder nor blocks one. Uncertain means a low score, a cut-off caption, an outdated or partial analysis, a model fallback, two conflicting tones, or a label from sound or on-screen text alone.
- The same rule applies to the recent window, the 14-day history, the clustering estimate and long streaks. Each day now stores a second set of totals with reliable labels only. Displayed totals are unchanged.
- The person's own correction counts in place of the automatic label, today and in history. "Unsure" about the tone leaves the view out.
- Minimum samples apply to reliable views: 8 readable and 5 emotional in the window, 7 days and 20 emotional in the history. When labels were the problem the log says so.
- No detector threshold, cooldown or permission changed. Time and repetition reminders do not use this evidence.

## Results

Percent of 2,000 sessions with a reminder, validation seed 14142135. [Full tables](../research/reminder-reliability/validation.txt), [development tables](../research/reminder-reliability/dev.txt).

| Validation scenario | Reliable labels | 1.5 (all labels) | 1.9.2 (veto) | Now |
| --- | --- | --- | --- | --- |
| Sudden shift | 95% | 56.8 | 47.4 | 53.8 |
| Sudden shift | 80% | 56.4 | 21.1 | 46.2 [44.0–48.4] |
| Sudden shift | 56% | 58.0 | 3.0 | 35.7 |
| 8-Reel loop | 80% | 85.6 | 17.7 | 60.0 |
| 6-Reel loop | 80% | 50.3 | 13.3 | 33.4 |
| No change, typical feed | 80% | 0.8 | 0.2 | 0.9 |
| No change, feed repeats itself | 80% | 4.1 | 1.6 | 4.1 [3.3–5.1] |
| No change, runs of false sad labels | 80% | 9.8 | 1.8 | 6.0 [5.1–7.2] |

### Gates, fixed before the runs

| Gate | Result |
| --- | --- |
| Sudden shift at least 40% with 80% reliable labels | **Passed** on validation (46.2%; 47.3% when labels are mostly weak). On the development feeds, which have shorter sessions, it was 36.1–38.2%, where even perfect labels reach only 45%. |
| No-change reminders at most 3.5% in every scenario | **Not passed.** Six of eight scenarios pass at every reliability level. A feed that repeats itself reaches up to 4.7%, about the same as 1.5. Runs of confidently wrong labels reach up to 9.3%. |

The seeds and thresholds were not adjusted afterwards. The veto kept false reminders lower, but by silencing most true ones as well. The detector cannot recognise a run of labels that are wrong and confident; only better labels can fix that ([tone precision](tone-precision.md)). Pattern reminders stay off by default.

### Choice made on development feeds

Counting every caption read without finding a tone was also tried. It gained nothing, and when labels became more reliable than the history they are compared with, false reminders rose (12.0% against 6.3% in the worst development case). It was rejected.

## Delivery

Existing tests already cover a refused desktop permission, a closed or busy tab, an interrupted worker, retries, expiry, two tabs, pause, snooze and test reminders that leave history alone. "Accepted by Chrome" is never recorded as seen. One gap was closed: a reminder already delivered is not repeated when the worker stops before saving its cooldown.

Sixteen deliberate faults in the evidence and delivery rules were each caught by a test.

## Upgrade

Stored days are rebuilt once in the background. Until that finishes, or when fewer than 20 clear emotional labels exist in 14 days, pattern reminders wait. In minimal mode the text is gone, so labels made by older word lists stop counting and up to 14 days of history must build up again.

## Not verified

No live Instagram session was run. How many real labels are reliable is unknown.
