# Personalized reminder trade-off: independent re-investigation

All results are **simulated**. They describe the reminder logic under synthetic feeds, not real
people or real Instagram feeds. Simulated eligibility is not live delivery.

## 1. What the earlier 94.5% and 95.8% mean

Both come from `scripts/simulate-detector.mjs`, scenario "sudden shift 13%→33% charged, sad
30%→75%", column "reminder: 2.0 ladder".

| Item        | Value                                                                                    |
| ----------- | ---------------------------------------------------------------------------------------- |
| Denominator | 2,000 simulated sessions per seed (seed 9001 → 94.5%; seed 20270114 → 95.8%)             |
| Session     | **Exactly 100 reels**, shift at reel 30, so **70 reels after the shift**                 |
| Numerator   | Sessions in which the ladder earned a reminder at any reel (before or after the shift)   |
| Not modelled | Session-length variation, cooldowns across sessions, labelling errors in the baseline, delivery |

So the figure means "if a session continues for 70 reels after a sudden shift, a reminder becomes
eligible in about 95% of them". It is not "95% of shifts get a reminder".

## 2. The new harness

`scripts/reminder-tradeoff.mjs` follows the whole path: the real `detectPattern`, then `levelFor`,
then `decideIntervention`. That includes the once-per-level-per-session rule and cooldowns that
persist across sessions, followed by `recordFired`.

- Each simulated user has 5 sessions with gaps of 3 min to 4 h.
- Session lengths are drawn from a log-normal distribution:
  - dev: median 40 reels;
  - validation: median 55.
- Missing and wrong labels are applied to the baseline days as well as the feed.
- There are 400 users per scenario, giving 2,000 sessions.
- Every rate is printed as k/n with a Wilson interval.

**Separate splits.** The dev and validation splits differ in:
- seed (31,415,926 vs 27,182,818, neither used before);
- base charged share (15% vs 22%);
- missing labels (24% vs 32%);
- wrong labels (5% vs 8%);
- baseline days (14×120 vs 10×90);
- session length;
- ramp and burst lengths.

The decision below was recorded after dev and before any validation output was read. The
validation run checks it; it was not used to choose it.

Three rules are compared on identical feeds:
- run-only (1.3);
- window count (shipped, 5 of the category in the 30-reel window once detection fires);
- a candidate that also requires 2 of the last 5 classified reels in the category.

## 3. Results (2,000 sessions per scenario)

False reminders on stationary feeds are shown as the percentage of sessions with any reminder.
Shift scenarios show the share of sessions reminded **during** the pattern, then the number of
sessions reminded before the shift.

| Scenario | dev: 1.3 / shipped / candidate | validation: 1.3 / shipped / candidate |
| --- | --- | --- |
| Stationary, typical | 0.0 / 0.3 / 0.3 | 0.0 / 1.1 / 0.8 |
| Stationary, emotionally heavy | 0.0 / 0.5 / 0.5 | 0.0 / 1.4 / 1.3 |
| Stationary, recommender repeats (ρ 0.4) | 0.7 / 2.9 / 2.4 | 1.3 / **4.3** / 3.5 |
| Stationary, many missing labels | 0.0 / 0.3 / 0.1 | 0.0 / 0.8 / 0.7 |
| Stationary, many wrong labels | 0.0 / 1.0 / 0.6 | 0.0 / 1.0 / 0.8 |
| Stationary, short sessions (median 12) | 0.0 / 0.2 / 0.2 | 0.0 / 0.1 / 0.0 |
| Sudden shift | 2.1 / **48.9** / 46.9 (pre 0/1/1) | 4.8 / **57.8** / 56.5 (pre 1/4/3) |
| Sudden shift, repeating recommender | 10.9 / 35.2 / 34.1 | 16.8 / 43.9 / 42.9 |
| Gradual shift | 0.8 / 25.9 / 24.3 | 2.3 / 30.2 / 29.4 |
| Mild shift | 0.1 / 10.6 / 8.8 | 0.1 / 13.3 / 11.8 |
| Pattern, then back to normal: during / late | 1.6 / 16.6 / 16.6; late 4 / **181** / 98 | 2.3 / 22.2 / 22.1; late 2 / **187** / 112 |
| True repetition, 8-reel loop | 79.7 / 79.7 / 79.8 | 86.4 / 86.3 / 86.3 |
| True repetition, 6-reel loop | 30.2 / 30.4 / 30.4 | 31.6 / 31.3 / 31.3 |

Sudden-shift reminder rate with the shipped rule, by reels remaining after the shift:

