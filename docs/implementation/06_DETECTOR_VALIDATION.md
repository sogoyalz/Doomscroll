# 06 — Detector validation (DS-RES-002)

## Problem (reproduced)
The detector flagged a window when ≥5 emotional ("charged") reels were in the last 15, one category held ≥60% of them, and that share was ≥1.5× the user's baseline. Three sad reels out of five charged reels satisfied it. It ran after **every** reel on overlapping windows, so chances compounded over a session. With no change in the feed, 46–73% of 100-reel sessions on emotion-heavy feeds reported "pattern detected".

## Methods compared
| Approach | Verdict |
|---|---|
| Raise the minimum charged sample to 8–10 (audit suggestion) | **Rejected.** A 15-reel window holds ~3–4 charged reels on a typical feed, so at 10 detection of real shifts fell to ~1% (tuning seed). |
| One-sided binomial test, charged-only denominator | Better, but discards the rise in charged share itself. It failed a legitimate "5 breakup in 13 readable vs 2% baseline" case. |
| **Beta-binomial predictive tail on all readable reels, Bonferroni over watched categories, α per check** | **Chosen.** Explainable, cheap (≤50 µs/check), accounts for baseline uncertainty (thin baselines are less surprising). |
| CUSUM / sequential tests | Not chosen: needs per-reel likelihoods and a reset policy, which is harder to explain to users and the log. Revisit with real data. |
| Within-session permutation of run lengths | Used for **research** (research/), not live detection: a permutation per reel is too costly in the worker. |

Effect-size checks (≥60% dominance among charged, ≥1.5× baseline) are kept. The p-value is an additional evidence requirement and is logged and exported.

## Calibration (tuning seed 20261213, 400–600 sessions)
- α ∈ {1, 0.05, 0.01, 0.005, 0.002, 0.001} × min charged ∈ {5, 8, 10}, then window ∈ {15, 20, 30}.
- Chosen: **window 30, α 0.01, min charged 5** (`node scripts/simulate-detector.mjs --calibrate` / `--windows`).

## Final validation (held-out seed 9001, 1,000 sessions × 100 reels per scenario)
[detector-new.txt](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/implementation/evidence/detector-new.txt) (shipped) vs [detector-legacy.txt](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/implementation/evidence/detector-legacy.txt) (old config, same seed). Values are sessions with ≥1 detection [95% Wilson CI].

| Scenario | Legacy | New | Reach notify (new) |
|---|---|---|---|
| Stationary 5% charged | 0.1% | 0.1% [0.0–0.6] | 0.0% |
| Stationary 13% | 4.5% | 1.4% [0.8–2.3] | 0.0% |
| Stationary 20% | 16.8% | 2.2% [1.5–3.3] | 0.0% |
| **Stationary 30%** | **45.7%** | **4.3% [3.2–5.7]** | 0.1% |
| Stationary 40%, sad-heavy | 72.7% | 3.4% [2.4–4.7] | 0.3% |
| Stationary 60% | 72.5% | 4.7% [3.6–6.2] | 0.4% |
| 30%, uniform charged mix | 31.2% | 5.1% [3.9–6.6] | 0.0% |
| 30%, **sticky ρ=0.3** | 65.0% | **32.5%** [29.7–35.5] | 7.5% |
| 30%, 10% label noise | 51.7% | 7.9% [6.4–9.7] | 0.0% |
| 30%, 30-reel sessions | 14.2% | 1.2% | 0.0% |
| 30%, sparse baseline (7 d × 20) | 43.7% | 3.3% | 0.0% |
| Sudden 13%→33% charged, sad 30→75% | 94.8% | **90.0%** (median delay 23 reels) | 3.8% |
| Sudden 30%→50% | 100% | 96.2% (18) | 20.3% |
| Gradual over 50 reels | 74.6% | 61.2% (51) | 2.1% |
| Temporary 15-reel spike | 66.5% | 55.1% (10) | 1.9% |
| Mild shift sad 30→50% | 46.8%* | 24.2% (36) | 0.0% |

\*Legacy "detection" numbers are inflated by its high chance-alarm rate.

**Acceptance:** the 30%-charged 100-reel target of < 5% is met at the point estimate (4.3%). The CI upper bound is 5.7%, so the target isn't met with 95% confidence.

## Remaining limitations (honest)
1. **Autocorrelation.** The test assumes independent reels. Real recommenders cluster, and a feed that repeats the previous category 30% of the time alarms in 32.5% of sessions. Next step: estimate within-session clustering from the user's own history and deflate n (design effect), or calibrate α empirically on real logs.
2. **Classifier error** inflates alarms (7.9% at 10% noise).
3. Simulations use synthetic category mixes. **No real-feed false-alarm rate is known.**
4. User-facing prompts are still governed by the separate streak gate (unchanged), so notify rates stay conservative.

## Regression tests
`tests/detector-calibration.test.js`: beta-binomial edge cases and a binomial limit; Bonferroni; seeded 200-session null runs at 13/30/40% charged; a ≥80% detection check for a sudden shift; and the invariant that `detected == (p ≤ α)` whenever the gate is reached.

## Sprint 2: clustered feeds (1.3.0)

