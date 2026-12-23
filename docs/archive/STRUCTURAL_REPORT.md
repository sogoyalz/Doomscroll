# Doomscroll — structural report

> **Old report, kept as a record.** It describes an earlier version. For today, see the [current status](../CURRENT_PROJECT_STATUS.md).

**Snapshot:** `main` at `2c79d868a8583a29311529edd60825506f6e9c6f` · **Candidate:** `1.3.0` · **Audit:** December 14, 2026 UTC (December 13 in Chicago)  
**Scope:** local checkout of `sogoyalz/Doomscroll`, 223 tracked files before this report, 76 commits reachable from `HEAD`. Paths and 1-based line numbers refer to this commit, not the moving default branch.

## Executive summary

**Keep 1.3.0 in controlled development; fix retention and recovery before widening distribution.** Doomscroll is a working, local-first Chrome extension, not a prototype UI. It measures exposure to Instagram Reels, classifies available text, compares recent content with the user's own history, and can suggest breaks. It does not measure attention, diagnose an emotional state, or establish what caused a recommendation.

The strongest engineering choices are the single writer for tracked history, transactional deduplication by view ID, explicit separation of detection from interruption, and tests of the actual ZIP. The largest risks occur **between** otherwise well-tested components: local settings and destructive maintenance, backup delivery and cleanup, and the extension and its offline evaluation tools.

| Decision | Evidence from this review | Consequence |
|---|---|---|
| Fix the retention contract first | With synthetic data, a failed settings read caused a 40-day-old view to be deleted despite a saved 90-day policy. A no-settings update changed 30 days to 90. See H1–H2. | Do not prune on an unverified policy; migrate by cohort, not just by an absent field. |
| Protect pending views | A valid write timestamped 1 ms after a recovery scan began was removed in a controlled interleaving (H3). | A simultaneous live-send failure could lose the only recoverable copy. |
| Keep the rules package as the release target | Typecheck, lint, 1,097 Vitest tests and eight Python tests passed. Rules ZIP reproduced byte-for-byte; 19 browser tests passed, one intentional skip. Experimental ZIP passed all 20. | Build and fixture behavior are strong. Passing synthetic tests is not live-site acceptance. |
| Keep interventions opt-in | The seeded clustered stationary case flagged 5.6% of sessions, versus the project's target below 5%. The real-feed rate is unknown. | Do not treat detector flags as delivered reminders or synthetic accuracy as field accuracy. |
| Separate release evidence from historical documentation | The manifest and changelog say 1.3.0 candidate; the README and store instructions still refer to older artifacts. Both build variants write the same file name. | Verify variant, version, digest and acceptance record together before any upload. |

**Independent maturity assessment: 7.0/10 overall, 4/10 production readiness.** This is an engineering judgment, not a probability of failure. Section 12 explains why the overall mean is not a release gate. No critical defect, leaked credential or applicable npm advisory was confirmed by the checks performed. That is not a guarantee of absence.

## Table of contents

