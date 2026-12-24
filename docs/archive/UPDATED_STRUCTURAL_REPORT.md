# Doomscroll structural report after the sprint

> **Old report, kept as a record.** It describes an earlier version. For today, see the [current status](../CURRENT_PROJECT_STATUS.md).

The audited baseline is `2c79d868a8583a29311529edd60825506f6e9c6f`. This update describes the local sprint changes to the 1.3.0 candidate. [Original inventory and history](STRUCTURAL_REPORT.md) · [Change register](IMPLEMENTATION_REPORT.md) · [Measured verification](VERIFICATION_REPORT.md)

## Executive assessment

Doomscroll remains a local Manifest V3 extension that measures focused viewing time on Instagram Reels, classifies visible text, presents local history, and optionally suggests breaks. The sprint closes the reproduced retention, recovery, diagnostics and packaging defects. It also replaces a duplicate history read, makes offline evaluation more faithful to classifier inputs, and records the remaining limits to replay.

The candidate merits continued internal validation. Release readiness still hinges on current Instagram capture, supported-device upgrades, accessibility, and independent labels. The local review rates engineering maturity **7.4/10** and production readiness **4/10**.

## Structure and architecture

The original 223 tracked paths remain the useful directory inventory. This sprint adds an end-to-end offline CLI test under `tests/` plus the sprint Markdown reports in the repository root. Source remains split across the manifest, isolated and MAIN content scripts, service worker, Options and popup, shared helpers, optional model page, and offline research/build tooling.

```mermaid
flowchart LR
  Instagram[Instagram document and React media] --> Main[MAIN bridge]
  Main -->|Shortcode attributes| Capture[Isolated capture and dwell]
  Capture -->|Runtime message| Worker[Service worker]
  Capture -->|Pending copy| Local[(Chrome local storage)]
  Local -->|Queued recovery| Worker
  Worker -->|Saved policy and dirty-day markers| Local
  Worker -->|History and projections| IDB[(IndexedDB)]
  Worker --> Detector[Local rules and detector]
  Worker -. Model build .-> Offscreen[Local inference]
  Dashboard[Popup and Options] <-->|Bounded responses and reports| Worker
  IDB -->|Read-only cursor export| Dashboard
  Dashboard -->|User-initiated CSV| Offline[Offline analysis]
```

- `src/content/index.ts` owns lifecycle, watch measurement and live plus durable delivery. `src/content/main-world.ts` publishes a shortcode and tracks corresponding evidence in a weak map to detect the verified recycling case. Sensitive HUD rows exist only when explicitly enabled in standard mode.
- `src/background/index.ts` retains sender checks and a history writer queue. A separate queue orders delivery alarm reconciliation. `src/background/db.ts` owns transaction semantics. The worker validates settings and cutoff, stages aggregate repairs, commits raw history and then acknowledges the backup. The capture ID remains the deduplication key.
- `src/background/aggregator.ts` and `src/shared/aggregation.ts` build daily projections. The marker is durable across worker eviction. Reprojection preserves previously archived spillover watch time and leaves an existing projection intact when a day has no raw rows.
- `src/options/Options.tsx` requests one snapshot for vocabulary and creator reports. The cursor and explicit CSV output paths retain their behavior. Existing report and export routes remain for compatibility.
- `scripts/replay-detection.mjs`, `scripts/eval-classifier.mjs` and `research/` work from local input. Replay now uses session windows and shares the worker's clustering-history selection. Independent evaluation can use a blinded input preparation command and completeness strata.

## Data and privacy

| Boundary | Post-sprint contract | Remaining limit |
|---|---|---|
| Policy and raw expiry | A scheduled prune requires a persisted 7-, 30- or 90-day policy. New and later installs initialize 30, and eligible updates through 1.1.2 initialize 90 when the user has no setting. | If the one-time install context is lost before recovery, an unsaved policy pauses scheduled raw expiry. A later successful initialization or user settings write is needed. |
| Backup and alarms | Read time follows the storage snapshot. Structurally valid concurrent rows survive. A serialized alarm reconciliation moves from nonempty to empty and back in queue order. IndexedDB deduplication remains transactional. | The 24-hour queue expiry relies on the wall clock. Large backward jumps can delay minimal-copy recovery grace and expiry. |
| Aggregates and sessions | Daily summaries retain non-identifying carried watch duration from pruned cross-midnight rows. Retention repairs totals and bounds for surviving sessions. No schema version change. | Earlier missing history cannot be rebuilt. Anonymized day totals remain until the user clears data, as before. |
| Wipe and diagnostics | Shared cutoff drops old in-flight views. Open content tabs clear HUD metadata and counters. The worker clears migration progress and failure/recovery keys with history. | IndexedDB and Chrome local storage are separate transaction boundaries. Downloads already made by the user and page scripts that previously observed a standard-mode debug overlay remain outside browser storage deletion. |
| Recovery diagnostics | Cache invalidation observes shared storage changes. A recovery references the specific failure occurrence. | Each subsystem still shares one user-visible most-recent failure slot. The callback order and simulated fault schedule do not measure production rates. |