### Correction to the table above
`scripts/simulate-detector.mjs` ran with a 15-reel window while the extension ships with 30. The table above is therefore for window 15. The script now reads the shipped defaults (`src/shared/defaults.ts`), prints the window it used, and accepts `--window N` and `--only <regex>`. At the shipped window the 1.2.0 detector's clustered-feed false-alarm rate was **20.1%**, not 32.5%: better, but still four times the target.

### Cause
The significance test treats every reel as an independent draw. Recommenders repeat themselves: after a sad reel, another sad reel is more likely even when the overall mix has not changed. Six sad reels in a run were being counted as six pieces of evidence when they carry roughly the information of two.

### Fix (`src/shared/patterns.ts`)
- `feedClustering()` estimates how strongly the feed repeats EMOTIONAL categories back to back.
  - **History:** it uses up to 120 reels older than the window under test. `runDetection()` supplies them across sessions: how much a feed repeats itself is a property of the feed, and detection only runs after a week of history, so earlier sessions always exist.
  - **Indicators:** for each charged category it compares how often adjacent readable reels agree on "is this category" with how often reels 4–8 apart do, pooled over the charged categories. For a repeat-last-category chain, Σ(near − far) / Σ(1 − far) recovers ρ. A genuine change of mix makes near and far pairs agree equally, so it is not mistaken for clustering.
  - **Limits:** capped at 0.8. Below 160 far pairs (about 40 readable reels) nothing is estimated and no discount is applied.
- `effectiveCounts()` shrinks the window to n(1−ρ)/(1+ρ) reels, the variance-equivalent independent sample. The count is scaled to keep the share exact and is left fractional. `concentrationPValue()` interpolates between the neighbouring whole counts. Rounding the count moved the share up about half the time.
- The estimate is logged as `clustering` on every tested row and exported in the CSV.

### First design, rejected in independent review
The first version estimated ρ over ALL categories, from the session including the window under test. The review measured two failures:
- Food and comedy arriving in runs discounted a genuine breakup loop. With topics sticky at 0.5, a 6-reel loop was caught 7% of the time.
- A short loop inside the history read as clustering and discounted itself.

To pass, two pre-existing test fixtures had been rewritten to interleave their reels. Both fixtures are restored unchanged, and `simulate-detector.mjs` now includes the loop-in-a-topic-sticky-feed scenarios.

### Results (held-out seed 9001, 1,000 sessions, shipped config: window 30, α 0.01, earlier session supplied)
Sessions with ≥ 1 detection [95% Wilson CI]. Evidence:
- [detector-new.txt](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/implementation/evidence/detector-new.txt) (1.3.0)
- [detector-1.2.0.txt](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/implementation/evidence/detector-1.2.0.txt) (same scenarios, previous detector)
- [detector-legacy.txt](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/implementation/evidence/detector-legacy.txt) (no significance gate)

| Scenario | No gate | 1.2.0 | 1.3.0 |
|---|---|---|---|
| Stationary 13% charged | 17.7% | 0.9% | **0.7%** [0.3–1.4] |
| Stationary 30% | 48.7% | 2.3% | **2.0%** [1.3–3.1] |
| Stationary 40%, sad-heavy | 62.0% | 3.5% | **3.0%** [2.1–4.3] |
| 30%, **clustered ρ=0.3** | 62.2% | 17.3% | **5.6%** [4.3–7.2] |
| 13%, **clustered ρ=0.3** | 32.2% | 13.9% | **4.8%** [3.6–6.3] |
| 30%, clustered ρ=0.5 | 70.2% | 35.3% | 7.1% [5.7–8.9] |
| 30%, 10% label noise | 34.4% | 2.6% | 2.2% |
| Sudden shift 13%→33%, sad 30→75% (detected) | 99.7% | 95.3% | 94.0% |
| Sudden shift 30%→50% | 100% | 98.1% | 97.8% |
| Gradual shift over 50 reels | 93.8% | 74.9% | 72.4% |
| Temporary 15-reel spike | 87.0% | 50.6% | 48.0% |
| Mild shift sad 30→50% | 79.7% | 35.0% | 31.2% |
| 6-reel breakup loop, topics not sticky | 70.4% | 38.7% | 38.2% |
| 8-reel breakup loop, topics not sticky | 85.3% | 72.0% | 72.0% |
| 6-reel loop, topics sticky 0.3 / 0.5 | 79.8 / 87.6% | 57.4 / 74.6% | 57.2 / 74.5% |
| 8-reel loop, topics sticky 0.3 / 0.5 | 90.9 / 94.9% | 81.5 / 90.9% | 81.5 / 90.8% |
| Sudden shift, **clustered ρ=0.3** | 98.2% | 91.4% | **70.9%** |

**Acceptance:**
- **Clustered feeds:** false alarms fell from 17.3% to 5.6% at ρ=0.3. That is **just above the 5% target** (CI 4.3–7.2). The constants were not tuned further against this seed.
- **Loops:** detection of loops is unchanged in every loop scenario. Unclustered feeds improved slightly.

**Cost, stated plainly:** a real shift in a feed already known to cluster is caught in 71% of sessions instead of 91%. A run is weaker evidence than the same number of spread-out reels.

**Still open:**
- ρ=0.5 alarms in 7.1% of sessions.
- The estimate needs about 40 readable reels of earlier history; a profile with less applies no discount.
- Nothing here has been checked against real Instagram feeds, and ρ for real feeds is unknown.
