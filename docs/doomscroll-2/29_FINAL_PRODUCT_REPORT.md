# Final product development report (1.5.0)

Nothing has been pushed, merged, published or submitted. The plan this round followed is
FINAL_PRODUCT_PLAN.md (repository root). Each claim is labelled with one of these tags:

| Tag | Meaning |
| --- | --- |
| **[verified]** | Checked on this tree by automated tests, the packaged-browser suite or a script run. |
| **[simulated]** | Measured on synthetic sessions. |
| **[benchmark]** | Measured on the developer-written benchmarks. These are not real accuracy. |
| **[unvalidated]** | Needs live Instagram, real users or labelled data. |

## 1. Branch, commits and artefact

- **Branch:** `feature/content-analysis-and-reminders`, local only. `main` is unchanged at
  `c417a4e`.
- **Commits this round, oldest first:**

  | Commit | Phase | Content |
  | --- | --- | --- |
  | `393f798` | 1–2 | normalisation |
  | `6e671ee` | 3–4 | on-screen text |
  | `6b04072` | 5 | selective accuracy |
  | `b82ba6d` | 7 | freshness |
  | `c684157` | 8 | themes and concentration |
  | `730b945` | 9 | multiple tabs |
  | `c4fdbc8` | 10 | pause |
  | `86f6864` | 11 | correction |
  | `157e526` | — | docs and the pause e2e test |
  | `d96c7ad` | — | focus and announcement |
  | `b71b25a` | — | sparse similarity |
  | `d09a4e3` | — | theme labels |

  The version commit that adds this file comes last. All 1.4.0 commits are preserved.
- **Package:** `doomscroll-1.5.0.zip`, rules-only, 132,900 bytes, 25 files.
  - SHA-256 `2fd5ffc218b55611caf1b5e8d15d9c76f803e755577eb2ca35a9d97b00df7037`.
  - Two independent builds were byte-identical [verified].
- **Manifest:** only the version changed since 1.4.0. The permissions are `storage` and `alarms`,
  with `notifications` optional; the host permission is `https://www.instagram.com/*`. The
  extension-page CSP is `script-src 'self'`. The bundle has no `fetch`, XHR, beacon, WebSocket,
  `eval` or `new Function` [verified].

## 2. What was implemented (mandatory items)

| Checklist item | Result | Status |
| --- | --- | --- |
| Hashtag-independent classification; Hindi/Hinglish | Normalisation, elongation, inflection, romanised folding, compound hashtags (§3) | [benchmark] |
| Reliable caption extraction; legitimately accessible subtitles | Image-description text and already-loaded, showing subtitle cues used as on-screen text. Nothing fetched, no track switched on, no media read | [verified] in fixtures; [unvalidated] live |
| Metadata quality | On-screen text counted in input sufficiency and shown in diagnostics | [verified] |
| Validate confidence and abstention | `selective-accuracy.mjs` (§3) | [benchmark] |
| Semantic repetition, clustering, topic concentration | Themes (≥ 3 alike reels) and concentration in session summaries; report-only | [verified] code; thresholds provisional (B5) |
| Reminder freshness | "Recent 2 of 5" gate (§4) | [simulated] |
| Multiple tabs | Cross-tab test dismissal, test superseded by a real reminder, break withdraws an open pattern reminder | [verified] |
| Notification controls | Pause for 1 hour or the rest of today | [verified] incl. packaged browser |
| Local classification correction | Saved review replaces the label in the strip and export | [verified] |
| Accessibility | Focus kept and state announced on pause; axe-core 4.14.1, 0 violations in 5 views | [verified] |
| Privacy controls | On-screen text kept out of minimal mode and the delivery backup when minimal | [verified] |
| Migrations | No schema change; lexicon v16 re-analysis keeps reviews and minimal rows | [verified] |
| Resource use | Session summaries faster than 1.4.0 (§5) | [verified] on this machine |
| Remove unnecessary code | None found (§7) | [verified] |
| Docs, package | CHANGELOG, PRIVACY, README, store listing, 16, 21, 22, BLOCKERS, this file | — |

**Optional, not done (FINAL_PRODUCT_PLAN §6 and §19).** These were not done:
- benchmarking the zero-shot model again;
- a learned hybrid classifier;
- a semantic embedding model.

The evidence from rounds 24 and 25 still holds: without human labels (B1, B2) there is nothing
honest to train or tune on. Running the same experiments again on developer-written text would
measure the developer, not the product. The rules engine stays the shipped engine, and
`linear-model.ts` and the trainer remain ready for when labels exist.

## 3. Classification [benchmark]

- **Overall:** lexicon v15 → v16, taxonomy unchanged (29 categories). No category was added.
- **Dev set:** 58/67 (0.866) → 61/67 (0.910). This set was used during development.
- **Holdout:** 41/48 → 43/48 (0.896; Wilson 95% CI about 0.78–0.95).
  - It was read once, after the change was frozen.
  - No reel that was right before is wrong now.
  - The remaining errors are:
    - a motivational reel read as neutral;
    - a `#dancetutorial` tie;
    - `#tennis`;
    - a monitor cable;
    - makeup read as beauty (an error that was already there).
- **Hindi probe:** 8 sentences, now 8/8 (was 5/8). This is partly in-sample: one idiom was added
  after seeing the probes. It is not evidence of Hindi accuracy (B2).
