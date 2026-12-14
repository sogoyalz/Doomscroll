# Statistical validation of the reminder ladder

Simulator: `scripts/simulate-detector.mjs` (2000 sessions per scenario, Wilson 95% intervals).
Detector unchanged: beta-binomial test, alpha 0.01, minimum samples 8/20/5, dominance ≥ 0.6,
ratio ≥ 1.5, clustering discount. **No threshold was relaxed.**

Change: the notify rung fires on a detected pattern when the dominant category's count in the
30-reel window reaches the notify threshold (5), in addition to a run of 5. Overlay (10) and block
(20) still require consecutive runs.

| Scenario                              | Seed 9001: 1.3 → 2.0 | Seed 20270114: 1.3 → 2.0 |
| ------------------------------------- | -------------------- | ------------------------ |
| Sudden shift 13%→33%, sad 30%→75%     | 3.6% → **94.5%**     | 2.9% → **95.8%**         |
| Abrupt shift 20%→60%                  | 14.9% → 95.4%        | 16.0% → 94.8%            |
| Gradual shift over 50 reels           | 1.6% → 71.8%         | 0.8% → 73.9%             |
| Shift with 25% label noise            | 1.1% → 66.1%         | 1.4% → 65.6%             |
| Stationary 30% charged                | 0.0% → 1.4%          | 0.0% → 1.6%              |
| Stationary, sticky ρ=0.5 (worst case) | 4.2% → 7.0%          | 3.3% → 6.0%              |
| Stationary, cold start (6 days)       | 0.0% → 0.0%          | 0.0% → 0.0%              |

Reading: the new rung converts detections into reminders; false reminders rise but never exceed
the detector's own alarm rate (same column in the simulator output), because the rung only fires
on a detection. Median reminder delay equals median detection delay (e.g. 25 reels for the
sudden shift). These are simulated sessions from assumed distributions, not user data.

Raw outputs: simulator `--json` files (not committed; reproducible with `--seed`).
