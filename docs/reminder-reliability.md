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
| No-change reminders at most 3.5% in every scenario (see the update below) | **Not passed.** Six of eight scenarios pass at every reliability level. A feed that repeats itself reaches up to 4.7%, about the same as 1.5. Runs of confidently wrong labels reach up to 9.3%. |

The seeds and thresholds were not adjusted afterwards. The veto kept false reminders lower, but by silencing most true ones as well. The detector cannot recognise a run of labels that are wrong and confident; only better labels can fix that ([tone precision](tone-precision.md)). Pattern reminders stay off by default.

### Choice made on development feeds

Counting every caption read without finding a tone was also tried. It gained nothing, and when labels became more reliable than the history they are compared with, false reminders rose (12.0% against 6.3% in the worst development case). It was rejected.

## Update, 23 December 2026: repeated runs

Two causes of the false reminders were found.

1. **The estimate of "this feed repeats itself" was blind to one tone.** It pooled all tones, so a trend misread as sad again and again hardly showed. It also looked at only 120 earlier Reels, of which about 65 were usable.
2. **The simulator withheld history the extension has.** Its first sessions had daily totals but no earlier Reels, so nothing could be estimated. It now has them. Both columns below use the corrected simulator.

The estimate now uses 600 Reels and averages the whole feed with the tone in question, never going below the whole feed. The older Reels are read only when a reminder is otherwise possible. No threshold or cooldown changed.

Seed 66260701, written down before use, 2,000 sessions per case. [Full table](../research/reminder-reliability/final.txt).

| Case | Reliable labels | Before | Now |
| --- | --- | --- | --- |
| No change, runs of false sad labels | 100% | 7.6 | 3.55 |
| | 80% | 6.5 | 2.5 |
| | history 56%, now 95% (worst) | 8.3 | 4.8 |
| No change, feed repeats itself | 100% | 3.0 | 2.4 |
| | history 56%, now 95% (worst) | 3.95 | 3.5 |
| Sudden shift | 80% | 47.1 | 47.7 |
| Sudden shift | 56% | 34.0 | 31.1 |
| 8-Reel loop in every session | 80% | 60.6 | 48.1 |

- **The 3.5% gate is still not passed:** 3 of 80 no-change cases are above it, down from 12. All three are runs of false sad labels.
- **The 40% shift gate passes** at 80% reliable labels (46.8–47.9%).
- **What it costs:** a loop that comes back in every session is caught less often, because it counts as usual for that person. The first loop a person meets is caught as often as before (88.3% at 80% reliable labels, 95.5% at 100%, development feeds). At 56% reliable labels shifts are caught about 3 points less often.

An earlier version without the floor was checked once on seed 57721566 ([table](../research/reminder-reliability/recheck.txt)). It was replaced because the single-session simulator showed more false reminders on strongly repeating feeds with a short history. That is why a second new seed was used. About twenty variants were compared, on development feeds only.

The single-session simulator (`scripts/simulate-detector.mjs`, seed 77012241, 120 earlier Reels) agrees: strongly repeating feeds 7.2% → 6.0%, repeating sad-heavy feeds 5.2% → 3.8%, sudden shifts 95.0% → 94.3%, sudden shifts in a repeating feed 74.5% → 70.7%.

## Update, 23 December 2026: the same Reel, and similar wording

**One Reel now counts once per session.** Every view used to count, so two sad Reels watched back and forth ten times looked like a streak of ten and could start a reminder. The person went back; the feed did not serve more. A corrected view speaks for the Reel, otherwise the earliest readable one. This holds for the recent window, the history, the daily totals used for reminders and long streaks. The totals people see still count every view. Feeds of distinct Reels give exactly the same evidence as before, so **the gate results above do not change** and the 3.5% gate is still not passed. Days saved earlier are not recounted until the word lists next change.

**Counting similar wording once was tried and refused.** The idea was that a run of false sad labels comes from one trend with one text. On development feeds, 2,000 sessions per case, 100% reliable labels ([all levels](../research/reminder-reliability/similar-wording.txt), [simulator change](../research/reminder-reliability/similar-wording.patch)):

| Case | Reels that share their wording | Today | Similar wording once |
| --- | --- | --- | --- |
| False sad runs | 0% | 3.2 | 3.2 |
| | 50% | 3.2 | 2.5 |
| | 100% | 3.2 | 0.4 |
| Sudden shift | 0% | 45.0 | 45.0 |
| | 30% | 45.0 | 34.5 |
| | 60% | 45.0 | 14.9 |
| 8-Reel loop | 30% | 78.0 | 55.9 |

It helps only if false labels share wording and real ones do not, and nothing shows that. In the owner's two exports, 4 of 419 captions and 1 of 53 were similar to one of the 29 Reels before them, and none of those had an emotional label. Those exports did contain Reels seen again: 37 of 826 views, and 2 of 61. This is one person's feed. No validation seed was used, because the idea failed on development feeds.

What is left for this gate is better labels.

## Update, 24 December 2026: classifier version 27

18 Hindi terms that could never match now do. The simulators draw their own labels and never call the classifier, so they can only show that nothing else changed. Seed 27182845, written down before use. `simulate-detector.mjs`, 1,000 sessions in each of 31 cases: every percentage and delay is the same before and after. The long reliability run was not repeated.

## Delivery

Existing tests already cover a refused desktop permission, a closed or busy tab, an interrupted worker, retries, expiry, two tabs, pause, snooze and test reminders that leave history alone. "Accepted by Chrome" is never recorded as seen. One gap was closed: a reminder already delivered is not repeated when the worker stops before saving its cooldown.

Sixteen deliberate faults in the evidence and delivery rules were each caught by a test.

## Upgrade

Stored days are rebuilt once in the background. Until that finishes, or when fewer than 20 clear emotional labels exist in 14 days, pattern reminders wait. In minimal mode the text is gone, so labels made by older word lists stop counting and up to 14 days of history must build up again.

## Not verified

No live Instagram session was run. How many real labels are reliable is unknown.