| Reels after shift | Dev        | Validation |
| ----------------- | ---------- | ---------- |
| < 20              | 13% of 587 | 14% of 380 |
| 20–49             | 53% of 1,001 | 51% of 870 |
| ≥ 50              | 89% of 412 | 88% of 750 |

## 4. Findings

1. **Session length dominates.** The window-count rung reminds in about 89% of sudden-shift
   sessions that last 50 or more reels after the shift, which matches the old 94.5% figure. It
   reminds in about 50% of sessions overall, and in 13–14% of those with fewer than 20 reels left.
   The median delay is 21–25 reels.
2. **The run-only rule (1.3) was nearly silent** on every shift scenario except true repetition
   (2–5% on sudden shifts). The window-count rung is what makes reminders useful. It costs
   0.3–1.4 points of false reminders on ordinary stationary feeds, and up to 4.3% when the
   recommender repeats itself.
3. **Repeated evaluations do not multiply reminders.** Detection is evaluated on every reel, for
   example 17,788 positive evaluations against 978 reminders in the dev sudden shift. The
   once-per-session rule and the cooldowns collapse them.
4. **Stale evidence ("five within thirty").** Yes, it can fire after the pattern has ended. When a
   12–15-reel pattern stops and the session continues, the shipped rule reminds late in 181 and
   187 of 2,000 sessions, a median of 8 reels (about a minute) after the end. Truly stale firings,
   with none of the category in the last 10 classified reels, were near zero in every scenario.
   - The candidate rule removes 40–46% of the late reminders without losing any during-pattern
     reminders in that scenario.
   - It costs 0.8–2.0 points on sudden shifts, 0.8–1.6 on gradual shifts and 1.5–1.8 on mild
     shifts, where rates are already low.
   - It also lowers false reminders on a repeating recommender (4.3% → 3.5%).
5. **True short repetition is weak.** A 6-reel loop of identical breakup content reaches a reminder
   in only about 31% of sessions under every rule: detection's significance test rarely fires on
   6 reels. Lowering that bar would raise false reminders and was not tuned here.
6. **Cooldowns and simultaneous reminder types.**
   - The notify cooldown is 10 min and persists across sessions, so back-to-back short sessions
     cannot each be reminded.
   - A time dialog on screen makes the page refuse a pattern card (`another-reminder`). The
     pattern reminder is then retried only if detection still holds on a later reel, and it never
     stacks.
   - The harness does not model the time reminder, because that path reads no content.

## 5. Decision

The shipped rule is kept. The candidate is not adopted in this release, for two reasons:
- Its gain is mostly fewer late-but-accurate reminders.
- Its cost falls on shift detection, which is already below 60% per session.

**Correction.** The pre-recorded dev rationale also counted a loss in the "pattern then normal"
scenario. The independent review found that "after shift" had been counting late reminders as
detections. With the corrected count, the candidate loses nothing there. The decision still
rests on the shift costs above, but it is closer than first recorded, and it is listed as an
open owner decision (issue R-4 in 28).

Nothing was tuned on either split. The detector's alpha, window and thresholds are unchanged.

## 6. Decision revisited for 1.5: the candidate is adopted

The owner's final development plan lists "Improve reminder freshness" as a mandatory task, which
settles R-4. The production rule is now exactly the candidate:
- `levelFor` takes the detector's `recentCount`, the reels of the category among the last 5
  classified reels.
- The window-count rung needs at least 2 of them.

The rule was not re-tuned. The harness has a new row, "shipped 1.5 (levelFor + recentCount)", that
calls the production code. On both splits it reproduces the candidate row exactly.

| Scenario (2,000 sessions) | 1.4 dev | 1.5 dev | 1.4 validation | 1.5 validation |
| --- | --- | --- | --- | --- |
| Sudden shift: sessions reminded | 48.9% | 46.9% | 58.0% | 56.6% |
| Sudden shift, repeating recommender | 35.6% | 34.6% | 45.0% | 43.8% |
| Mild shift | 10.6% | 8.8% | 13.6% | 12.1% |
| Pattern then normal: fired after the pattern ended | 181 (median 8 late) | 98 (median 5) | 187 (median 8) | 112 (median 6) |
| Stationary, repeating recommender (false reminders) | 2.9% | 2.4% | 4.3% | 3.5% |
| Stationary, wrong labels | 1.0% | 0.6% | 1.0% | 0.8% |

Late reminders fall by about 40–45%, and false reminders fall on every stationary feed. The cost
is 1–2 points of shift recall, and 1.5–2 points on mild shifts.

A suppressed decision now says why. `pattern-not-current` ("the pattern had already eased off")
is logged and shown in Reminder status, separately from `no-level-earned`.

Raw output: the harness prints these tables, from
`node scripts/reminder-tradeoff.mjs --split dev|validation`.
