# 14 — Blockers, owner decisions and engineering decisions

## Blocked (needs you or resources this environment lacks)
| Item | Blocker | Who / next action |
|---|---|---|
| Live Instagram validation (2+ sessions) | No account or Instagram access here; automating a logged-in account isn't authorized | **You:** load `dist/` in Chrome, follow `docs/live-session-protocol.md`, and log each session with the template below |
| Real classifier evaluation | Needs your own export and blind labels; a second annotator | **You** (+ one person) — `docs/research/EVALUATION.md` |
| Detector false-alarm rate on real feeds | Needs weeks of real logs | Export the detection log after 2+ weeks; replay with `scripts/replay-detection.mjs` |
| IRB/HRPP status of self-study; any cohort | Institutional decision | **You** + supervising faculty (`docs/research/ETHICS.md`) |
| Experimental model build/e2e | huggingface.co unreachable here | CI `experimental-model` job, or locally with network |
| CI on GitHub | Not pushed (per instruction) | **You:** push the branch when ready and check all five jobs |
| Clean-profile install on Windows/macOS Chrome | Not available here | **You** |

## Owner decisions required
**License (DS-LEG-001).** Today it's "All rights reserved" (source-available).
| Option | Reproducibility | Contributions | Patent grant | Fit |
|---|---|---|---|---|
| MIT | ✓ | ✓ | ✗ | Simplest; common for student/research tools |
| Apache-2.0 | ✓ | ✓ | ✓ | Same plus an explicit patent grant; compatible with the bundled Apache-2.0 model |
| GPL-3.0 | ✓ | ✓ (copyleft) | ✓ | Forces derivatives open; less friendly to institutional reuse |
| Keep proprietary | ✗ | ✗ | — | Contradicts the "research instrument" positioning |
Datasets (if ever published) need a separate license (e.g. CC BY 4.0 for *aggregate* results only). Nothing was changed.

**Name (DS-NAME-001).** The Chrome Web Store already has "Doomscroll Blocker" and "Doom Scroll", a DOOMSCROLLR trademark application is pending, and the word signals "blocker". A neutral store name that fits feed transparency could keep "Doomscroll" as the project name. This needs a trademark search; no rename was made.

**Version (decision needed before tagging).** Project history prepares one version per release: 1.0.0, 1.1.0, 1.1.1, 1.1.2. No git tags or GitHub releases exist. `main` is still at 1.1.2. The branch's 1.2.0 (PR #10) was **never released**, and sprint 2 bumped to 1.3.0. Two options:
- **(a)** Ship everything as **1.2.0**. Merge the two unreleased CHANGELOG sections and rename "1.2.0"/"1.3.0" in the detector write-up to "sprint 1"/"sprint 2".
- **(b)** Keep 1.3.0 and note that 1.2.0 was never published.

Chrome Web Store only requires a higher version, so both are valid. Recommendation: (a), because users never saw 1.2.0. The retention migration keys on "updated from ≤1.1.2" and works either way.

## Engineering decisions (and rejected recommendations)
1. **Rules-only default build.** Accuracy evidence for the model is nil, and it cost 99% of the package plus WASM CSP and `offscreen`.
2. **`use_dynamic_url` rejected:** it breaks the CRXJS loader (16/20 e2e failures). Detectability is disclosed instead.
3. **Min charged sample stays 5.** Raising it to 10 removed detection power. The statistical gate does the job instead.
4. **Significance test on readable reels, not the charged slice.** The charged-only version failed a legitimate concentrated-loop case.
5. **Window 15 → 30**, chosen by simulation. Existing saved values are kept.
6. **Ambiguity rule over a blanket two-evidence rule.** The blanket rule cost 6/48 correct synthetic reads; the targeted rule kept the benchmark unchanged and fixed every reproduced false positive.
7. **Idle as a pause dated to the idle boundary,** reusing the hidden-tab path: no new state machine.
8. **Minimal mode as a write-time transform** with a `minimized` marker, not a schema split.
9. **No new runtime dependencies.** Research Python is stdlib-only.

## Live session log template
```
Date:                 Extension commit:          Browser/version:         OS:
Instagram UI language:
| # | Scenario | Expected | Observed | Pass/Fail | Notes (no handles/captions) |
| 1 | Scroll 20 reels forward | 20 exposures, sustained count plausible | | | |
| 2 | Scroll back 3 | 3 repeated encounters | | | |
| 3 | Leave one reel looping 3 min, then scroll | ≤ ~90 s banked for it | | | |
| 4 | Blur window 1 min | no time banked while blurred | | | |
| 5 | Open Direct, then return | nothing recorded on Direct | | | |
| 6 | Reload tab mid-reel | tracking resumes, no duplicate | | | |
| 7 | Reload extension | pending views recovered once | | | |
| 8 | Check caption completeness on 10 long captions | 'truncated' where "… more" shown | | | |
| 9 | Export reels | rows match what was scrolled | | | |
Known limitations seen:            Redacted evidence (health panel counts only):
```


## Release blockers after sprint 2 (1.3.0 candidate)
| # | Blocker | Owner | Evidence needed |
|---|---|---|---|
| 1 | Live Instagram validation not done | You | `docs/validation/MANUAL_INSTAGRAM_TEST_PROTOCOL.md`, at least 2 sessions on 2 days, all P0 checks passing |
| 2 | No independent real-world classifier evaluation | You + a second annotator | Frozen blind-labelled set from your own export (`docs/research/EVALUATION.md`), κ and per-category P/R with CIs |
| 3 | Detector false-alarm rate on real feeds unknown; simulated clustered ρ=0.3 is 5.6% (above the 5% target) | You | 2+ weeks of detection logs reviewed before interruptions are enabled for anyone else |
| 4 | Experimental model build | CI | The `experimental-model` job on the sprint-2 PR (see PR) |
| 5 | License (DS-LEG-001), store name (DS-NAME-001), version (above) | You | Decisions recorded |
| 6 | Clean-profile install on Windows/macOS Chrome | You | Protocol section 1 on each |
| 7 | PR #10 is open and its commit is included in the sprint-2 branch | You | Close #10 as superseded once sprint 2 merges, or merge #10 first; either is conflict-free |