## Dependencies and development

The application keeps TypeScript, React, IndexedDB via `idb`, Chrome APIs and the existing Vite/CRXJS build. The experimental variant uses pinned Transformers and ONNX Runtime assets. The root engine range matches locked Vitest. Node 22.20.0 was exercised locally. Model runtime resolution follows the actual Transformers dependency rather than assuming a top-level install.

GitHub Actions configuration defines separate JS, Python, rules packaging, experimental model and security jobs. This sprint executed local equivalents where documented in verification. The rules ZIP name remains `doomscroll-1.3.0.zip`. The experimental ZIP name is `doomscroll-1.3.0-model.zip`. Both have digest sidecars. Builds still share `dist/` and need sequential invocation from one checkout.

## Quality, performance and research

| Signal | Baseline | After | Interpretation |
|---|---:|---:|---|
| Passing JS tests | 1,097 | 1,120 | The sprint adds failure, lifecycle, CLI and UI coverage. |
| Application lines | 82.83% | 84.31% | The same explicit source scope excludes tests and declarations. |
| Application branches | 75.87% | 77.73% | UI/browser and research coverage are separate measurements. |
| History reads for two reports | 2 | 1 | Same output on synthetic profiles and a real router fixture. Per-session summaries and exports retain their scaling limits. |
| Rules ZIP bytes | 112,868 | 114,792 | Reproducible on the measured host. The file is the candidate for validation. |
| Experimental ZIP bytes | 73,880,017 | 73,881,749 | Optional model assets dominate this build. |

The synthetic classifier evaluation stayed at 42/48 for the rules classifier with zero development overlaps in the fixture. The new controls make comparable inputs and overlap exclusions observable. They do not validate the lexicon in the field. Seeded stationary clustering already crossed the project's 5% point target in one setting, with an interval that includes 5%. Changing live thresholds requires evidence about actual capture, exposures, sessions and delivered reminders.

## Maturity assessment

Scores use the original report's equally weighted 0–10 rubric. Improvements reflect verified changes and the narrower failure cases exercised. The arithmetic mean is 7.4. The release gate remains separate.

| Category | Before → after | Evidence and remaining constraint |
|---|---|---|
| Architecture | 8 → 8 | Retention, history and alarm operations are better separated. Chrome storage and IndexedDB still lack a shared atomic commit. |
| Code quality | 8 → 8 | Regression-backed fixes preserve compatibility and remove a shared validator mismatch. Worker and UI entry points still span many responsibilities. |
| Maintainability | 7 → 8 | A shared snapshot and classifier input adapter remove demonstrated duplication. Read-only DB coupling and legacy protocol paths remain intentional. |
| Testing | 8 → 9 | Stable source coverage, 23 new cases and browser-level ZIP verification. Live and cross-OS evidence remains outside this sprint. |
| Security | 7 → 8 | Destructive reads fail closed, and debug/wipe paths and recovery metadata have explicit privacy tests. Shared DOM and user exports remain trust boundaries. |
| Performance | 7 → 7 | Reports use one read and show synthetic improvement. No real browser latency, peak heap or long-running profile measurements were taken. |
| Scalability | 6 → 6 | Combined snapshot removes duplicate allocation. Full-history statistics and session-level reads still scale with retained rows. |
| Documentation | 7 → 8 | Candidate artifact, retention, research procedures and release limitations are current. Dated evidence remains separately labeled. |
| Developer experience | 8 → 8 | Package selection and tool declarations are clearer. Cross-platform tools and the Node matrix were not exercised here. |
| Production readiness | 4 → 4 | Local release blockers are fewer. Current live Instagram, consented validation, supported-device upgrades and field calibration remain open. |

## Next priorities

1. Verify live upgrades and clean installs on the minimum and current supported Chrome configurations. Record privacy, capture, reminders, cutoff behavior and accessibility for the exact rules ZIP.
2. Run the blinded classifier protocol and compare independent detector flags and actual reminders. Retain personal data on consenting participants' storage and share only approved aggregate results.
3. Profile IndexedDB and Options in Chrome across representative large local histories. Bound session and export work when measurements justify it. Use the fixed coverage denominator and current packaged fixtures for regression evidence.