1. [Project overview](#1-project-overview)
2. [Repository structure](#2-repository-structure) · [Complete tree](#complete-directory-tree)
3. [System architecture](#3-system-architecture)
4. [Codebase analysis](#4-codebase-analysis)
5. [Dependency analysis](#5-dependency-analysis)
6. [Data flow and storage](#6-data-flow-and-storage)
7. [Testing and reliability](#7-testing-and-reliability)
8. [Performance and scalability](#8-performance-and-scalability)
9. [Security analysis](#9-security-analysis)
10. [Development infrastructure](#10-development-infrastructure)
11. [Technical debt register](#11-technical-debt-register)
12. [Project maturity assessment](#12-project-maturity-assessment)
13. [Improvement roadmap](#13-improvement-roadmap)
14. [Inspection scope and limitations](#inspection-scope-and-limitations)

**Reading convention:** **Verified** means source, Git metadata or an observed command result. **Probe** means a controlled synthetic example run against this code, not a real user incident. **Risk** means a possible consequence of an identified code path, not a reproduced production failure. **Recorded** means claimed by a checked-in document, not independently witnessed. Scores, priorities, complexity and proposals are judgments. The issue IDs in §11 belong to this report, not to the repository's earlier `DS-*` register.

## 1. Project overview

The user problem is that a sequence of short videos is hard to remember or quantify. The extension turns distinct viewing encounters into local history, watch-time summaries, topic and emotional-category distributions, session timelines and optional reminders. A repeat encounter is a new event; retrying delivery of that same event is not. A **charged** label is an emotional category of the content, not a judgment about its viewer.

| Capability | State at this commit | Implementation or gate |
|---|---|---|
| Desktop Reels tracking | Implemented, enabled by default; English-oriented selectors, focus/visibility/idle gates, SPA handling and pause | `manifest.json:7`, `src/content/dom.ts:94`, `src/content/index.ts:100`, `src/shared/defaults.ts:7` |
| Local history and dashboard | Implemented: periods, daily stacks, trends, sessions, reviews, creator/tuning panels, diagnostics, three CSV exports and deletion | `src/popup/Popup.tsx:151`, `src/options/Options.tsx:122`, `src/options/Sessions.tsx:101`, `src/background/index.ts:376` |
| Standard/minimal collection and retention | Implemented. Standard, 30 days for new installs; 7/30/90 selectable. Minimal applies to new records, not an automatic purge of prior text. | `src/shared/defaults.ts:20`, `src/shared/settings.ts:106`, `src/background/minimize.ts:47`, `src/options/Options.tsx:735` |
| Rules classification and pattern detection | Implemented, lexicon v14. Logs decisions even when interruption is off. | `src/shared/lexicon.ts:32`, `src/shared/classifier.ts:338`, `src/background/detect.ts:127` |
| Active-time reminder and pattern interventions | Both implemented and off by default. Timer does not require baseline history. A soft block delays dismissal; it is not an enforced lockout. | `src/shared/defaults.ts:13`, `src/background/time-reminder.ts:14`, `src/content/overlay.ts:235` |
| On-device neural inference | Implemented and tested separately; opt-in build **and** runtime mode, not the default release. | `vite.config.ts:11`, `src/shared/settings.ts:127`, `src/background/classify.ts:16` |
| Offline research | Implemented CLI tooling for synthetic evaluation, annotation, replay and sequence analysis. No independent real-world accuracy demonstrated. | `scripts/eval-classifier.mjs:46`, `research/analyze.py:35`, `docs/research/EVALUATION.md:6` |
| Planned verification, not delivered evidence | Current live protocol, independent labels, real detector logs, clean installs across OSes, accessibility pass, beta and store decisions remain gates. | `docs/implementation/14_BLOCKERS_AND_DECISIONS.md:61`, `docs/validation/MANUAL_INSTAGRAM_TEST_PROTOCOL.md:3`, `docs/beta-acceptance.md:3` |

**Development stage.** The merge subject at `2c79d86` calls this a candidate. `package.json:3` and `manifest.json:4` agree; `CHANGELOG.md:3` explicitly says unreleased. The earlier release-gate document offers only a conditional private alpha and blocks public beta (`docs/implementation/12_RELEASE_GATES.md:21`). The current assessment is more conservative given H1–H3. No store listing, active deployment or current GitHub PR status is inferred from source.

**Stack.** Manifest V3, TypeScript/TSX, React DOM, CSS and HTML; IndexedDB through `idb`, Chrome extension APIs and browser DOM APIs. Node ESM/JavaScript runs Vite/CRXJS, packaging, evaluations, Vitest and Playwright. Python provides offline statistics. JSON, YAML, Markdown, a shell hook and binary assets support development. There is no application server, database service, mobile client or account system in this tree.

## 2. Repository structure

### Complete directory tree

Generated from the committed paths, including hidden configuration, checked-in evidence, fixtures and distribution artwork. `.git/`, installed dependencies, caches, model downloads, browser profiles, build/test products and this newly created report are not part of the 223-file baseline. The review found no additional untracked source files at the outset.

```text
Doomscroll/
├── .githooks/
│   └── pre-push
├── .github/
│   ├── dependabot.yml
│   └── workflows/
│       ├── ci.yml
│       └── sensitive-data.yml
├── .gitignore
├── .gitleaksignore
├── .nvmrc
├── .prettierignore
├── .prettierrc.json
├── CHANGELOG.md
├── LICENSE
├── PRIVACY.md
├── README.md
├── assets/
│   └── icons/
│       ├── icon128.png
│       ├── icon16.png
│       └── icon48.png
├── docs/
│   ├── INTERNALS.md
│   ├── PAPER.md
│   ├── architecture.md
│   ├── beta-acceptance.md
│   ├── beta-results-template.md
│   ├── beta-tester-guide.md
│   ├── browser-compatibility.md
│   ├── dom-notes.md
│   ├── images/
│   │   ├── how-it-works.gif
│   │   └── how-it-works.png
│   ├── implementation/
│   │   ├── 00_EXECUTIVE_SUMMARY.md
│   │   ├── 01_BASELINE_AND_VERIFICATION.md
│   │   ├── 06_DETECTOR_VALIDATION.md
│   │   ├── 08_SECURITY_PRIVACY_CHANGES.md
│   │   ├── 12_RELEASE_GATES.md
│   │   ├── 13_UPDATED_SCORECARD.md
│   │   ├── 14_BLOCKERS_AND_DECISIONS.md
│   │   ├── IMPLEMENTATION_INDEX.md
│   │   ├── ISSUE_REGISTER.md
│   │   ├── ISSUE_STATUS.json
│   │   └── evidence/
│   │       ├── bench-after.txt
│   │       ├── detector-1.2.0.txt
│   │       ├── detector-legacy.json
│   │       ├── detector-legacy.txt
│   │       ├── detector-new.json
│   │       ├── detector-new.txt
│   │       ├── eval-synthetic-demo.txt
│   │       ├── manifest-summary.txt
│   │       └── package-size.txt
│   ├── live-capture-2026-10-30.md
│   ├── live-check-2026-10-30.md
│   ├── live-session-protocol.md
│   ├── release-readiness.md
│   ├── research/
│   │   ├── ANNOTATION_GUIDELINES.md
│   │   ├── ETHICS.md
│   │   └── EVALUATION.md
│   ├── security.md
│   ├── store-listing.md
│   └── validation/
│       └── MANUAL_INSTAGRAM_TEST_PROTOCOL.md
├── e2e/
│   └── extension.spec.mjs
├── eslint.config.js
├── manifest.json
├── package-lock.json
├── package.json
├── playwright.config.mjs
├── public/
│   └── MODEL-LICENSE.txt
├── research/
│   ├── README.md
│   ├── analyze.py
│   ├── doomscroll_research/
│   │   ├── __init__.py
│   │   ├── metrics.py
│   │   ├── permutation.py
│   │   └── synthetic.py
│   ├── requirements.txt
│   ├── synthetic/
│   │   └── SYNTHETIC-labeled-example.json
│   └── tests/
│       └── test_metrics.py
├── scripts/
│   ├── check-sensitive.mjs
│   ├── eval-benchmark.mjs
│   ├── eval-classifier.mjs
│   ├── eval-model.mjs
│   ├── eval-reviews.mjs
│   ├── eval.mjs
│   ├── lib/
│   │   ├── build-variant.mjs
│   │   ├── metrics.mjs
│   │   ├── sheet.mjs
│   │   └── store-permissions.mjs
│   ├── model-assets.json
│   ├── package.mjs
│   ├── pick-to-label.mjs
│   ├── prepare-model.mjs
│   ├── replay-detection.mjs
│   ├── simulate-detector.mjs
│   ├── store-assets.mjs
│   └── verify-package.mjs
├── src/
│   ├── background/
│   │   ├── aggregator.ts
│   │   ├── classify.ts
│   │   ├── db.ts
│   │   ├── detect.ts
│   │   ├── index.ts
│   │   ├── intervene.ts
│   │   ├── minimize.ts
│   │   ├── model.ts
│   │   ├── reclassify.ts
│   │   ├── session.ts
│   │   └── time-reminder.ts
│   ├── build-flags.d.ts
│   ├── content/
│   │   ├── dom.ts
│   │   ├── dwell-timer.ts
│   │   ├── extractor.ts
│   │   ├── hud.ts
│   │   ├── idle.ts
│   │   ├── index.ts
│   │   ├── layout-warning.ts
│   │   ├── main-world.ts
│   │   ├── navigate.ts
│   │   ├── overlay.ts
│   │   └── reminder-message.ts
│   ├── model/
│   │   ├── index.html
│   │   └── index.ts
│   ├── options/
│   │   ├── Alerts.tsx
│   │   ├── DayStacks.tsx
│   │   ├── DetectionLogPanel.tsx
│   │   ├── ExtractionHealthPanel.tsx
│   │   ├── Options.tsx
│   │   ├── ReelReview.tsx
│   │   ├── Sessions.tsx
│   │   ├── TuningPanel.tsx
│   │   ├── index.html
│   │   ├── main.tsx
│   │   └── options.css
│   ├── popup/
│   │   ├── Popup.tsx
│   │   ├── TrendChart.tsx
│   │   ├── index.html
│   │   ├── main.tsx
│   │   └── popup.css
│   └── shared/
│       ├── aggregation.ts
│       ├── break.ts
│       ├── caption.ts
│       ├── classifier.ts
│       ├── client.ts
│       ├── csv.ts
│       ├── defaults.ts
│       ├── deliver-view.ts
│       ├── desktop-notification.ts
│       ├── format.ts
│       ├── health.ts
│       ├── insights.ts
│       ├── intervene.ts
│       ├── lexicon.ts
│       ├── measurement.ts
│       ├── messages.ts
│       ├── model-labels.ts
│       ├── palette.ts
│       ├── patterns.ts
│       ├── pending-views.ts
│       ├── review.ts
│       ├── serial.ts
│       ├── settings.ts
│       ├── storage-health.ts
│       ├── taxonomy.ts
│       ├── time-reminder.ts
│       ├── time.ts
│       ├── tuning.ts
│       └── types.ts
├── store-assets/
│   ├── README.md
│   ├── dashboard-demo.png
│   ├── doomscroll-store-icon.png
│   └── settings-demo.png
├── tests/
│   ├── aggregation.test.js
│   ├── aggregator.test.js
│   ├── background-intervene.test.js
│   ├── background-router.test.js
│   ├── break.test.js
│   ├── build-variant.test.js
│   ├── classifier-challenge.test.js
│   ├── classifier-completeness.test.js
│   ├── classifier.test.js
│   ├── client.test.js
│   ├── content-intervene.test.js
│   ├── content-orchestrator-edges.test.js
│   ├── content-orchestrator.test.js
│   ├── csv.test.js
│   ├── dashboard-a11y.test.js
│   ├── db-migration.test.js
│   ├── db.test.js
│   ├── deliver-view.test.js
│   ├── delivery-alarm.test.js
│   ├── detect.test.js
│   ├── detector-calibration.test.js
│   ├── dom.test.js
│   ├── dwell-timer.test.js
│   ├── extractor.test.js
│   ├── fixtures/
│   │   ├── README.md
│   │   ├── model/
│   │   │   ├── benchmark-dev.json
│   │   │   ├── benchmark-holdout.json
│   │   │   └── examples.json
│   │   └── reelFeed.js
│   ├── format.test.js
│   ├── health.test.js
│   ├── hud.test.js
│   ├── idle.test.js
│   ├── insights.test.js
│   ├── intervene.test.js
│   ├── label-tool.test.js
│   ├── layout-warning.test.js
│   ├── main-world.test.js
│   ├── metrics.test.js
│   ├── model.test.js
│   ├── overlay.test.js
│   ├── patterns.test.js
│   ├── pending-views.test.js
│   ├── pipeline.test.js
│   ├── reclassify.test.js
│   ├── reminder-message.test.js
│   ├── review.test.js
│   ├── security-check.test.js
│   ├── security-regression.test.js
│   ├── session.test.js
│   ├── settings.test.js
│   ├── storage-health.test.js
│   ├── store-permissions.test.js
│   ├── taxonomy-consistency.test.js
│   ├── time-reminder-worker.test.js
│   ├── time-reminder.test.js
│   └── tuning.test.js
├── tools/
│   └── label.html
├── tsconfig.json
└── vite.config.ts
```

### Navigation guide

For a first change, read `manifest.json:14` for the browser contexts, `src/shared/types.ts:30` for the stored object, `src/shared/messages.ts:27` for the protocol, and `tests/pipeline.test.js:130` for an executable cross-section. Then follow the subsystem concerned. The 70 tracked `src/` files include 64 non-declaration TS/TSX modules, one ambient declaration, three HTML shells and two stylesheets.

| Location | Responsibility and important files |
|---|---|
| Root configuration | `manifest.json` is the source extension descriptor. `package.json` defines commands, engines and ranges; `package-lock.json` pins the graph. `vite.config.ts` transforms the manifest and defines test/build behavior. `tsconfig.json` controls strict checking and aliases. `eslint.config.js`, `.prettierrc.json`, `.prettierignore`, `.nvmrc` and `playwright.config.mjs` define the local tool contract. |
| Root documentation | `README.md` is the user/developer guide; `CHANGELOG.md` separates candidate changes; `PRIVACY.md` describes data handling. `LICENSE` is a project-specific all-rights-reserved notice, not the third-party model license. |
| `.github/`, `.githooks/`, ignore files | CI, history scanning, update schedules and an opt-in push guard. `.gitignore` excludes local exports, credentials, generated weights and test output; `.gitleaksignore` contains three narrowly scoped checksum exceptions. |
| `assets/icons/`, `public/`, `store-assets/` | Extension icons; model-only license and preparation destination; separate store icon, synthetic dashboard/settings images and regeneration instructions. The default build disables Vite's public directory (`vite.config.ts:18`). |
| `src/content/` | `main-world.ts` reads page internals; `dom.ts` locates containers; `extractor.ts` snapshots metadata; `dwell-timer.ts` and `idle.ts` measure exposure. `index.ts` orchestrates. `hud.ts`, `layout-warning.ts`, `overlay.ts`, `reminder-message.ts` and `navigate.ts` handle diagnostics, prompts, validation and leaving the feed. |
| `src/background/` | `index.ts` routes requests and alarms. `db.ts` owns persistence primitives, `session.ts` identity, `aggregator.ts` rollups, `minimize.ts` pseudonyms, `classify.ts` and `model.ts` inference, `reclassify.ts` migration, `detect.ts` statistics/logging, `intervene.ts` and `time-reminder.ts` delivery. |
| `src/shared/` | Types and messaging (`types`, `messages`, `client`); policy/configuration (`defaults`, `settings`); delivery (`serial`, `deliver-view`, `pending-views`); diagnostics (`health`, `storage-health`); measurement and rollups (`time`, `measurement`, `aggregation`); labeling (`caption`, `taxonomy`, `lexicon`, `classifier`, `model-labels`, `review`); detection/action (`patterns`, `intervene`, `break`, `time-reminder`, `desktop-notification`); presentation/export (`insights`, `tuning`, `palette`, `format`, `csv`). Some shared code uses Chrome APIs; the directory is not a pure library. |
| `src/popup/`, `src/options/` | Both have an HTML fallback, React `main.tsx` and CSS. `Popup.tsx` and `TrendChart.tsx` summarize recent activity. `Options.tsx` coordinates settings, permission and data actions; `Alerts`, `DayStacks`, `DetectionLogPanel`, `ExtractionHealthPanel`, `TuningPanel`, `Sessions` and `ReelReview` render the detailed views. |
| `src/model/`, `src/build-flags.d.ts` | Offscreen HTML and inference listener for the model variant. Ambient declaration for Vite's compile-time flag; it does not turn on the model. |
| `scripts/` build and checks | `lib/build-variant.mjs` derives permissions/CSP, `model-assets.json` pins five model files, `prepare-model.mjs` verifies and stages them, `lib/store-permissions.mjs` checks scope, `package.mjs` validates/stages/zips, `verify-package.mjs` compares two builds, `store-assets.mjs` renders demos, `check-sensitive.mjs` checks working files/history. |
| `scripts/` evaluation and `tools/` | `lib/sheet.mjs` parses CSV and bundles real TS modules; `lib/metrics.mjs` computes reports, intervals and agreement. `eval.mjs` and `pick-to-label.mjs` support legacy sheets; `tools/label.html` is a standalone browser labeler. `eval-reviews.mjs` scores review exports; `eval-model.mjs` is a smoke test; `eval-benchmark.mjs` uses fictional splits; `eval-classifier.mjs` freezes and scores labeled sets; `simulate-detector.mjs` generates feeds; `replay-detection.mjs` replays exports. These are not interchangeable protocols. |
| `research/` | `analyze.py` reads exports or synthetic rows; `doomscroll_research/__init__.py` establishes the package, `metrics.py` computes descriptive measures, `permutation.py` tests sequence order, `synthetic.py` generates data. `requirements.txt` declares pytest; `tests/test_metrics.py` exercises library functions. `synthetic/` holds a labeled example, not real user data. |
| `tests/`, `e2e/` | 52 Vitest suites and five fixture files, including DOM geometry stubs and model examples. `e2e/extension.spec.mjs` drives an extracted ZIP in new Chromium profiles. See §7 for coverage by layer. |
| `docs/` | `architecture.md` and `INTERNALS.md` describe design; `PAPER.md` is historical research with an evidence caveat. `dom-notes.md`, the October live notes and the two protocol generations explain extraction. Compatibility, release, security, store and beta documents guide manual checks. `images/` contains the walkthrough. |
| `docs/implementation/`, `docs/research/`, `docs/validation/` | Implementation index, baseline, detector study, safeguards, earlier gate/scorecard and blocker records, issue register plus JSON, and historical evidence snapshots. Research documents define annotation, ethics and evaluation; the 1.3.0 manual protocol supersedes the old live checklist. |

**Organization findings.** No two tracked files at `HEAD` shared an identical Git blob. The two icon locations, static/animated walkthroughs and legacy/new detector results have different purposes; there is no evidence to delete them. Keep dated evidence but distinguish it from instructions (M9). The production options page imports the worker DB adapter (M8). The loose historical analysis helpers and duplicate constants are candidates for consolidation (L1–L3), not proof that their files are unused. `git ls-files -s` shows `assets/icons/icon128.png` is executable unlike the other icons; packaging normalizes this (`scripts/package.mjs:189`), so this is metadata only.

## 3. System architecture

This is one extension split across isolated browser execution contexts. The worker is an event-driven coordinator, not an always-running service. Shared pure functions calculate most decisions; adapters collect DOM data, call Chrome APIs and transact with IndexedDB. The model build adds an offscreen context rather than loading inference into Instagram's page.

```mermaid
flowchart LR
  subgraph IG[Instagram tab]
    Page[Page DOM and React tree] --> Main[MAIN bridge]
    Main -->|attributes| DOM[Shared DOM]
    Page --> DOM
    DOM --> Isolated[Isolated content controller]
    Isolated --> UI[HUD and prompts]
  end
  subgraph Ext[Extension contexts]
    Popup[Toolbar popup] <-->|runtime messages| Worker[MV3 service worker]
    Options[Options dashboard] <-->|runtime messages| Worker
    Worker <-->|model build only| Offscreen[Offscreen inference]
    Worker --> Core[Rules and detector]
  end
  Isolated -->|view, health, time, response| Worker
  Worker -->|tab probes and prompts| Isolated
  Worker --> Notifications[Chrome notifications]
  Alarms[Chrome alarms] --> Worker
  Isolated <-->|settings and queue| Local[(chrome.storage.local)]
  Worker <--> Local
  Worker <--> IDB[(IndexedDB)]
  IDB -->|read-only reel cursor| Options
  Options -->|explicit CSV download| Offline[Local review and research tools]
```

**Boundaries.** The two content worlds share attributes, not extension privileges. The page provides signals, not trusted commands. The privileged UI speaks to the router using `chrome.runtime.sendMessage`; worker-to-tab probes and prompts use `chrome.tabs.sendMessage`. A separate target selects the offscreen listener. `chrome.storage.onChanged` propagates settings, break, timer and pending-key changes. The browser calls install/startup/alarm handlers independently of the page. These arrows are logical paths, not a single atomic transaction.

### Data-flow diagram

```mermaid
sequenceDiagram
  participant Tab as Content script
  participant Local as Local storage
  participant SW as Service worker
  participant DB as IndexedDB
  participant View as Dashboard
  Tab->>Tab: Finalize focused dwell, assign event UUID
  par Durable backup
    Tab->>Local: Save event or textless copy
  and Immediate delivery
    Tab->>SW: REEL_VIEW_LOGGED with full in-memory input
  end
  SW->>Local: Read settings and discard cutoff
  SW->>DB: Check event ID
  alt New eligible event
    SW->>SW: Classify, enter history queue, recheck policy
    SW->>SW: Resolve session and minimize if selected
    SW->>DB: Commit event and session in one transaction
  else Previously recorded event
    SW->>SW: Reuse stored event, do not increment session
  end
  SW->>Local: Mark affected dates, schedule flush, remove backup
  opt Insert or eligible fresh live retry
    SW->>DB: Read session window, earlier history and prior days
    SW->>SW: Evaluate gates, log only on insertion
    opt Fresh eligible tab and decision to act
      SW->>Tab: Readiness check or prompt
    end
  end
  SW-->>Tab: Acknowledge accepted view
  View->>SW: GET_STATS
  SW->>DB: Rebuild today and read day range
  SW-->>View: Aggregates
```

This shows the accepted path. Disabled/pre-cutoff views are discarded; invalid input fails. Both outgoing calls start before either is awaited (`src/shared/deliver-view.ts:10`); a pending-only recovery has no live sender. A successful response means the event was accepted, not that the detector ran successfully, the user saw a notification, or every summary is current.

### Architectural trade-offs

- **Single history writer, multiple queues.** `src/background/index.ts:69` and `src/background/index.ts:481` split capture, history and timer work. Expensive classification precedes the history lock. Settings reads and selected reports bypass it. This preserves responsiveness but allows reports to see different snapshots. `src/shared/serial.ts:2` chains promises and recovers the chain after rejection; it is not a durable lock across worker restarts.
- **Transactional core, eventual projections.** Event/session writes are atomic. Settings, dirty-day markers, delivery receipts, alarms, decisions and aggregates are separate operations. The event log can outlive an interrupted projection or failed side effect. Migration, replay and maintenance are part of normal operation, not exceptional utilities.
- **Two thresholds for action.** A statistical flag can exist without a long streak or permission to interrupt. A time reminder is independent of the classifier. Keeping these paths separate prevents an enabled timer from implying emotional monitoring prompts.
- **Compile-time isolation.** `scripts/lib/build-variant.mjs:13` and `vite.config.ts:18` keep optional assets and permissions out of the default artifact. This is not installation-time dependency isolation: npm still resolves the model graph.

## 4. Codebase analysis

### Execution path from activation to output

1. **Boot and recovery.** Chrome loads the module worker and two `document_idle` scripts on `www.instagram.com` (`manifest.json:14`, `manifest.json:18`). On worker evaluation, maintenance alarms, pending recovery and lexicon migration start (`src/background/index.ts:584`). Installation opens options for new users, schedules pruning and backfills missing summaries. Startup retries pending views; an alarm dispatches delivery, pruning or aggregation (`src/background/index.ts:595`, `src/background/index.ts:640`, `src/background/index.ts:646`). The popup and options HTML mount independent React roots (`src/popup/main.tsx:8`, `src/options/main.tsx:8`).
2. **Find a Reel.** `startOnTrackingSurface` defers a private-route start until same-document navigation. `isTrackingSurface` excludes `/direct` and `/accounts` and their descendants; it is not a Reels-only URL allowlist (`src/content/dom.ts:94`). `findReelContainers` starts with English ARIA player labels and uses video fallbacks on Reel paths. It walks up to 12 ancestors, stopping at multi-player boundaries; author presence plus usable geometry wins, then viewport-height similarity. `activeReelContainer` prefers the midpoint, otherwise the greatest visible vertical span (`src/content/dom.ts:128`, `src/content/dom.ts:202`, `src/content/dom.ts:262`).
3. **Resolve identity.** The MAIN script discovers a React fiber key and walks up to 120 levels per candidate with a visited set. It reads a media code or converts a numeric media ID; it publishes attributes and aggregate bridge status (`src/content/main-world.ts:38`, `src/content/main-world.ts:85`, `src/content/main-world.ts:124`). The isolated extractor checks shape and source marker, otherwise uses an author/video-basename composite, sometimes just `unknown` plus a separator. It snapshots caption, completeness, tags, audio attribution and creator, then reconciles late hydration versus container reuse (`src/content/extractor.ts:236`, `src/content/extractor.ts:261`, `src/content/extractor.ts:336`, `src/content/extractor.ts:476`). A shortcode is not a unique event ID.
4. **Measure, don't infer attention.** `createDwellTracker` closes the previous target and banks eligible intervals across local midnights. It rejects less than 250 ms, caps a view at ten minutes and finalizes a long pause on resume after two minutes (`src/content/dwell-timer.ts:12`, `src/content/dwell-timer.ts:77`, `src/content/dwell-timer.ts:136`). `focusedExposure` requires focus, visibility, non-idle state, no overlay and no active break. The 90-second idle boundary can undercount passive watching. Measurement v2 distinguishes at least 3,000 ms as sustained; absent version means legacy (`src/content/index.ts:100`, `src/content/idle.ts:13`, `src/shared/measurement.ts:17`). Page hide flushes, whereas a tracking stop discards the open view (`src/content/index.ts:353`, `src/content/index.ts:750`).
5. **Deliver and commit.** `reportView` clamps metadata, assigns a UUID and an unassigned-session sentinel, then starts a backup and live message together (`src/content/index.ts:279`). The router validates the event, checks settings and deletion cutoff, looks up the ID and classifies new input. Inside `serializeHistory` it rechecks policy, resolves the session, optionally minimizes, and calls `recordReelViewOnce` (`src/background/index.ts:148`, `src/background/db.ts:161`). `currentSessionId` shares state across tabs, uses a two-minute configurable gap by default and can search for an older nearby session for delayed views (`src/background/session.ts:52`, `src/background/db.ts:358`).
6. **Project and decide.** The worker marks dates dirty before forgetting the backup, then runs detection. An exception here is logged but does not undo the saved event (`src/background/index.ts:201`, `src/background/index.ts:221`). Consecutive equivalent decisions are coalesced, preserving the initial `at`, updating `lastAt` and the latest measurements, and incrementing `occurrences` (`src/background/detect.ts:39`, `src/background/detect.ts:221`). A log row is **not** one independent trial per exposure. Recovered inputs with no live tab cannot interrupt a different tab. A fresh duplicate can re-evaluate without adding another detection log record.
7. **Act or display.** A live message must be from an eligible tab, not future-dated and less than 60 seconds old to attempt a pattern action (`src/background/index.ts:211`). The worker writes an intent before delivery, records confirmed delivery separately, and tracks accepted/bypassed outcomes. Options and popup request derived summaries; details are fetched when a session expands. Exports and manual reviews are explicit user actions, not an automatic training loop.

### Classifier, detector and intervention semantics

| Stage | How the decision is made | Source |
|---|---|---|
| Normalize and score | Separate caption prose, subject hashtags and soundtrack. Discovery tags are excluded. Lexicon v14 covers seven emotional categories and fourteen topics. Hashtag, phrase, word and emoji weights are 3/2/1/1; audio evidence is discounted. Negation, commercial cues and ambiguity affect scoring. | `src/shared/caption.ts:31`, `src/shared/taxonomy.ts:22`, `src/shared/lexicon.ts:32`, `src/shared/classifier.ts:51`, `src/shared/classifier.ts:134` |
| Commit a label | No usable signal can yield `null` (unclassified); readable but inconclusive text can yield `neutral`. A truncated weak emotional hit needs corroboration or a topic fallback; it can abstain. Applied confidence discounts include ×0.75 for truncation and a 0.4 unauthored cap. Scores are heuristic, not probabilities. Review dimensions are computed independently. | `src/shared/classifier.ts:338`, `src/shared/classifier.ts:379`, `src/shared/classifier.ts:470`, `src/shared/classifier.ts:494` |
| Optional model | `local-ml` sends the input to a local q8 zero-shot pipeline. Model text excludes audio and is capped at 600 characters. Language guards, 20-second reply timeout and rules fallback limit failure impact. The model listener serializes work, caches the pipeline and schedules disposal after 60 seconds idle. A non-neutral rules result takes precedence in the hybrid. | `src/background/classify.ts:10`, `src/background/model.ts:21`, `src/model/index.ts:13`, `src/model/index.ts:31`, `src/shared/model-labels.ts:33`, `src/shared/model-labels.ts:100` |
| Establish the baseline | Last 14 local dates excluding today, at least seven nonempty days and 20 charged exposures. The distribution uses a seven-day half-life; sample gates use pooled counts. A 60-day comparison is logged, not the gating baseline. | `src/shared/patterns.ts:30`, `src/shared/patterns.ts:507`, `src/background/detect.ts:72`, `src/background/detect.ts:139` |
| Assess a window | Newest 30 encounters **in this session** by default, minimum eight classified and five charged. Among charged labels, the leader needs at least 60% share and 1.5× its baseline share, and must be watched. Defaults: sad, breakup, anxious, angry. An absent baseline share gives an infinite ratio, not automatic approval. | `src/shared/defaults.ts:36`, `src/shared/patterns.ts:568`, `src/shared/patterns.ts:621`, `src/shared/patterns.ts:651` |
| Check concentration | The significance step uses **all classified** exposures, not just charged ones. Up to 120 earlier events inform charged-category clustering; insufficient pairs give zero discount. Effective counts enter a beta-binomial tail with a comparison multiplier; default cutoff 0.01. This per-decision cutoff does not imply 1% of sessions will flag. | `src/background/detect.ts:151`, `src/shared/patterns.ts:249`, `src/shared/patterns.ts:305`, `src/shared/patterns.ts:358`, `src/shared/patterns.ts:663` |
| Choose an action | A streak skips `null` but stops at a different non-null label. Long runs can extend beyond the window. A flag, enabled intervention, earned level, no active break and session/cooldown checks are all needed. Defaults: notify at 5, overlay at 10, soft block at 20; cooldowns 10/20/30 minutes. The last level delays dismissal 10 seconds. | `src/background/detect.ts:81`, `src/shared/patterns.ts:696`, `src/shared/intervene.ts:92`, `src/shared/intervene.ts:184`, `src/shared/defaults.ts:46`, `src/content/overlay.ts:28` |
| Deliver, snooze or leave | Pattern delivery reserves a one-minute retry interval before sending. Timer samples use five-second periods and merge recent overlaps across tabs. When due, the timer checks readiness, tries a desktop notification, then an in-feed prompt if needed. Snooze adds five minutes. Accepted breaks last 15 minutes; the user can end one early. | `src/background/intervene.ts:108`, `src/shared/time-reminder.ts:3`, `src/shared/time-reminder.ts:43`, `src/background/time-reminder.ts:37`, `src/shared/break.ts:18`, `src/content/index.ts:536` |

### Coupling, cohesion and unused paths

The main abstractions are functions, closures and interfaces, not a class hierarchy. `DwellTracker<T>` encapsulates a state machine, `DoomscrollDB` is a typed `DBSchema`, and `ExtensionMessage`, `MessageResponses` and `HandlerMap` correlate payloads and results (`src/content/dwell-timer.ts:51`, `src/background/db.ts:32`, `src/shared/messages.ts:27`, `src/background/index.ts:120`). The typed client unwraps success or throws on failure/no response (`src/shared/client.ts:15`). Not all tab probes use these types; `TIME_REMINDER_READY`, `SHOW_TIME_REMINDER` and `PATTERN_REMINDER_READY` have separate listeners (`src/content/index.ts:631`).

**Static graph measurement.** Parsed the 64 non-declaration TS/TSX modules with the locked TypeScript compiler. Counted unique source-to-source static import/re-export targets per file after resolving relative and `@shared` paths, ignoring explicitly type-only declarations, CSS, external packages and messages. There were **157 directed edges and no cycles** under this definition. This is not a bundled-size analysis or a proof that all exported functions are called.

| From | Same subsystem | To shared | Other internal destinations |
|---|---:|---:|---|
| Background | 19 | 40 | None |
| Content | 12 | 10 | None |
| Model | 0 | 2 | None |
| Options | 8 | 28 | One: `src/options/Options.tsx:10` → `src/background/db.ts:73` |
| Popup | 2 | 12 | None |
| Shared | 23 | — | None |

`shared/time` and `shared/taxonomy` each have nine incoming edges; `background/db` and `shared/aggregation` have seven each. The largest fan-outs are the worker entry (21), options controller (19), content entry (16) and popup (12). Most domain logic has a clear boundary. Orchestration is less cohesive: 670 lines of worker routing/maintenance, 768 lines of content lifecycle and 774 lines of settings/data/UI coexist with narrowly scoped modules. These counts include comments and blank lines. See M8 and L1–L3 before removing code: a test-only caller, a compatibility path and an unreachable file are different things.

## 5. Dependency analysis

**Source of record:** `package.json:23` and `package.json:29` declare four production and 19 development dependencies. Lockfile v3 has 403 non-root package entries, all with npm registry resolutions and integrity metadata in this snapshot. The platform-specific isolated install added 331 packages. These counts describe different scopes, not missing dependencies. `npm ls --depth=0` resolved every direct dependency; it also labeled `@emnapi/runtime` and `@img/sharp-wasm32` extraneous on this installation. Both appear in the lockfile; the build did not fail. No direct dependency was demonstrably unused across **all** workflows.

The table records this run of `npm outdated --json` (December 14 UTC), not a permanent recommendation. **Wanted** means allowed by the declared range; **latest** is the registry result then. `=` means the same as locked; `—` means not listed as outdated. Nineteen direct packages were listed, ten with in-range updates. Major-version gaps alone are not security findings.

| Package | Locked | Wanted | Latest reported | Why present / scope |
|---|---|---|---|---|
| `@huggingface/transformers` | 4.3.2 | — | — | Exact pin. Offscreen zero-shot pipeline and Node model tools; not required by the shipped rules code (`src/model/index.ts:1`). |
| `idb` | 8.0.3 | 8.0.4 | 8.0.4 | Typed IndexedDB operations, cursors and transaction completion (`src/background/db.ts:9`). |
| `react` | 18.3.1 | = | 19.3.1 | Component state, hooks and JSX runtime. |
| `react-dom` | 18.3.1 | = | 19.3.1 | React roots for popup and options (`src/options/main.tsx:2`). |
| `@crxjs/vite-plugin` | 3.0.0 | — | — | Extension manifest, loaders and extension assets. |
| `@eslint/js` | 9.39.5 | = | 10.0.1 | Recommended JavaScript rules for the flat config. |
| `@playwright/test` | 1.64.1 | 1.66.0 | 1.66.0 | Bundled extension tests and store screenshot generation. |
| `@types/chrome` | 0.2.0 | 0.2.9 | 0.3.10 | Extension APIs, including messages and service worker events. |
| `@types/node` | 22.20.5 | 22.20.8 | 26.6.12 | Build/configuration Node types; align with chosen Node major. |
| `@types/react` | 18.3.31 | 18.3.32 | 19.3.3 | JSX, hook and React component types. |
| `@types/react-dom` | 18.3.7 | = | 19.3.0 | DOM renderer declarations; upgrade with React. |
| `@vitejs/plugin-react` | 5.2.0 | = | 6.3.1 | Vite React integration. |
| `@vitest/coverage-v8` | 5.0.5 | 5.1.2 | 5.1.2 | V8 coverage provider; move together with Vitest. |
| `esbuild` | 0.28.2 | — | — | Also used directly to load source TS in offline scripts (`scripts/lib/sheet.mjs:71`). |
| `eslint` | 9.39.5 | = | 10.17.0 | Lint CLI; locked version carries a deprecation notice. |
| `fake-indexeddb` | 6.2.5 | 6.2.9 | 6.2.9 | Synthetic database for migration, worker and pipeline tests. |
| `globals` | 16.5.0 | = | 17.15.0 | Browser, extension, Node and test globals (`eslint.config.js:30`). |
| `jsdom` | 25.0.1 | = | 29.1.1 | Default Vitest browser-like DOM; not a layout engine. |
| `prettier` | 3.8.4 | 3.10.3 | 3.10.3 | Developer formatter, not shipped. |
| `typescript` | 5.9.3 | = | 7.0.2 | Strict static checking, no emit. |
| `typescript-eslint` | 8.75.0 | — | — | Parser and recommended TS lint rules. |
| `vite` | 7.3.7 | 7.3.8 | 8.4.2 | Build/dev orchestration; test compatibility with CRXJS before a major change. |
| `vitest` | 5.0.5 | 5.1.2 | 5.1.2 | Runs the JavaScript test suites importing actual TS modules. |

**Compatibility and reproducibility.** `package.json:50` accepts Node 22.12+ on 22, or any version from 24. Locked Vitest excludes 25 (`package-lock.json:5490`). `.nvmrc:1` and both workflows select 22, not an exact patch. `minimatch` and `css-what` are overridden globally (`package.json:53`); the installed tree resolves 11.0.13 under lint tooling and 8.1.0 through CRXJS → HTML parser → selector engine. Re-check those overrides on major upgrades. The lock flags ESLint and jsdom's transitive `whatwg-encoding` as deprecated (`package-lock.json:3458`, `package-lock.json:5598`).

**Optional in the artifact, not in npm.** Transformers brings tokenizers, Jinja, Sharp, `onnxruntime-node` 1.30.0 and `onnxruntime-web` 1.31.0-dev.20260914-8d85527a0 (`package-lock.json:1157`, `package-lock.json:4534`, `package-lock.json:4551`). The preparation script copies asyncify files from a transitive top-level `node_modules` path (`scripts/prepare-model.mjs:36`). A different installer layout could break that assumption. npm classifies more as production dependencies than the default ZIP actually ships. The rules artifact was checked, not assumed model-free from a flag alone.

**Non-npm prerequisites.** Chrome APIs and Instagram's DOM are platform contracts. Local release/test tooling needs Node/npm, Git, a compatible `zip` executable, browser extraction support and a Playwright Chromium installation. The model build additionally retrieves versioned public assets and checks their SHA-256 values. Python analysis uses only the standard library; `research/requirements.txt:2` allows `pytest>=8` without a lock. No Docker image or server service is required by the supplied workflows.

## 6. Data flow and storage

### Persistence map

`doomscroll` IndexedDB schema version **6** is declared at `src/background/db.ts:21` and `src/background/db.ts:32`. `getDB` caches the open promise and clears it after failure/termination. Upgrade creates missing stores and the two newer event indexes conditionally (`src/background/db.ts:73`). The schema and TS types do not enforce relational foreign keys.

| Store; primary key | Indexes and value | Consistency and lifetime |
|---|---|---|
| `reelEvents`; `id` | `by-startedAt`, `by-session`, compound `by-session-time` and multi-entry `by-capture-day`. `ReelEvent` adds label, confidence, subtags, optional model details, review and capture dates to the input (`src/shared/types.ts:30`). | Canonical raw view. `recordReelViewOnce` returns the existing event on retry. Pruning uses start time. Review disappears with its event. |
| `sessions`; `id` | `by-startedAt`. Bounds, count, summed dwell and nullable dominant category (`src/shared/types.ts:72`). | Updated with the event in one read/write transaction (`src/background/db.ts:166`). Empty old sessions are deleted. Surviving cached totals can span pruned data; UI counts/duration are recomputed from survivors, bounds are not (`src/shared/insights.ts:275`). |
| `dailyAggregates`; `date` | Local `YYYY-MM-DD`, total encounters/minutes, pace, longest wall-clock span, category counts and optional sustained/unique/legacy counts (`src/shared/types.ts:81`). | Derived and deliberately retained beyond raw expiry. Manual clear removes it. Days no longer backed by raw rows cannot be fully rebuilt. |
| `detectionLog`; `id` | `by-at`. Decision, session, category, share, baseline, ratio, streak, reason, samples, significance, clustering and action context (`src/shared/types.ts:156`). | Consecutive equivalent outcomes share a row. List ordering and expiry use initial `at`, not `lastAt` (`src/background/db.ts:421`, `src/background/db.ts:515`). |
| `interventionLog`; `id` | `by-at`. Attempt, level, delivery, outcome, response and break timestamps (`src/shared/types.ts:233`). | Intent can exist without confirmed delivery. Only pending outcomes transition through the standard response handler (`src/background/intervene.ts:203`). Timer state is separate. |

**Local key/value state** uses `chrome.storage.local`, not web-page local storage or a remote database. The common prefix is `doomscroll:`. Individual groups have different lifetimes:

| Keys after the prefix | Producer and lifecycle |
|---|---|
| `settings` | Defaults merged on read; known keys, bounded numbers, valid choices and ordered intervention levels on write (`src/shared/settings.ts:35`, `src/shared/settings.ts:149`). Settings survive history deletion. |
| `pendingView:<id>`, `discardViewsBefore` | One per-event backup with `queuedAt`. Readers remove invalid/expired copies; intended maximum accepted age 24 hours, not a hard physical erasure timer. Pause/clear sets an inclusive start-time cutoff and clears pending keys (`src/shared/pending-views.ts:118`, `src/background/index.ts:301`). |
| `session`, `dirtyDays` | Current cross-tab session and dates awaiting projection (`src/background/session.ts:17`, `src/background/aggregator.ts:26`). |
| `pseudonymSecret` | Random 32-byte local signing key. HMAC-SHA-256 over a recognized identity, first 16 bytes encoded for a `p:` pseudonym; unresolved identities use a placeholder. Cleared with history and recreated on demand (`src/background/minimize.ts:23`, `src/background/index.ts:425`). |
| `extractionHealth`, `storageFailure` | Decayed counts, channel/bridge status and a bounded failure message. Coverage of extraction is distinct from successful persistence (`src/shared/health.ts:158`, `src/shared/storage-health.ts:49`). |
| `interventionState`, `interventionRetryAfter`, `break`, `timeReminder` | Cooldowns, per-session fired levels, retry time, cross-tab break and active-time budget. Pause or a timer change resets the timer; history clear also removes these other keys (`src/background/index.ts:298`, `src/background/index.ts:411`). |
| `lexiconVersionWithSummaries`, `reclassifyProgress` | Migration version and `(startedAt, id)` cursor, separate from settings. Not in the explicit history-clear list. The progress key is normally removed at completion (`src/background/reclassify.ts:194`, `src/background/reclassify.ts:249`). |

### Data contracts and lifecycle details

- **Input contract.** `isNewReelEvent` checks bounded IDs, finite ordered times, watch time ≤ elapsed and ≤ 600,000 ms, day-key shape and matching summed allocations, text limits and tag cardinality (`src/shared/pending-views.ts:11`). The producer clamps before sending. This is structural validation, not a closed-field schema or proof that a date exists. The worker stamps measurement version, derives classification and clears incoming review on a new row (`src/background/index.ts:172`, `src/background/db.ts:176`).
- **Privacy transform.** In minimal mode the pending copy drops page text and identity immediately under the cached policy; the live worker still needs the input in memory. It strips text, original identity and subtags before persistence. Timings, calendar, event/session IDs, allowed classification fields and pseudonym can remain. A textless-only recovery waits 60 seconds for the full live message; if it never arrives, duration can survive without the label or stable identity (`src/shared/pending-views.ts:81`, `src/background/index.ts:512`). A policy switch also triggers best-effort queued-copy scrubbing (`src/background/index.ts:547`). This is pseudonymization, not encryption or anonymity.
- **Rollup semantics.** Local-date allocation divides watched milliseconds across midnight. Encounter count, category, sustained/unique counts and wall-clock binge length belong to the start day. The latter may include short pauses and is not focused watch time. The implementation combines legacy start-range reads with indexed capture days (`src/background/aggregator.ts:29`, `src/shared/aggregation.ts:94`). `GET_STATS` refreshes today, then returns today, seven or thirty inclusive local dates, not necessarily a row for each date (`src/background/index.ts:269`).
- **Maintenance.** A one-minute aggregate alarm amortizes writes. The pending delivery alarm repeats every minute only when records exist; the prune alarm runs daily. Reducing retention first flushes dirty days and then prunes. The cutoff is midnight `retentionDays` local dates before now, exclusive, not exactly N×24 hours (`src/shared/time.ts:22`, `src/background/db.ts:483`). Daily summaries outlive raw history by design. A full wipe clears all five stores in one transaction, but local keys and IndexedDB do not share an atomic commit (`src/background/db.ts:546`).
- **Reclassification.** A lexicon change walks pages of 200 under the history queue, yielding between pages. It skips minimized rows, recombines compatible stored model scores, skips other stored engine details, and applies rules to ordinary rows. It dirties touched days, writes revisions, flushes and records progress. This is not full model retraining or rescoring all historical inputs on a settings switch (`src/background/reclassify.ts:40`, `src/background/reclassify.ts:168`, `src/background/reclassify.ts:229`).
- **Output contract.** The dashboard uses a read-only DB cursor for reel CSV, batching 500 rendered rows per Blob part; detection and intervention CSV use worker messages. Reviews preserve suggested and human labels separately (`src/options/Options.tsx:59`, `src/options/Options.tsx:208`, `src/shared/review.ts:6`, `src/shared/csv.ts:87`). Reel export includes ISO times, text where retained, labels, review, measurement version, sustained flag and completeness, not a full restorable database, captured day allocations or all settings. No import/restore handler was found. User downloads are outside future extension deletion.

## 7. Testing and reliability

### Results from this checkout

**Environment:** macOS 27.2.1 arm64, Node 22.20.0, npm 10.9.3, Python 3.12.12, Vitest 5.0.5, Playwright 1.64.1. The installed Playwright Chromium entry was revision 1248 (browser metadata 156.0.8078.4). Tests ran against a temporary `git archive HEAD` extraction, not the Desktop worktree. npm installation used `--ignore-scripts --no-audit --no-fund` to avoid third-party install hooks. The initial offline cache lacked a tarball; the network-assisted locked install succeeded. pytest was resolved in an isolated environment. Git history checks ran read-only against the actual repository.

| Check run | Observed result | Interpretation |
|---|---|---|
| `npm run typecheck` and `npm run lint` | Both exited 0 | TypeScript and ESLint as configured; not proof of runtime safety. |
| `npm test` | **52/52 files, 1,097/1,097 tests passed**, 11.01 s | Vitest with jsdom and V8; default denominator below. |
| Explicit source-coverage rerun | **1,097 passed**, 11.09 s | Same tests, broader application-file inclusion. Do not count these twice. |
| `npm run package:verify` with model disabled | Passed; two identical ZIPs, **112,868 bytes**, 25 entries, 309,179 bytes uncompressed | Same host, toolchain and extraction. Not a cross-platform reproducibility claim. |
| `npm run test:browser` on rules ZIP | **19 passed, 1 skipped**, 1.3 min | The model-only case intentionally skips without `offscreen` (`e2e/extension.spec.mjs:610`). |
| `DOOMSCROLL_MODEL=1 npm run package` | Passed, **73,880,017 bytes**; Vite warned about a model chunk above 500 kB | Pinned files fetched into the temporary copy and verified. Built once; no model reproducibility claim. |
| `npm run test:browser` on model ZIP | **20/20 passed**, 1.7 min | Includes the offscreen smoke path and its request assertion (`e2e/extension.spec.mjs:608`, `e2e/extension.spec.mjs:657`). |
| `pytest -q research/tests` | **8/8 passed**, 0.05 s | Metrics, runs, transitions, permutation invariants and synthetic data (`research/tests/test_metrics.py:9`). No Python coverage measured. |
| `python research/analyze.py --synthetic --permutations 30` | Completed; 20 synthetic sessions, 1,200 exposures | CLI smoke run, not a statistical conclusion. |
| `node scripts/check-sensitive.mjs` and `node scripts/check-sensitive.mjs HEAD` | Both passed: 215 working-tree text files and 740 historical text blobs reported | Pattern/path coverage only; see §9. |
| `npm audit --omit=dev --json`, `npm audit --json` | Both reported **0** total vulnerabilities | Registry response for this lock and query time, not an independent security certification. |

**Artifact identification.** The following are public build digests, not credentials or official release signatures. The rules artifact was tested before building the model variant; the second build replaced the same temporary filename. Neither artifact was placed in the checkout.

| Variant | SHA-256 measured locally |
|---|---|
| Rules | `8ca76db98dcf3affd2e7ae3d358aa88bcfa22a2d0cd355221f92fcd32ec41efa` |
| Experimental | `916039eb789286f27e3c72d63b15b9bedc97b84a6a33cf433ff914479a3da5fd` |

### Coverage: why two figures matter

`vite.config.ts:47` selects JavaScript test files, jsdom and text V8 reporting. It sets no explicit application include or minimum. The default table includes test fixture and script code but omits whole app paths such as the popup. The second measurement used the following one-off invocation without changing config:

```sh
./node_modules/.bin/vitest run --coverage --coverage.include='src/**/*.{ts,tsx}' --coverage.exclude='src/**/*.d.ts' --coverage.reporter=json-summary
```

| Scope | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| Project default | 92.79% (2,860/3,082) | 86.19% (1,998/2,318) | 89.61% (552/616) | 93.76% (2,483/2,648) |
| 64 application TS/TSX modules | 82.18% (2,675/3,255) | 75.87% (1,896/2,499) | 74.16% (491/662) | 82.83% (2,341/2,826) |

The explicit run recorded zero covered lines in `Options.tsx` (140 instrumented lines), `Popup.tsx` (97), `model/index.ts` (35), `ReelReview.tsx` (19), `TrendChart.tsx` (19) and several panel/bootstrap modules. `Sessions.tsx` had 30% line coverage. This is **Vitest coverage**, not combined Playwright coverage. The ZIP suite does exercise these interfaces; no merged browser, CSS, HTML or Python percentage is available.

### Test layers and remaining gaps

| Layer | Representative evidence | What still needs a test |
|---|---|---|
| Pure unit and statistical | `tests/classifier-completeness.test.js:1`, `tests/patterns.test.js:1`, `tests/detector-calibration.test.js:74`, `tests/metrics.test.js:1`, `tests/settings.test.js:327` | Cross-version policy transitions, redacted input parity in evaluation, and independent validation beyond repeated fixture tuning. |
| DOM and controller | `tests/fixtures/README.md:19`, `tests/extractor.test.js:634`, `tests/content-orchestrator-edges.test.js:345`, `tests/content-orchestrator-edges.test.js:371` | Old shortcode during recycling, tab-level state after wipe, alternate locale/layout changes and real geometry. jsdom stubs dimensions and uses the text fallback (`vite.config.ts:49`). |
| Storage, lifecycle and integration | `tests/db-migration.test.js:19` covers schema 4→6. `tests/pipeline.test.js:130` connects storage, classifier, detector and intervention. `tests/pipeline.test.js:169` covers retries. `tests/security-regression.test.js:134` checks identity and denied commands. | Failed reads during pruning, recovery scan concurrent with enqueue, dirty-marker failures, partial sessions at retention boundaries, migration after clear and model backlog. |
| UI and packaged browser | `tests/dashboard-a11y.test.js:3` tests descriptions, not the rendered dashboard. `e2e/extension.spec.mjs:180`, `e2e/extension.spec.mjs:472`, `e2e/extension.spec.mjs:490`, `e2e/extension.spec.mjs:582` cover routed synthetic scrolling, CSV/delete, restart/recovery and reviews. | Actual keyboard/focus and assistive technology checks, stale panel state, native permission flows, quota pressure and clean-profile upgrades. |
| Tooling and research | `tests/security-check.test.js:1`, `tests/store-permissions.test.js:1`, `tests/build-variant.test.js:1`, `research/tests/test_metrics.py:57` | End-to-end round trip of extension CSV → blinded annotation → frozen evaluation; compare replay decisions with the worker using identical synthetic sessions. |

The packaged tests use a temporary profile and `unzip`, route the Instagram origin to a synthetic HTML fixture, abort synthetic media requests and seed notification permission in selected fixtures before restoring the manifest (`e2e/extension.spec.mjs:17`, `e2e/extension.spec.mjs:81`, `e2e/extension.spec.mjs:114`). They verify Chrome API acceptance, not whether the OS displayed every banner. No personal account, real Instagram feed or existing profile was used.

### Research and calibration results

- Ran `node scripts/eval-benchmark.mjs dev rules` and `node scripts/eval-benchmark.mjs holdout rules`: **58/67** and **42/48** correct on author-written fictional examples. The latter is 87.5%, not a real-world estimate. The project explicitly identifies co-development with the lexicon (`docs/research/EVALUATION.md:6`).
- Ran `freeze` with guideline `synthetic`, then `evaluate` on `research/synthetic/SYNTHETIC-labeled-example.json` in the temporary copy. 115 rows, 48 scored, zero duplicates dropped. Rules accuracy 87.5% (reported interval 75.3–94.1%), macro-F1 89.0% (74.0–95.7%). No second annotator, hence no κ. This is a pipeline check, not a second independent dataset. See M5.
- Ran `node scripts/simulate-detector.mjs --sessions 1000`: 25 scenarios, seed 9001, window 30, α 0.01. The stationary 30%-charged scenario alarmed 2.0% of sessions; with stickiness ρ=0.3 it alarmed **5.6%** (reported interval 4.3–7.2%), and at ρ=0.5 **7.1%** (5.7–8.9%). In the ρ=0.3 case, only 1.3% reached the simulated notification streak. The clean sudden 13%→33% shift scenario detected a shift in 94.0% of sessions, versus 70.8% in the corresponding sticky case. The simulator measures *any* flag and a streak proxy, not actual delivery (`scripts/simulate-detector.mjs:122`). The first clustered point estimate exceeds the project's target, but the interval includes 5% (`docs/implementation/06_DETECTOR_VALIDATION.md:106`).

### Reproducible diagnostic probes

These were **additional in-memory checks**, not assertions added to the repository or included in the passing test count. The worker modules were bundled from the isolated copy with esbuild, rules mode, fake IndexedDB and stubbed Chrome events/storage following `tests/background-router.test.js:8`. A queued request was used to wait for history work. UI checks used jsdom. The setups are small enough to turn into regression tests.

| Probe | Setup and observed outcome | Boundary of the result |
|---|---|---|
| P1 · retention | Start an empty install; effective 30 days, no persisted settings. Emit update with `previousVersion` 1.2.0 and no user edits → 90 days. With stored 90, insert a 40-day-old event; reject the settings-key read during the prune alarm → one raw row became zero, stored setting still 90. | Demonstrates both branches under controlled storage behavior, not the frequency of storage faults or an assertion that 1.2.0 shipped. |
| P2 · pruning and reaggregation | Place a 1,000 ms view halfway across the seven-day cutoff plus a 1,000 ms view in the retained day, same session. Retained day initially 1,500 ms; after prune still 1,500 ms. Session cache counted two vs one surviving row. Rebuild → **1,000 ms**. | Lost contribution occurs on a later rebuild of a still-represented day, not immediately when old rows are deleted. |
| P3 · recovery clock | Begin `readPendingRecords(3000)`; make the asynchronous read return an otherwise valid event queued at 3001. Validation accepted the event itself; the scan returned zero rows and removed the key. | A deterministic interleaving. Permanent loss also requires the independent live path to fail. |
| P4 · evaluation parity | Pass synthetic caption `sad`, no tags or audio, to the real rules classifier. With completeness omitted the category was `sad`; with `truncated` it abstained. | Shows why omitting the field in a CLI adapter matters. Does not estimate dataset-wide bias. |
| P5 · diagnostics | Push a synthetic HUD row while unmounted, mount, unmount, remount. Identity, creator and audio were still rendered. Separately, after a successful `noteStorageWorking`, insert a simulated other-context failure and call it again; the failure key remained. | Demonstrates per-context memory behavior, not exfiltration. The clear-data path was inspected separately for reset wiring. |

## 8. Performance and scalability

The relevant scale is **one browser profile**, not requests per second across customers. Let N be retained views, S a session length, D events contributing to one date, W the window (default 30, maximum 100), H earlier history (≤120), Q pending records, and A distinct authors. The following are code-derived work estimates, not measured latency promises. IndexedDB and browser scheduling costs are additional.

| Path | Cost and mitigation already present | Limit and useful measurement |
|---|---|---|
| Feed observation | Two one-second loops, observed mutations and frame-coalesced sync. Player ancestor checks are bounded to 12 levels, fiber traversal to 120 per candidate. Weak maps cache snapshots and resolved containers. `src/content/index.ts:133`, `src/content/index.ts:562`, `src/content/main-world.ts:178`, `src/content/dom.ts:152`. | Selector scans still depend on document size, layout reads and mounted players. `src/content/dom.ts:313` can scan all divs. Measure observer work and forced layout under virtualization; do not extrapolate jsdom timings to an active feed. |
| Classification | Fixed taxonomy; normalization, vocabulary/phrase checks and scoring depend on text and lexicon sizes (`src/shared/classifier.ts:192`, `src/shared/classifier.ts:338`). Model text is bounded and inference serialized. | Large inputs and consecutive model timeouts can delay subsequent captures even though the history queue is released during inference. Measure queue age, fallback rate and p95 save latency by variant. |
| Per-view detection | Normally reads up to W session rows, W+H recent global rows and 60 days of summaries. Pace sorts W timestamps; clustering compares a bounded set of categories and lags. `src/background/detect.ts:108`, `src/background/detect.ts:151`. | If the entire window continues a run, a reverse cursor can walk O(S) entries per decision (`src/background/db.ts:269`). A long single-category session can therefore approach quadratic cumulative streak work. |
| Recovery and aggregation | Recovery reads all local storage, filters records and sorts valid ones in O(Q log Q). A pending-key change can start another scan. Day rebuild combines two reads and sorts start-day events for O(D log D) binge computation. `src/shared/pending-views.ts:138`, `src/background/index.ts:540`, `src/shared/aggregation.ts:40`. | Repeated scans can grow faster than linearly during backlog drainage. Large single-day migrations can repeatedly rebuild the same date per 200-row page (`src/background/reclassify.ts:185`). Profile scan counts and dirty-date fan-out before changing the index. |
| Dashboard | Settings load separately; reports wait for demand. Author aggregation is O(N + A log A); tuning sorts distinct terms. `GET_SESSIONS` loads and sorts events for each returned session. | One click launches two complete history loads concurrently, even though output counts are small (`src/options/Options.tsx:597`, `src/background/index.ts:356`). Session expansion renders an item per view (`src/options/Sessions.tsx:189`). Measure peak heap and UI latency at high retention. |
| Export and maintenance | The options cursor bounds temporary row strings to batches of 500; the final Blob still scales with output bytes. Worker log exports read all rows. Session-gap changes and installation backfill load full history (`src/background/aggregator.ts:110`, `src/background/aggregator.ts:149`). | `Infinity` log limits and full-history helpers can increase memory and message size. Paged scans would reduce peak memory. Raw retention is time-based, not a byte limit. Daily summaries persist until explicit clear. |

**Measured vs unmeasured.** The two ZIP sizes in §7 and the model chunk warning are direct measurements of the build, not runtime memory. `docs/implementation/evidence/bench-after.txt:1` is a previous synthetic benchmark, not a live browser profile for this revision. No new real-feed CPU, memory, quota exhaustion, worker cold-start or multi-day throughput benchmark was performed. The offline permutation routine repeatedly shuffles labeled positions per session; for P permutations and a linear statistic, work grows approximately as P times total exposures (`research/doomscroll_research/permutation.py:18`). It does not run in the extension.

## 9. Security analysis

**Threat model.** Viewing history is sensitive even without credentials. Relevant boundaries are page data entering the extension, command authority, durable browser storage, voluntary exports, and the build/update pipeline. There is no application login, backend session, remote authorization service or password database to assess. Instagram authentication belongs to the website; extension authorization is about *which context sent a command*.

| Control inspected | Verified defense | Residual risk / limits |
|---|---|---|
| Permissions and CSP | `manifest.json:8` restricts extension-page scripts, objects and connections to self. `storage` and `alarms` are required; notifications optional; only the `www.instagram.com` HTTPS host is listed. Experimental build adds offscreen and WASM evaluation (`scripts/lib/build-variant.mjs:18`). | The host grant covers all paths, not only Reels. Privacy exclusions are enforced in code. The generated rules manifest exposes eight loader-related JS resources to that origin with `use_dynamic_url: false`; the prior compatibility trade-off is documented at `docs/implementation/08_SECURITY_PRIVACY_CHANGES.md:24`. Detectability is not proof of data disclosure. |
| Sender and route authority | `src/background/index.ts:432` requires an own handler, this extension's ID, and either its extension URL or an Instagram tab with acceptable origin/current route and a nine-command allowlist. Settings mutation, exports and deletion are not content commands. Incoming reminders also check sender and shape (`src/content/index.ts:631`, `src/content/reminder-message.ts:7`). | TypeScript declarations disappear at runtime; not every message references a single exhaustive schema. There is no cryptographic proof that data read from a shared DOM came from a particular React component. |
| Data and output validation | Event lengths and timing, settings bounds, review taxonomy and list limits are checked (`src/shared/pending-views.ts:11`, `src/shared/review.ts:6`, `src/background/index.ts:102`). Overlay and HUD use text nodes. Extension CSV quotes fields and prefixes recognized formula triggers (`src/shared/csv.ts:13`). Standalone labeling escapes markup and guards exported cells (`tools/label.html:127`, `tools/label.html:184`). | In-memory input can contain fields not enumerated by the validator. Legacy CLI `csvCell` only handles CSV syntax (`scripts/lib/sheet.mjs:60`); it is not an equivalent sanitizer for independently supplied, unguarded input. No spreadsheet execution was tested. |
| Privacy and erasure | Standard mode retains text by design. Minimal mode removes text and keyed pseudonyms are reset on history clear. The worker rechecks tracking/cutoff after classification. No runtime upload service was found in first-party `src/`. | This is not encrypted-at-rest storage controlled by an independent key service. Earlier standard records, user downloads and the in-page diagnostic buffer need separate treatment. See H1–H2 and M2. Local deletion cannot retract files already downloaded. |
| Error paths | `src/shared/settings.ts:27` disables tracking on failed reads, `src/content/index.ts:383` retries with backoff, and `src/background/index.ts:489` reports handler failures. Notification and model failures have explicit fallback paths. | The same defaulting helper is unsafe for pruning. Several maintenance failures are swallowed; raw exception strings can enter diagnostics. Prefer stable error codes and local-only counters for recoverable failures. |
| Credentials and supply chain | Working-file/history checks reported no matches. No credential values are reproduced here. CI includes a full-depth checkout and Gitleaks, with action revisions pinned (`.github/workflows/sensitive-data.yml:9`). The three tracked exclusions target specific historical model checksums (`.gitleaksignore:3`). Both npm audits returned zero. | The local scanner uses path and finite regex checks and skips NUL-containing data (`scripts/check-sensitive.mjs:7`, `scripts/check-sensitive.mjs:22`). Gitleaks was not installed locally. A clean registry result does not assess the model weights, generated code behavior, unreported issues or toolchain integrity. |

`scripts/lib/store-permissions.mjs:15` and `scripts/lib/store-permissions.mjs:97` scan selected source patterns and compare permissions. `scripts/package.mjs:115` rejects model files and selected runtime markers in rules builds. These controls are useful regression checks, not a proof of zero network behavior in all contexts. Model asset fetching occurs **at build time** (`scripts/prepare-model.mjs:22`); a user opening a review link navigates to Instagram (`src/options/ReelReview.tsx:38`). Neither is the same as transmitting the history to an analytics backend.

## 10. Development infrastructure

### Git history and project practices

`git rev-parse --is-shallow-repository` returned false. `git rev-list --count HEAD` returned 76, including four merges. All locally available refs together contained 81 commits. No local tags were listed. Author shortlog groups 42, 28 and six commits under three display names; those labels do not establish three independent contributors. There were 36 commits with author date December 13, 2026. The project has used concentrated repair sprints, regression suites, PR merges and written review follow-ups; branch protection and independent reviewer counts cannot be inferred from Git alone.

| Period | Representative Git evidence | Structural significance |
|---|---|---|
| September 8–9, 2026 | `f5da528`, `5c41e93`, `ad8833b` | Initialization, imported snapshot and 1.0 preparation. Initial import limits visibility into earlier design decisions. |
| October 30 | `0d7d101`, `b66a120`, `eaaa61f`, `8593c57`, `fd32f21` | Private-data safeguards, live identity repair, recoverable delivery and reproducible archives; PR merges #2 and #3. |
| November 13–24 | `66045b8`, `9b4268a`, `48b9d9e`, `33d3208` | Compatibility, offline model/reviews, first-session timer and 1.1.2 preparation. `git log -- LICENSE` shows a notice change at `9b4268a`; use the current notice, not an older README assumption. |
| December 13 | `2c45639`, `8695b9f`, `194c358`, `821ba18`, `5ae0252`, `e4a1993`, `c240d3b`, `2c79d86` | Rules-first build, supply-chain work, production-readiness merge #4, queue minimization, chunked relabeling, final-view fix, clustering revision and sprint-2 merge #11. |

Counting path mentions from `git log --format= --name-only`, the browser spec appears 22 times, worker entry 21, content entry 18, and options controller 14. These are useful review hotspots, not defect counts. The earlier `docs/implementation/ISSUE_STATUS.json:1` identifies a sprint branch and older base: its primary 28 records comprise 17 verified, six partially verified, three owner decisions and two justified deferrals, plus six separate sprint findings. Those are **recorded statuses**, not the scorecard or findings of this audit.

### Build, CI and release path

1. **Set up.** Use a compatible Node 22 patch, `npm ci`, then `npm run typecheck`, `npm run lint` and `npm test`. TypeScript uses strict mode, unchecked-index diagnostics, unused checks, bundler resolution and no emit (`tsconfig.json:3`). The test files are JavaScript; listing `tests` in `include` does not enable JS type checking. ESLint's flat config permits empty catches (`eslint.config.js:35`). `npm run format` writes files and was deliberately not run.
2. **Build.** `npm run dev` starts Vite; `npm run build` invokes `prebuild`, which skips downloads unless explicitly enabled. Vite/CRXJS emits a transformed extension in `dist/`. Load that folder, not the source root. The model variant uses a fixed repository revision and five file hashes (`scripts/model-assets.json:2`); preparation supplies the offscreen runtime. `vite.config.ts:32` disables module preloading and configures model-only input.
3. **Package.** `npm run package` builds, checks allowed paths, symlinks, permissions, model contents, minimum Chrome, versions, icon/worker/script existence, then stages sorted files with normalized modes and timestamps. System `zip` produces an archive and SHA-256 sidecar with a 75 MiB budget (`scripts/package.mjs:51`, `scripts/package.mjs:129`, `scripts/package.mjs:175`, `scripts/package.mjs:211`). `npm run package:verify` repeats the build twice and compares bytes (`scripts/verify-package.mjs:9`).
4. **Exercise the artifact.** Install the Playwright Chromium revision for the lock, then run `npm run test:browser` after packaging. `npm run verify` chains typecheck, lint, unit tests, one package and browser tests (`package.json:18`); it is **not** the full CI pipeline. A model build uses `DOOMSCROLL_MODEL=1 npm run package`. Keep the two build outputs in separate locations until M7 is addressed.

| Automation | What runs | Gap or interpretation |
|---|---|---|
| `.github/workflows/ci.yml:13` | On branch pushes and PRs, Ubuntu/Node 22 core installs, typechecks, lints and tests. Release depends on core, verifies repeat builds, installs Chromium and runs the ZIP suite (`.github/workflows/ci.yml:30`). | No application-wide coverage threshold, Python tests or OS matrix in this workflow. |
| `.github/workflows/ci.yml:47` | Production audit fails on any severity, full audit at high/critical; additional report is nonblocking. The model job depends on core and packages/tests separately (`.github/workflows/ci.yml:66`). | Release does not depend on the model job. Whether a failing job blocks a merge depends on remote policy, not a YAML comment. |
| `.github/workflows/sensitive-data.yml:1`, `.githooks/pre-push:1` | Push/PR history guard and Gitleaks; local hook scans pushed tips. `docs/security.md:24` explains hook activation. | `git config --get core.hooksPath` returned no value in this environment. The tracked hook is not automatically activated here. No config was changed. |
| `.github/dependabot.yml:3` | Weekly npm checks, grouped development dependencies; monthly Actions checks. | Local remote-tracking refs show update branches, not whether the corresponding PRs are currently open. |

**Distribution.** There is no tracked Docker/Compose setup, automatic tag/release publication, store upload step or server deployment pipeline. This is a locally packaged extension; Docker is not inherently missing functionality. `docs/store-listing.md:81` describes a manual process, and `store-assets/README.md:3` describes synthetic illustrations. The candidate still needs a variant-specific release record, signed-off manual evidence and clear ownership of rollback/support, not a server platform.

## 11. Technical debt register

Severity reflects impact, likelihood and recoverability. **Critical** covers demonstrated or imminent systemic compromise or widespread irreversible loss. **High** covers irreversible local loss or a material retention-policy breach under plausible conditions. **Medium** covers bounded consistency, validation or release risks. **Low** covers localized maintenance. **S** means a localized patch with focused tests, **M** spans components or a workflow, and **L** needs a storage design change or substantial external validation.

### Critical

No critical finding was confirmed. The high findings take release priority.

### High

| ID / issue | Evidence and location | Impact | Recommended fix | Complexity |
|---|---|---|---|---|
| H1 · Prune defaults on failed settings read | **Probe P1.** Settings catches read failures and returns defaults with tracking disabled. The prune alarm uses the fallback retention. A failed read deleted a 40-day-old view despite a saved 90-day policy. `src/shared/settings.ts:27`, `src/shared/defaults.ts:22`, `src/background/index.ts:658`, `src/background/db.ts:483` | Irrecoverable local history loss. A shorter saved policy could instead leave records past expiry. | Give pruning an authoritative read that distinguishes missing settings from a failure. Skip destructive work on failure, signal degraded health and retry. | M |
| H2 · Migration applies to later cohorts | **Probe P1.** A simulated update from 1.2.0 with no customization changed retention from 30 to 90 days. The update handler does not gate by previous version. The privacy policy limits grandfathering to older installs. `src/background/index.ts:608`, `src/background/index.ts:615`, `src/shared/settings.ts:114`, `PRIVACY.md:17` | Viewing history can be kept longer than indicated by the candidate's default. The probe used a simulated version. | Gate migration by documented cohort and persist the initial policy. Preserve explicit choices and cover unknown versions. | M |
| H3 · Recovery drops a concurrently queued view | **Probe P3.** The scan acquires its time before the asynchronous read, rejects a valid row queued after that instant and removes the key. `src/shared/pending-views.ts:138`, `src/shared/pending-views.ts:148`, `src/shared/pending-views.ts:155`, `src/background/index.ts:515`, `src/background/index.ts:541` | If live delivery also fails, the view loses its recoverable copy. | Compare with a post-read clock and defer ambiguous future timestamps. Test concurrent scan/enqueue, failed live sends and duplicate delivery together. | M |

### Medium

| ID / issue | Evidence and location | Impact | Recommended fix | Complexity |
|---|---|---|---|---|
| M1 · Dirty-day updates can be lost | **Verified handling, conditional effect.** Dirty-set read failures return empty, writes swallow failures and alarm scheduling is unawaited. Ingestion can forget the pending view and reclassification can advance. Backfill skips existing days. `src/background/aggregator.ts:39`, `src/background/aggregator.ts:69`, `src/background/aggregator.ts:82`, `src/background/aggregator.ts:123`, `src/background/index.ts:202`, `src/background/reclassify.ts:186` | Existing rollups can remain stale after successful event writes. | Persist affected day keys with the mutation or keep a retryable checkpoint. Inject failures and check recovery across worker restart. | L |
| M2 · Erasure omits open-tab HUD history | **Probe P5 and verified wiring.** Content buffers raw metadata before minimization. Unmount removes the HUD without clearing its buffer. The clear command wipes persistence, and the content listener leaves history intact. `src/content/index.ts:301`, `src/content/hud.ts:25`, `src/content/hud.ts:85`, `src/content/hud.ts:108`, `src/content/hud.ts:125`, `src/content/index.ts:611`, `src/background/index.ts:411` | An open tab can retain and later render old identifiers in debug mode, where they are visible in shared DOM. | Reset diagnostics on wipe and policy change. Collect sensitive diagnostic fields only when enabled and permitted by the logging mode. Test mounted and unmounted paths. | M |
| M3 · Retention and rebuild disagree at midnight | **Probe P2.** Pruning uses view start time, session pruning removes only empty sessions, and rollups split durations. A retained day fell from 1,500 to 1,000 ms on rebuild and a session cache counted two against one surviving row. `src/background/db.ts:493`, `src/background/db.ts:507`, `src/shared/aggregation.ts:99`, `src/background/aggregator.ts:149`, `src/shared/insights.ts:290` | Rollups and sessions can differ according to read path and maintenance timing. | Define cutoff-day contribution policy, apply it consistently during rebuild and repair session summaries from retained rows. Include DST and midnight fixtures. | L |
| M4 · Offline replay differs from worker | **Verified.** Replay uses default settings and a global suffix. The worker uses session rows plus an independent baseline. Pre-slicing also limits fallback in the shared detector. `scripts/replay-detection.mjs:47`, `scripts/replay-detection.mjs:132`, `src/background/detect.ts:151`, `src/shared/patterns.ts:669` | Historical replay can diverge across sessions or different settings and calendar contexts. | Share an input adapter and validate chronological multi-session parity. Label estimates made from incomplete export context. | M |
| M5 · Evaluation drops caption completeness | **Probe P4 and verified adapters.** The CLI and sheet omit completeness used by the classifier and carried in extension exports. The labeling sample exposes the prediction and the legacy labeling tool has a different format from the frozen-set CLI. `scripts/eval-classifier.mjs:24`, `scripts/eval-classifier.mjs:87`, `scripts/lib/sheet.mjs:91`, `src/shared/csv.ts:120`, `src/shared/classifier.ts:379`, `src/shared/classifier.ts:399`, `scripts/pick-to-label.mjs:163`, `tools/label.html:213` | Truncated inputs can distort metrics. Visible guesses can anchor human annotators. | Carry IDs and completeness end to end, blind annotation exports, and check label and abstention parity in a round-trip fixture. | M |
| M6 · Interactive history reads materialize excess rows | **Verified call structure.** Options refresh invokes paths that load all eligible rows before bounded slices, plus repeated per-session reads. `src/options/Options.tsx:597`, `src/background/index.ts:356`, `src/background/db.ts:280`, `src/background/index.ts:364` | Latency and peak memory can grow with retained history. Field impact is unmeasured. | Apply IndexedDB bounds at read time, batch export where feasible and coalesce refreshes. Measure latency and peak heap on fixed profiles. | L |
| M7 · Both variants write the same release filename | **Verified locally.** The second variant replaces the first ZIP and checksum. Reproducibility and browser tooling assume the shared name. `scripts/package.mjs:171`, `scripts/package.mjs:173`, `scripts/package.mjs:214`, `scripts/verify-package.mjs:8`, `e2e/extension.spec.mjs:118` | Release preparation can select a package with different permissions and payload. | Give variants separate outputs and bind the tested ZIP, digest, final manifest and upload record. Reject offscreen in the rules release gate. | M |
| M8 · UI and worker share a broad database boundary | **Verified.** Options imports worker DB to read a cursor. The worker retains a separate full-array export used by the browser tests. `src/options/Options.tsx:10`, `src/options/Options.tsx:59`, `src/background/index.ts:391`, `e2e/extension.spec.mjs:658` | Duplicate paths and broad orchestration increase verification and review effort. | Extract a neutral read-only adapter and group worker handlers by domain. Confirm consumers before retiring redundant commands. | M |
| M9 · Release and retention copy diverge | **Verified.** README and store materials describe different versions, artifacts or defaults. An empty session message says 90 days regardless of the setting. `README.md:25`, `README.md:350`, `README.md:398`, `docs/store-listing.md:68`, `docs/store-listing.md:86`, `src/options/Sessions.tsx:178`, `src/options/Options.tsx:682` | Outdated installation guidance and misleading retention expectations. | Derive UI copy from the configured policy. Tie release docs to the verified manifest and ZIP. Mark superseded docs as historical. | S |
| M10 · Default coverage hides whole modules | **Verified.** The explicit application run measured 82.83% lines versus 93.76% default and found untouched entry points. CI has no application coverage threshold or Python test step. `vite.config.ts:47`, `.github/workflows/ci.yml:28` | Global coverage obscures important branch and subsystem gaps. | Include all application source in Vitest coverage, add failure-path tests and run Python in CI. Keep packaged checks distinct until coverage is merged. | M |
| M11 · Field acceptance remains open | **Verified synthetic result and recorded gates.** The clustered ρ=0.3 point estimate exceeded the target. The repository requires independent labels and live evidence. `docs/implementation/06_DETECTOR_VALIDATION.md:106`, `docs/implementation/14_BLOCKERS_AND_DECISIONS.md:64`, `docs/research/EVALUATION.md:8`, `docs/validation/MANUAL_INSTAGRAM_TEST_PROTOCOL.md:169` | Live capture reliability, labeling accuracy and reminder burden remain unknown. | Freeze inputs and criteria, run the live protocol with consent and separate flags from delivered interventions. | L |
| M12 · Node range exceeds dependency declarations | **Verified.** The project allows Node 25, excluded by the pinned Vitest and ESLint engine declarations. The lock includes a deprecated transitive package and model packaging assumes a hoisted ONNX nightly path. `package.json:50`, `package-lock.json:3458`, `package-lock.json:5490`, `package-lock.json:5598`, `scripts/prepare-model.mjs:36` | Some declared hosts can warn or be unsupported. Experimental build depends on dependency layout. | Align Node range and CI matrix. Resolve model assets through an explicit, pinned dependency. | M |
| M13 · Stale identity can survive recycling | **Verified branch, live impact unconfirmed.** A failed lookup can leave a prior shortcode, which the extractor can favor over weaker changed identity signals. `src/content/main-world.ts:139`, `src/content/extractor.ts:445`, `src/content/extractor.ts:476`, `src/content/index.ts:207` | A recycled node could attribute dwell to a previous Reel. | Tie bridge attributes to current identity and expire stale values. Test failed lookup on recycled nodes in the browser and live protocol. | M |
| M14 · Health cache can suppress recovery | **Probe P5.** A context caches a healthy state while another context writes the shared error key. A successful worker write can then skip clearing the key. `src/shared/storage-health.ts:47`, `src/shared/storage-health.ts:73`, `src/content/index.ts:312`, `src/background/index.ts:193` | A stale error can remain visible after recovery. | Associate errors with subsystem and generation. Clear only matching or superseded failures, and test two independent contexts. | M |

### Low

| ID / issue | Evidence and location | Impact | Recommended fix | Complexity |
|---|---|---|---|---|
| L1 · Legacy session-ID command | **Verified source search.** A handler and test remain, but the app sends a sentinel resolved by ingestion instead. `src/background/index.ts:137`, `src/background/index.ts:173`, `src/background/index.ts:447`, `src/shared/messages.ts:31`, `src/content/index.ts:286`, `tests/security-regression.test.js:94` | Extra protocol surface and compatibility expectations. | Confirm older-client needs, then deprecate or document explicitly. | S |
| L2 · Constants and fixture descriptions drift | **Verified.** Shared visibility timing is unreferenced, review and extraction accept different shortcode lengths, and a pipeline annotation says 15 while using the 30 default. `src/shared/measurement.ts:17`, `src/content/dwell-timer.ts:12`, `src/content/dom.ts:31`, `src/options/ReelReview.tsx:38`, `tests/pipeline.test.js:117`, `tests/pipeline.test.js:131` | Boundary records may behave differently, and reviewers can infer the wrong contract. | Document intentional differences, consolidate equivalent rules and correct or parameterize the fixture. | S |
| L3 · Test-only reclassification path | **Verified callers.** Tests exercise a full-history helper, while production uses chunked processing. The mode arguments are ignored. `src/background/reclassify.ts:115`, `src/background/reclassify.ts:119`, `src/background/reclassify.ts:217`, `src/background/reclassify.ts:221`, `tests/reclassify.test.js:110` | Tests of the helper do not exercise production checkpoints. Unused arguments obscure behavior. | Test the chunked runner or share a pure row transform. Simplify compatible signatures. | S |

## 12. Project maturity assessment

Scores are engineering judgments. **0** means no implementation or evidence, **2** exploratory, **4** working with major gaps, **6** usable with known limits, **8** robust for the stated scope with meaningful checks, and **10** repeatably and independently validated across the supported scope. Intermediate values indicate progress between anchors. All ten categories carry the same weight in the mean. Production readiness has independent release gates.

| Category | Score | Evidence |
|---|---:|---|
| Architecture | 8/10 | Clear Chrome context and writer boundaries. UI read coupling and persistence handoff failures remain. `src/background/index.ts:153`, `src/options/Options.tsx:10`, H1 and M8. |
| Code quality | 8/10 | Strict TypeScript, lint and runtime validation. Several maintenance errors are swallowed. `tsconfig.json:2`, `src/shared/pending-views.ts:11`, M1. |
| Maintainability | 7/10 | Shared modules, schema migrations and fixtures support changes. Duplicated paths and incompatible tooling contracts remain. `src/background/db.ts:32`, `tests/fixtures/README.md:19`, M4 and M8. |
| Testing | 8/10 | 1,097 Vitest and eight Python tests passed, plus packaged tests for two variants. Coverage and field gaps remain. `vite.config.ts:47`, `e2e/extension.spec.mjs:608`, M10 and M11. |
| Security | 7/10 | Sender authority, CSP, permission checks and clean point-in-time audits. Retention and diagnostic erasure undermine privacy guarantees. `manifest.json:8`, `src/background/index.ts:432`, H1–H2 and M2. |
| Performance | 7/10 | Bounded detector reads and batched maintenance. Full history reads and the experimental artifact are substantial, and runtime baselines are absent. `src/background/detect.ts:151`, `src/background/aggregator.ts:123`, M6 and §8. |
| Scalability | 6/10 | Retention, cursor iteration and chunk checkpoints bound some workflows. Large local profiles and recovery backlogs remain unvalidated. `src/options/Options.tsx:59`, `src/background/reclassify.ts:217`, M3 and M6. |
| Documentation | 7/10 | Extensive privacy, research and test guidance. Install, version and retention guidance drift across entry points. `PRIVACY.md:17`, `docs/research/EVALUATION.md:8`, M9. |
| Developer experience | 8/10 | Locked install, CI and same-host reproducible rules ZIP. Node support, Python CI and artifact naming need alignment. `package.json:50`, `.github/workflows/ci.yml:28`, M7, M10 and M12. |
| Production readiness | 4/10 | Working rules artifact and browser tests. Unresolved retention/recovery, package ambiguity and unverified live acceptance block a wider release. H1–H3, M7 and M11. `docs/validation/MANUAL_INSTAGRAM_TEST_PROTOCOL.md:169` |
| **Overall** | **7.0/10** | **70 points divided by 10 categories.** |

## 13. Improvement roadmap

Completion criteria are proposed targets unless attributed to checked-in protocols. Phases can overlap where dependencies allow.

| Phase | Tasks and dependencies | Measurable completion criteria | Expected benefit |
|---|---|---|---|
| **1 · Critical fixes** | Address highest confirmed risks H1–H3 before wider distribution. Establish authoritative settings and migration, then harden backup replay. Close M2 and M7 in parallel. | Failed policy reads delete zero rows. Fresh, eligible legacy, later and explicitly configured cohorts retain the specified policy. Valid events in the scan/send failure matrix commit exactly once. Wipe clears open-tab HUD state. Both packages coexist, and the rules gate rejects offscreen. | Prevent irreversible loss, unintended retention and artifact mixups. |
| **2 · Structural improvements** | After Phase 1 establishes retention semantics, implement durable dirty-day recovery and partial-session reconciliation (M1, M3). Extract read-only storage and domain handlers (M8). Converge replay and evaluation contracts and fix docs (M4, M5, M9). | Rollups agree before and after rebuild across cutoff/DST cases, and injected failures recover after restart. Replay and worker agree on identical chronological inputs. Blinded annotation import preserves IDs and completeness without schema loss. | Align storage, dashboards and offline results. Reduce changes that touch multiple contexts. |
| **3 · Testing and reliability** | Make fixed application coverage and Python checks part of CI (M10). Add identity and storage recovery tests (M13, M14). Use Phase 2 tooling for independent evaluation (M11). | Report coverage on a fixed application scope and maintain or improve the 82.83% line and 75.87% branch baseline. Exercise the identified branches in targeted tests. Verify recycling and recovery in packaged fixtures. Follow recorded research targets of about 400 stratified results, at least 150 random rows and at least 100 blind double labels. Publish per-label results, agreement and clustered detector outcomes. `docs/research/EVALUATION.md:14`, `docs/research/EVALUATION.md:15` | Catch cross-component failures and obtain evidence for classifier and reminder behavior. |
| **4 · Performance optimization** | After storage semantics and regression tests settle, bound history reads and export memory (M6). Profile fixed synthetic datasets with documented browser, build and host. | Measure median and p95 latency and peak heap for dashboard, refresh, prune and export at 1k, 10k and 50k views. Verify output equivalence and that paged reads materialize at most a page. Set and document release budgets from measured baselines. | Keep large local histories responsive and make performance regressions measurable. |
| **5 · Production readiness** | Requires Phases 1–4 and an owner-approved rules candidate. Align Node support (M12). Rebuild and verify the exact release ZIP, run the live protocols, and confirm store copy and license terms with the owner. | Pass all documented P0 cases and reconcile at least 95% of 50 qualifying views over two days. Collect recorded macOS/Windows and longer-run evidence and follow the consented beta protocol before broader distribution. Attach permissions, digest, privacy and accessibility checks and name a rollback owner. `docs/validation/MANUAL_INSTAGRAM_TEST_PROTOCOL.md:51`, `docs/validation/MANUAL_INSTAGRAM_TEST_PROTOCOL.md:169`, `docs/implementation/14_BLOCKERS_AND_DECISIONS.md:64`, `docs/beta-acceptance.md:9`, `docs/beta-acceptance.md:24`, `LICENSE:1` | Tie release decisions to the exact user-facing artifact and verified operating conditions. |

## Inspection scope and limitations

- The audit covered tracked inventory, source, build and dependency definitions, workflows, representative fixtures, documentation and history reachable from the audited commit. The repository graph service was unavailable. Imports, manifests, search and Git supplied the architecture evidence. No inaccessible tracked source file was identified. Detailed review of off-branch history, all historical patches and third-party source internals was outside scope.
- Eight binary image assets (seven PNGs and one GIF) were inventoried without pixel or animation inspection. Optional model assets were fetched, hash-checked by the build and exercised by a smoke test in the isolated copy. Model internals and training provenance remain unassessed.
- Local workflows and refs supplied CI and history evidence. Live GitHub runs, branch policies, unpublished artifacts and Web Store status remain unverified. Gitleaks was unavailable locally. Scanner results cover the selected patterns and history reported in §9.
- Browser observations cover a synthetic Instagram origin on one arm64 macOS host. Real feeds, Chrome 116, Windows, assistive technology, actual OS-level notification visibility and long-running profiles were untested. Runtime latency, memory and field accuracy remain unmeasured.
