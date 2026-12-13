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
`evidence/detector-new.txt` (shipped) vs `evidence/detector-legacy.txt` (old config, same seed). Values are sessions with ≥1 detection [95% Wilson CI].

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