- **Spelling folding:**
  - Checked against `/usr/share/dict/words`. It finds 5 collisions:
    - 3 are excluded (goose, dook, kana);
    - 2 are accepted variants (ansu, mohabat).
  - `scripts/fold-collisions.mjs` fails on any new collision.
- **Selective accuracy (accuracy when the classifier answers):**

  | Set | Answered | Accuracy | ECE |
  | --- | --- | --- | --- |
  | Dev | 64/67 | 0.953 | 0.23 |
  | Holdout | 44/48 | 0.977 | 0.41 |

  - The confidence numbers are under-confident: real accuracy is higher than stated confidence.
  - The sets are too small to recalibrate on, so confidence is not used for decisions.
- **Timing:** classifier median 0.151 → 0.157 ms per reel [verified on this machine].

## 4. Reminders [simulated]

The gentlest pattern reminder now needs 5 of the last 30 **and** at least 2 of the last 5 classified
reels in the category. A run of 5 in a row is unchanged.

| | Dev seeds | Validation seeds |
| --- | --- | --- |
| Sudden shift, sessions reminded | 48.9% → 46.9% | 58.0% → 56.6% |
| Reminders after the pattern ended | 181 → 98 (median 8 → 5 late) | 187 → 112 (median 8 → 6) |
| Stationary repeating recommender (false) | 2.9% → 2.4% | 4.3% → 3.5% |
| 6-reel identical loop | ~32%, unchanged (R-5) | ~32%, unchanged |

This resolves B6/R-4. It was listed as an owner decision. It was adopted because "improve
reminder freshness" is on the final plan; reverting means not passing `recentCount` to `levelFor`.

## 5. Performance [verified on this machine: Apple M5, Chromium 156]

`bench-browser.mjs`, 10,000 rows. The 1.4.0 and 1.5.0 builds were run alternately: six rounds
before and after the similarity change, all on the same day.

| | 1.4.0 | 1.5.0 |
| --- | --- | --- |
| History report | 86–104 ms | 83–113 ms (unchanged code; same noise band) |
| Sessions (15) | 42–46 ms | 23–31 ms, with themes added |
| Stats (30 d) | 61–100 ms | 60–72 ms (unchanged code; the spread is noise) |

- **What changed:** themes first made sessions about 29 ms slower. Profiling showed the cost was in
  dense 1024-dimension cosines over vectors with about 50 non-zero entries, a cost the 1.4.0
  repetition summary also paid.
- **The fix:** the dot product now visits only the non-zero entries in ascending order. It adds the
  same terms in the same order, so the results are identical.
  - Outputs on 300 random sessions were compared byte for byte.
  - A test asserts exact equality.

## 6. Tests [verified]

- **Results:**

  | Check | Result |
  | --- | --- |
  | `npm run typecheck` | clean |
  | `npm run lint` | clean |
  | Vitest | 62 files, 1,280 tests pass |
  | Playwright on the packaged zip | 23 pass, 1 skipped (the model-build-only test) |

- **Mutation checks.** Each was undone from a backup copy afterwards. All four were caught:
  - removing the test-reminder supersession;
  - removing the refocus after pausing;
  - removing the theme-label preference;
  - the freshness gate.
- **axe-core 4.14.1** (injected for the audit only, not a dependency), 0 violations in each view:
  - popup, with reminders active;
  - popup, paused;
  - Settings, default view;
  - Settings, with a session open;
  - Settings, after saving a correction.

  The extension's CSP blocked inline injection, as it should.

## 7. Code removal

- **No dead code was found.** Every exported symbol is used, at least within its own file.
- **The only module `src` does not import is `src/shared/linear-model.ts`.** It is documented,
  tested research infrastructure and is not in the bundle.
- **Root reports left in place.** Moving the historical root reports (STRUCTURAL_REPORT.md and
  others) would mean rewriting links in seven documents. They are not shipped.

## 8. Issues (this round)

| Id | Issue | Status |
| --- | --- | --- |
| R-4 / B6 | Late reminders after a short pattern | **Resolved** (§4) |
| R-5 | 6-reel identical loop reminded in ~32% of sessions | Open; needs a detector change validated on new seeds |
| R-8 | Test card replaced by a real card settled as no response | **Resolved**: recorded as cancelled, superseded |
| R-12 | Short Hinglish captions missed | **Addressed**: one marker plus a known romanised term; unmeasured on real captions |
| R-13 | No Devanagari normalisation | **Resolved**: NFC, nukta and chandrabindu unified |
| R-14 | Theme names chose filler words ("again", "easy") on tied counts | **Resolved**: a known content word wins a tie |
| R-15 | Concentration counts only labelled reels | By design; the sample size is shown |

## 9. Blockers to release

| Blocker | Status |
| --- | --- |
| B1 | No human-labelled reels. Real accuracy, calibration and any learned model wait on it. |
| B2 | Hindi/Hinglish is narrowed but unmeasured. |
| B3 | Live Instagram validation of this tree: protocol 16, including the new steps 20 and 38–43. Nothing in this report has been checked on the live site. |
| B4 | Push, merge and store submission need the owner's approval. |
| B5 | Similarity and theme thresholds are provisional. |

## 10. Version

1.5.0. Features were added and stored data stays compatible, so it is a minor version. It is not
2.0.0: nothing breaks, and the workstream's name does not set the version number.
