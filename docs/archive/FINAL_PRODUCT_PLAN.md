# Doomscroll: final product development plan

> **Old report, kept as a record.** It describes an earlier version. For today, see the [current status](../CURRENT_PROJECT_STATUS.md).

This is the fixed plan that finishes Doomscroll and produces a release candidate. Formal
real-world validation and publication come after it.

**Rules for this plan**
- It starts from the v1.4.0 source on branch `feature/content-analysis-and-reminders`. It does not
  restart development, and it keeps every local commit.
- **Mandatory (M)** tasks are built in this round, in the dependency order of §2.
- **Optional (O)** tasks are experiments. They stay out of the production package until the
  evidence listed for them exists.
- The scope is fixed. New ideas go to §19 ("Deferred") instead of being added to a phase.
- Nothing is pushed, merged, published or submitted without the owner's explicit approval.
- No accuracy figure is claimed without labelled data, and no training data is fabricated.

## 1. Starting point (v1.4.0, measured)

| Area | State at the start of this plan |
| --- | --- |
| Extraction | Caption with "… more" detection, hashtags (href and text, percent-decoded), audio with four fallbacks, author, fiber shortcode with fallback identity, and late-render merge. Per-channel health counters |
| Classification | Lexicon v15 rules over 30 categories in 2 tiers. Negation masking, sales and ambiguity guards, truncation discount, unauthored cap, explicit statuses (`analysis.ts`) |
| Benchmarks | Developer-written; not real-feed. Rules 0.866 dev, 0.854 holdout; the experimental zero-shot build 0.91 / 0.938 |
| Machine learning | Trained TF-IDF models 0.13–0.24 macro-F1 on 67 rows (meaningless, 24_). Embeddings worse than rules on English; multilingual-e5 best on 8 Hindi probes (25_) |
| Hindi / Hinglish | Curated romanised and Devanagari terms. No NFC, variant or elongation handling. `looksHinglish` misses short captions (R-12, R-13) |
| Repetition | Hashed-vector text similarity, report-only, provisional thresholds |
| Detection | 30-reel window, beta-binomial test; notify on a run of 5 or 5 in the window |
| Reminders | Full delivery lifecycle (21_), opt-in setup card, test notice. Open: R-4 freshness, R-5, R-8 |
| Dashboard | Sessions, review card (blind), health panels, setup card, tuning, export, deletion |
| Tests | 1,230 unit tests, 22 packaged-browser tests |

Release blockers carried in: B1 and B2 (labelled data), B3 (live validation), B4 (approval).
This plan does not remove them; it finishes everything that does not depend on them.

## 2. Phases, classes and order

| # | Phase | Class | Depends on |
| --- | --- | --- | --- |
| 0 | Baseline freeze and guardrails | M | — |
| 1 | Text normalisation and Hindi / Hinglish matching | M | 0 |
| 2 | Contextual rule improvements (inflection, compound hashtags) | M | 1 |
| 3 | On-screen text channel (Instagram-provided image text, loaded subtitle cues) | M | 1, 2 |
| 4 | Metadata quality and identity verification | M | 3 |
| 5 | Confidence and abstention validation tooling | M | 2 |
| 6 | Learned and semantic models | O | B1, B2 |
| 7 | Reminder freshness | M | 0 |
| 8 | Similar-content clustering and topic concentration | M (descriptive) / O (as a trigger) | 1 |
| 9 | Multiple-tab behaviour | M | 0 |
| 10 | Notification controls (pause reminders) | M | 9 |
| 11 | Local classification correction | M | 0 |
| 12 | Dashboard, onboarding and accessibility | M | 8, 10, 11 |
| 13 | Privacy and security | M | 3, 10, 11 |
| 14 | Storage, migrations and performance | M | 3, 11 |
| 15 | Code removal and release documentation | M | all |
| 16 | Release-candidate package and final verification | M | all |
| 17 | Live validation and publication | Owner | 16 |

Every phase below has the same fields: current implementation, previous attempts, remaining
problems, proposed architecture, tasks, affected files, dependencies, decisions, alternatives,
security and privacy, performance requirement, regression tests, acceptance criteria and
definition of completion.

---

## Phase 0: Baseline freeze and guardrails (M)

- **Current:** v1.4.0 committed at `e97b609`; `doomscroll-1.4.0.zip`, SHA-256 `aa8e9ad1…4142`.
- **Previous attempts:** none needed.
- **Remaining problems:** benchmark numbers must be frozen before any classifier change, so later
  changes can be compared against them honestly.
- **Architecture:** none.
- **Tasks:**
  1. Record rules accuracy on dev and holdout, the Hindi probe result and the test counts in §20.
  2. Rule for every classifier change: develop against **dev** and the unit corpora only. Holdout
     is read **once**, after the change is frozen, and the result is reported whatever it is.
- **Files:** this document.
- **Dependencies:** none.
- **Decision:** holdout is read once per phase, never while tuning.
- **Alternative:** a new independent holdout. That needs a second author (B1).
- **Security and privacy:** n/a.
- **Performance:** n/a.
- **Tests:** existing suite green.
- **Acceptance and done:** baseline recorded.

## Phase 1: Text normalisation and Hindi / Hinglish matching (M)

- **Current:** `normalize()` lower-cases and squeezes whitespace. Tokens must match lexicon entries
  exactly. Devanagari is tokenised with combining marks.
- **Previous attempts:**
  - The 26_ probes found the failures: `udas`, `udaaas`, `ghussa`, `akelaa`, `tanhaai`,
    `saaad`, the idiom "dil toot gaya", and short Hinglish captions not flagged.
  - The multilingual embedding scored 7/8 on the probes but costs 0.6 GB (25_).
- **Remaining problems:** spelling variants, elongation, nukta and chandrabindu variants, missing
  idioms, and the Hinglish flag missing short captions.
- **Architecture:** a new module `src/shared/text-normalize.ts`.
  - `matchText(text)`: NFC; curly quotes folded; nukta (U+093C) removed; chandrabindu folded to
    anusvara.
  - `elongationVariants(token)`: for runs of three or more letters, the token collapsed to one
    letter and to two. English never has three identical letters in a row, so this is safe.
  - `foldRomanised(token)`: aa→a, ee→i, ii→i, oo→u, uu→u, w→v, ph→f, gh→g, kh→k, z→j, q→k,
    doubled consonants single, and a final "h" after a vowel dropped.
  - Folding is applied **only against an explicit list of romanised-Hindi lexicon terms**
    (`ROMANISED_HINDI`), never against English entries. So an English word can match a Hindi term
    only if the folded forms collide. A dictionary check over every macOS English word guards
    against that (task 4).
  - A small set of idioms (heartbreak, loneliness, anger), each a phrase in an existing category.
  - `looksHinglish`: two markers as before, **or** one marker plus one romanised-Hindi lexicon
    term.
- **Tasks:**
  1. Write `text-normalize.ts` with unit tests.
  2. Wire it into `classifier.ts` (tokenize, the phrase pass, and the hashtag pass).
  3. Mark the romanised terms with an explicit `ROMANISED_HINDI` set in `lexicon.ts`.
  4. Write `scripts/fold-collisions.mjs`. It reports every English dictionary word whose fold
     equals a romanised term's fold. Each collision is excluded from folding or justified.
  5. Add a few idioms as phrases, each with a probe.
  6. Fix `looksHinglish` (R-12) and apply NFC (R-13).
  7. Bump `LEXICON_VERSION` to 16 so stored history is relabelled.
- **Files:**
  - `src/shared/text-normalize.ts` (new);
  - `src/shared/classifier.ts`, `src/shared/lexicon.ts`, `src/shared/language.ts`;
  - `scripts/fold-collisions.mjs` (new);
  - `tests/text-normalize.test.js` (new), `tests/classifier.test.js`.
- **Dependencies:** Phase 0.
- **Decisions:**
  - Folding, not new vocabulary.
  - Folding is one-directional, applied only to Hindi terms.
  - The multilingual model is not shipped (Phase 6).
- **Alternatives:**
  - Thousands of new words: rejected (26_).
  - A transliteration model: too heavy.
  - Multilingual embeddings: an optional experiment.
- **Security and privacy:** pure, local and synchronous. No translation service.
- **Performance:** at most 0.05 ms extra per reel at the median. Measured with a
  microbenchmark over the dev captions.
- **Regression tests:**
  - Every 26_ probe.
  - English captions that must stay unmatched (for example "mood", "good", "cool", "deal" and
    "gold" must not become Hindi).
  - Nukta and chandrabindu equivalence.
  - Elongation ("goooood vibes", "saaad", "happyyy").
- **Acceptance:**
  - Dev accuracy does not fall.
  - Zero new wrong labels on dev.
  - The probe failures in 26_ are fixed.
  - The collision script reports zero unhandled collisions.
  - All existing classifier tests pass.
- **Done:** the acceptance criteria hold, the holdout has been read once and the result recorded
  in §20.

## Phase 2: Contextual rule improvements (M)

- **Current:** exact token match. Compound hashtags (#sadstatus, #mealprep) match only when they
  are curated.
- **Previous attempts:**
  - The lexicon has grown by curation since v1.
  - 23_ shows that 6 of the 7 holdout failures are abstentions on readable English. Examples:
    "stressful" against the lexicon's "stress", and "#mealprep".
- **Remaining problems:** inflected forms and compound tags are not recognised. This is a
  generalisation problem, not missing vocabulary.
- **Architecture:**
  - **Inflection folding** for Latin tokens of five or more letters that do not match exactly:
    - suffixes -s, -es, -ies→y, -ed, -ing (undoing a doubled final consonant and restoring a
      final e), -ful and -ness;
    - the candidate stem must equal a lexicon **word**;
    - -ly and -er are excluded: "lovely" is not romance and "player" is not "play".
  - **Compound hashtag segmentation** for an uncurated Latin tag of six or more letters:
    - split it into two parts of at least three letters, where both parts are lexicon words or
      known tag fillers ("status", "quotes", "video", "reels", "edit", "vibes", "life", "daily",
      "lover", "prep", "tips");
    - score the lexicon parts at caption weight;
    - the whole tag must be covered, so `sadhguru` stays unmatched.
  - Both are a change to scoring, so they are covered by the `LEXICON_VERSION` 16 bump.
- **Tasks:**
  1. Write `stemCandidates`, with tests.
  2. Write `segmentHashtag`, with tests.
  3. Wire both into `scoreText` and the hashtag pass.
  4. Evaluate on dev, then on the unit corpora, then read holdout once.
- **Files:** `src/shared/text-normalize.ts`, `src/shared/classifier.ts`,
  `tests/text-normalize.test.js`, `tests/classifier.test.js`.
- **Dependencies:** Phase 1.
- **Decision:** generalise matching; do not enumerate inflections in the lexicon.
- **Alternatives:**
  - A Porter stemmer: over-aggressive ("news"→"new", "gaming"→"game" are both fine, but
    "organ"/"organization" merges are not).
  - An embedding model: Phase 6.
- **Security and privacy:** none new.
- **Performance:** included in the Phase 1 budget.
- **Regression tests:**
  - "stressful week", "#mealprep", "#sadstatus" are recognised.
  - "#sadhguru", "lovely outfit", "a good player" are not recognised.
  - The existing false-positive tests pass.
- **Acceptance:** dev accuracy rises or holds with zero new wrong labels; all classifier tests
  pass.
- **Done:** holdout read once and recorded.

## Phase 3: On-screen text channel (M)

- **Current:** only the caption, hashtags and audio are read. 27_ rules out OCR, speech
  recognition and frame capture. It leaves two legitimate sources open: text Instagram puts in the
  DOM, and subtitle cues the page has already loaded.
- **Previous attempts:** none; 27_ deferred them pending live DOM observation.
- **Remaining problems:**
  - Text-free captions on reels whose video carries words.
  - Unknown whether Instagram exposes these sources on Reels at all.
- **Architecture:** `extractScreenText(container)` in `extractor.ts`, from two sources only.
  1. **Image descriptions:** `img[alt]` inside the container. Only the quoted part after
     Instagram's "text that says …" is kept, which is text Instagram itself read off the image.
     Descriptions of people or objects ("2 people", "smiling") are discarded. Profile-picture
     alt text is skipped.
  2. **Loaded subtitle cues:** `video.textTracks` whose kind is subtitles or captions, whose mode
     is already `showing` or `hidden`, and whose `cues` are non-null. The extension never changes
     a track's mode, because changing it triggers a fetch. It never fetches a track URL and never
     reads pixels or audio.
  - The text is capped at 500 characters and stored as `screenText` with `screenTextSource`.
  - It is classified as authored text at caption weight, and is dropped in minimal mode exactly
    like the caption.
  - It is counted in extraction health and shown in the diagnosis. It is exported in the CSV.
- **Tasks:**
  1. Extractor.
  2. Merge, which follows the same snapshot-wins rule.
  3. Message validation.
  4. Event field.
  5. Minimise.
  6. Classifier input.
  7. Analysis sufficiency.
  8. Health counter.
  9. CSV.
  10. Reclassify.
  11. HUD.
  12. Privacy text.
- **Files:**
  - content: `src/content/extractor.ts`, `src/content/index.ts`, `src/content/hud.ts`;
  - shared: `src/shared/types.ts`, `src/shared/messages.ts`, `src/shared/pending-views.ts`,
    `src/shared/classifier.ts`, `src/shared/analysis.ts`, `src/shared/health.ts`,
    `src/shared/csv.ts`;
  - background: `src/background/minimize.ts`, `src/background/reclassify.ts`, `src/background/db.ts`;
  - docs: `PRIVACY.md`, `docs/store-listing.md`;
  - tests: `tests/extractor.test.js` and others.
- **Dependencies:** Phases 1–2, because the classifier input changes once.
- **Decisions:**
  - Only text that is already present; nothing is fetched or captured.
  - People descriptions are never stored.
- **Alternatives:**
  - OCR: not supportable (27_).
  - Fetching the subtitle file: rejected, because it calls Instagram endpoints the page did not
    choose to load.
- **Security and privacy:**
  - The new field gets the same retention, deletion, export and minimal-mode treatment as the
    caption.
  - PRIVACY.md and the listing are updated.
  - Only text stripped of the Instagram description sentence is stored.
- **Performance:** one `querySelectorAll('img[alt]')` and one read of `textTracks` per
  snapshot. No `innerText`, so no forced layout.
- **Regression tests:**
  - Alt text with and without "text that says"; profile-picture alt; descriptions of people
    discarded.
  - Tracks: disabled (ignored), showing, hidden with cues, and null cues.
  - Minimal mode drops the field.
  - A reel with only screen text classifies.
  - CSV round-trip.
- **Acceptance:** all of the above pass; no network request in the package; field documented.
- **Done:** merged, documented, and marked "unvalidated live" until 16_ step 6b observes it.

## Phase 4: Metadata quality and identity verification (M)

- **Current:** `analysis.ts` statuses, `diagnoseReel`, extraction health panel, shortcode-source
  counters.
- **Previous attempts:** fully built through 1.2–1.4.
- **Remaining problems:**
  - No per-reel record of which channels supplied text.
  - Screen text has to join the sufficiency rule.
- **Architecture:**
  - `analysis.signals` gains `screenText`.
  - "Sufficient input" counts screen text.
  - Identity needs no change: fiber shortcode, then `author|video`, plus same-reel checks
    (verified by 837 lines of extractor tests).
- **Tasks:**
  1. Add the screen-text signal to the analysis and diagnosis wording.
  2. Update the coverage report.
- **Files:** `src/shared/analysis.ts`, `scripts/coverage-report.mjs`, `tests/analysis.test.js`.
- **Dependencies:** Phase 3.
- **Decision:** no identity redesign without live evidence of a fault.
- **Alternative:** URL-based identity is rejected (dom-notes: the URL does not track the active
  reel).
- **Security and privacy:** none new.
- **Performance:** none.
- **Tests:** a screen-text-only reel is "sufficient" and diagnosed correctly.
- **Acceptance and done:** tests pass; coverage report shows the channel.

## Phase 5: Confidence and abstention validation tooling (M)

- **Current:**
  - Confidence is a heuristic (strength × separation), documented as not a probability.
  - `eval-reviews.mjs` scores review labels.
- **Previous attempts:** none measured selective accuracy.
- **Remaining problems:** nobody can see whether higher confidence actually means higher accuracy,
  or what an abstention threshold costs.
- **Architecture:** `scripts/selective-accuracy.mjs` reads a benchmark JSON or a CSV export with
  review columns and reports:
  - accuracy at each coverage level (the risk–coverage curve);
  - expected calibration error over 5 bins;
  - abstentions broken down by status;
  - the sample size behind every number, with a warning below 100 labelled reels.
- **Tasks:** write the script, test the pure metric functions, and document it in the live
  protocol.
- **Files:** `scripts/selective-accuracy.mjs`, `scripts/lib/metrics.mjs`, `tests/metrics.test.js`,
  `docs/doomscroll-2/16_LIVE_VALIDATION_PROTOCOL.md`.
- **Dependencies:** Phase 2.
- **Decision:** measure before recalibrating. Confidence is not re-mapped until labelled data
  exists (B1).
- **Alternative:** Platt or temperature scaling on the benchmark. Rejected: it would be fitted on
  developer-written data.
- **Security and privacy:** runs locally on the person's own export.
- **Performance:** n/a.
- **Tests:** metric functions on hand-computed cases.
- **Acceptance and done:** the script runs on both benchmarks and the numbers are recorded in §20.

## Phase 6: Learned and semantic models (O)

- **Current:**
  - The zero-shot NLI build (`DOOMSCROLL_MODEL=1`) is a separate experimental package that
    combines with the rules.
  - The trainer (`train-text-baseline.mjs`) is fixed and reports its floors.
  - Embedding feasibility has been measured (25_).
- **Previous attempts and why they failed:**
  - The trained models had 67 rows for 22 classes: memorisation, not learning (24_).
  - Embeddings lost on English because a description-cosine classifier is weaker than curated
    rules on in-domain text.
  - NLI is strong on English but has no Hindi.
- **Proposed architecture (when evidence exists):**
  - **Hybrid cascade:** rules first; when the rules abstain on sufficient input, ask a local
    model. Accept the model's answer only above a margin chosen on a validation split of human
    labels.
  - The model would be multilingual-e5-small or NLI, chosen by a paired comparison on the same
    frozen test rows.
  - It ships only in the separate model build until it beats the rules on independent labels.
- **Tasks this round:** none in production. The review export already feeds the trainer and the
  evaluation scripts.
- **Dependency:** B1 and B2, meaning at least 2,000 human-labelled Reels, at least 200 per
  script, grouped by creator.
- **Decision:** no model in the default package. The rules build remains the fallback.
- **Alternative:** a paid API. Rejected by the brief.
- **Security and privacy:** any model runs offline in the offscreen document; no text leaves the
  device.
- **Performance:**
  - The model build loads lazily.
  - Under 1 GB resident memory, or the model is not offered.
- **Acceptance (future):** a paired bootstrap shows the hybrid better on the frozen test rows,
  with no class below the rules by more than its confidence interval.
- **Done:** documented here; no code.

## Phase 7: Reminder freshness (M)

- **Current:** notify on a run of 5, or on 5 of the category anywhere in the 30-reel window.
- **Previous attempts:** in 22_ the shipped rule can fire a median of 8 reels after a short
  pattern ended, in 181 and 187 of 2,000 sessions.
- **Remaining problems:** stale reminders (R-4).
- **Architecture:**
  - `detectPattern` reports `recentCount`: reels of the category among the last 5 classified
    reels.
  - `levelFor` needs `recentCount ≥ 2` for the window-count path. The run path is fresh by
    construction.
  - This is the "recent 2/5" candidate as defined before validation in 22_, not re-tuned.
- **Tasks:**
  1. Field.
  2. Rule.
  3. Log column.
  4. Simulation re-run on dev and validation, to confirm the shipped code equals the simulated
     candidate.
  5. Update 22_.
- **Files:**
  - `src/shared/patterns.ts`, `src/shared/intervene.ts`, `src/background/detect.ts`,
    `src/background/intervene.ts`, `src/shared/types.ts`;
  - `scripts/reminder-tradeoff.mjs`;
  - `tests/intervene.test.js`, `tests/patterns.test.js`.
- **Dependencies:** none.
- **Decision:** adopt the candidate. The owner's plan lists "Improve reminder freshness"; 22_
  showed it halves stale reminders at a 1–2 point cost in sudden-shift recall.
- **Alternative:** keep the shipped rule. Rejected per the owner's plan.
- **Security and privacy:** none.
- **Performance:** counting 5 reels.
- **Regression tests:**
  - Window 5 + recent 1 → no notify.
  - Window 5 + recent 2 → notify.
  - Run 5 → notify regardless.
  - Older detections without the field behave as before.
- **Acceptance:** the simulated stale rate for the shipped code equals the candidate's in 22_ on
  both splits.
- **Done:** tests, simulation and doc updated.

## Phase 8: Similar-content clustering and topic concentration

- **Current:** `summarizeSimilarity` gives the longest similar run and diversity; report-only.
- **Previous attempts:** thresholds provisional (B5).
- **Remaining problems:**
  - Repetition the taxonomy has no word for (the same meme or feud) is invisible.
  - Sessions do not say what repeated.
- **Architecture:**
  - **(M) Descriptive clusters:** `clusterReels(events)` does a greedy leader clustering on the
    existing vectors at `SIMILAR`. Clusters of three or more are labelled by their most frequent
    hashtag or word. The session details show "Repeated themes: #x (7 reels)".
  - **(M) Topic concentration:** the top category's share, and the effective number of categories
    (exp of entropy) over classified reels, shown in the session summary.
  - **(O) Trigger:** similarity-based reminders stay off until annotated pairs exist to set
    thresholds (B5).
- **Tasks:**
  1. `clusterReels` and its tests.
  2. Concentration and its tests.
  3. Session summary field.
  4. Sessions UI.
- **Files:** `src/shared/similarity.ts`, `src/shared/insights.ts`, `src/options/Sessions.tsx`,
  `tests/similarity.test.js`, `tests/insights.test.js`.
- **Dependencies:** Phase 1 (normalised text).
- **Decision:** describe repetition, do not act on it.
- **Alternative:** embedding clusters (Phase 6).
- **Security and privacy:** computed in memory from stored text; nothing persisted; unavailable
  in minimal mode.
- **Performance:** O(n·k) for a session of up to 500 reels, under 20 ms.
- **Tests:** identical-hashtag reels cluster; unrelated reels do not; minimal mode gives null.
- **Acceptance and done:** UI shows themes; tests pass.

## Phase 9: Multiple-tab behaviour (M)

- **Current:**
  - The session is shared across tabs.
  - Time budget intervals are unioned.
  - Pattern reminders go only to the tab that reported the reel.
  - The test notice goes to every Instagram tab.
  - A break started in any tab applies everywhere.
- **Previous attempts:** 945d4ea settled the tab-refusal race.
- **Remaining problems:**
  - **R-8:** a real card replacing a test card leaves the test `rendered`, so it is settled 30
    minutes later as no-response.
  - A test notice answered in one tab stays on screen in the others, and their later timeouts
    are noise.
  - A pattern card left open in one tab when a break starts in another is not withdrawn.
- **Architecture:**
  - The content script tracks `activeTestId`.
  - A real reminder replacing it records the test as `cancelled`/`superseded`.
  - Answering or expiring a test writes `doomscroll:testNoticeEnded = id`; other tabs hide their
    copy without recording anything.
  - A break starting withdraws an open gentle card as `cancelled`/`superseded`.
- **Tasks:** these three, plus tests.
- **Files:** `src/content/index.ts`, `src/shared/notification-health.ts` (key constant),
  `tests/content-intervene.test.js`, `tests/notification-health.test.js`.
- **Dependencies:** none.
- **Decision:** coordinate through `chrome.storage` events, as breaks already do. No `tabs`
  query.
- **Alternative:** a worker-side tab registry via `chrome.tabs.query`. Rejected: it widens API use
  for no extra correctness.
- **Security and privacy:** none.
- **Performance:** one storage event per test.
- **Regression tests:**
  - Real card over test → test cancelled.
  - Test dismissed in tab A → tab B hides it, with no second record.
  - Break in tab A → gentle card in tab B cancelled.
- **Acceptance and done:** R-8 closed; tests pass.

## Phase 10: Notification controls (M)

- **Current:** reminders on or off, channel, setup card, time-reminder snooze from the popup.
- **Previous attempts:** none for a temporary pause.
- **Remaining problems:** the only way to quiet reminders for an evening is to switch them off and
  remember to switch them back on.
- **Architecture:**
  - Setting `remindersPausedUntil` (epoch ms, 0 = none).
  - Pattern decisions are suppressed with reason `paused`, and the time budget still counts but
    does not deliver.
  - The popup offers "Pause reminders: 1 hour / until tomorrow" and "Resume". The options page
    shows the pause state.
- **Tasks:**
  1. Setting and its validation.
  2. Decision reason.
  3. Time path.
  4. Popup.
  5. Options page.
  6. Notification health wording.
- **Files:**
  - `src/shared/settings.ts`, `src/shared/types.ts`, `src/shared/defaults.ts`,
    `src/shared/intervene.ts`, `src/background/intervene.ts`, `src/background/time-reminder.ts`;
  - `src/popup/Popup.tsx`, `src/options/Options.tsx`;
  - tests.
- **Dependencies:** Phase 9.
- **Decision:** a pause has an end; reminders never silently stay off.
- **Alternative:** quiet hours by clock. Deferred; a pause covers the need with less UI.
- **Security and privacy:** none.
- **Performance:** none.
- **Regression tests:**
  - A paused pattern decision is suppressed with reason `paused`.
  - The pause expires on its own.
  - The time budget accumulates while paused and delivers after the pause ends.
  - Settings validation rejects junk.
- **Acceptance and done:** tests and the e2e popup test pass.

## Phase 11: Local classification correction (M)

- **Current:**
  - The blind review stores human topic and tone separately from the prediction, for evaluation.
  - Nothing in the dashboard uses it.
- **Previous attempts:** review card (1.3, blind since 945d4ea).
- **Remaining problems:** correcting a wrong label has no effect on what the person sees.
- **Architecture:**
  - `effectiveCategory(event)`:
    - the human tone if given, else the human topic;
    - both deliberately empty with "other" → `neutral`;
    - "unsure" keeps the prediction;
    - otherwise the stored category.
  - Used by session composition, concentration, the colour strip and its text description, and
    the CSV export. The strip marks the label as "your label".
  - **Changed during implementation:** daily aggregates, the baseline, run lengths and the
    detector keep the automatic label. Rebuilding a day's aggregate from corrections would have
    fed human labels into the detector's baseline for reviewed reels only, mixing two label
    sources. The detector reads one consistent source, and past reminders stay explainable.
  - The prediction, its version and the review are all kept, so evaluation stays possible.
- **Tasks:**
  1. `effectiveCategory`.
  2. Insights.
  3. UI marker and immediate refresh after saving.
  4. CSV column `effectiveCategory`.
- **Files:**
  - `src/shared/review.ts`, `src/shared/aggregation.ts`, `src/shared/insights.ts`;
  - `src/background/index.ts`, `src/background/aggregator.ts`;
  - `src/options/Sessions.tsx`, `src/shared/csv.ts`;
  - tests.
- **Dependencies:** none.
- **Decision:** a correction changes the display and statistics, not the detector's past
  evidence or the stored prediction.
- **Alternative:** per-user lexicon learning from corrections. Optional (§19), because a few
  corrections would overfit.
- **Security and privacy:** local; deleted with the reel.
- **Performance:** none; computed on read.
- **Regression tests:**
  - Mapping table.
  - Session composition reflects the correction.
  - Reclassification keeps the correction.
  - CSV column.
- **Acceptance and done:** tests pass; corrected reels show "your label".

## Phase 12: Dashboard, onboarding and accessibility (M, bounded)

- **Current:** setup card (1.4), welcome, health panels, review card, tested for keyboard and
  labels (`dashboard-a11y.test.js`).
- **Remaining problems:** the new UI from Phases 8, 10 and 11 must meet the same standard.
- **Architecture:** no redesign.
  - New controls are native buttons with visible labels.
  - Status changes go through the existing `role="status"` regions.
- **Tasks:** accessibility tests for the new controls; copy review.
- **Files:** `src/options/*`, `src/popup/*`, `tests/dashboard-a11y.test.js`.
- **Dependencies:** 8, 10, 11.
- **Decision:** polish only; no new screens.
- **Security and privacy:** n/a.
- **Performance:** n/a.
- **Acceptance and done:** the accessibility tests cover every new control.

## Phase 13: Privacy and security (M)

- **Tasks:**
  1. PRIVACY.md, the store listing and the README describe screen text, pause and corrections.
  2. The sensitive-data scan and the AI-name scan are clean.
  3. Manifest permissions unchanged.
  4. No network APIs in the package (verify-package).
  5. CSP unchanged.
- **Acceptance:** the scans pass; `scripts/verify-package.mjs` passes; documentation matches
  behaviour.
- **Done:** checked in Phase 16.

## Phase 14: Storage, migrations and performance (M)

- **Current:**
  - IndexedDB with migrations in `db.ts`.
  - Analysis is stored per row.
  - Lexicon-version relabelling.
- **Tasks:**
  1. `screenText` is optional on the row, so no schema change is needed; old rows read null.
  2. The v15→v16 relabel runs through `reclassifyIfLexiconChanged` and keeps reviews and
     minimal rows.
  3. Re-run `bench-browser.mjs` and check the history report at 10k rows stays within 10% of
     1.4.0.
- **Acceptance:**
  - A relabel test on a v15 history passes.
  - Benchmark within budget.
- **Done:** numbers in §20.

## Phase 15: Code removal and release documentation (M)

- **Tasks:**
  1. Find unused exports and files with `tsc` and grep. Remove only what nothing imports and no
     test covers.
  2. Move the root historical reports into `docs/history/` so the package root reads cleanly.
     Content is unchanged.
  3. CHANGELOG, README, and a 29_ report for this round.
- **Acceptance:** the build, tests and lint pass after removal.

## Phase 16: Release-candidate package and final verification (M)

- **Version:** decided at packaging, by the CHANGELOG rule. A new sprint that adds features gives
  a minor bump.
- **Checks:**
  - typecheck, lint and unit tests;
  - packaged-browser tests;
  - mutation checks on the new rules;
  - package verify, reproducible build and SHA-256;
  - sensitive-data and AI-name scans.
- **Done:** RC zip built, all checks green, report written.

## Phase 17: Live validation and publication (owner)

- Run 16_ on the RC, including the new screen-text observation step.
- Label at least 200 Reels per script in the review card, then run `coverage-report` and
  `selective-accuracy`.
- Decide on publication. Nothing is pushed or submitted without approval.

---

## 18. Mandatory vs optional summary

| Item from the owner's checklist | Phase | Class |
| --- | --- | --- |
| Reliable caption extraction | existing + 3 | M (verified in automation; live: 17) |
| Hashtag-independent classification | 1, 2, 3 | M |
| Legitimately accessible subtitle extraction | 3 | M |
| Metadata quality assessment | 4 | M |
| Reliable Reel identity association | 4 | M (verification) |
| Improve contextual text classification | 1, 2 | M |
| Benchmark existing zero-shot model | 6 (done, 06_/23_) | — |
| Develop a lightweight hybrid classifier | 6 | O (needs B1) |
| Improve Hindi and Hinglish support | 1 | M |
| Implement semantic similarity prototype | existing + 8 | M (descriptive) |
| Validate confidence and abstention | 5 | M (tooling); values need B1 |
| Semantic repetition detection | 8 | M descriptive / O trigger |
| Similar-content clustering | 8 | M |
| Topic concentration analysis | 8 | M |
| Improve reminder freshness | 7 | M |
| Resolve multiple-tab behaviour | 9 | M |
| Finalise onboarding | 12 (setup card exists) | M |
| Improve notification controls | 10 | M |
| Finalise dashboard design | 12 | M (bounded) |
| Add local classification correction | 11 | M |
| Improve accessibility | 12 | M |
| Complete privacy controls | 13 | M |
| Complete database migrations | 14 | M |
| Optimise browser resource consumption | 14 | M |
| Verify security and privacy | 13, 16 | M |
| Remove unnecessary code | 15 | M |
| Complete release documentation | 15 | M |
| Build final production package | 16 | M |

## 19. Deferred (not in this round)

- Clock-based quiet hours.
- Per-user lexicon learning from corrections.
- A similarity-based reminder trigger (B5).
- A multilingual model in any package (B2).
- The R-5 detector change for short loops, which needs a rule validated on fresh seeds.
- A store screenshot refresh (owner, with the RC).

## 20. Progress and results

All mandatory phases (1–5 and 7–16) are implemented and verified in automation. The full
results are in docs/doomscroll-2/29_FINAL_PRODUCT_REPORT.md. Phase 17 (owner live validation)
is outstanding.

| Phase | Commit | Result |
| --- | --- | --- |
| 1–2 | `393f798` | Lexicon v16. Dev 58→61/67; holdout 41→43/48, read once, no new errors. Hindi probe 8/8, partly in-sample |
| 3–4 | `6e671ee` | On-screen text from image descriptions and loaded subtitle cues; identity unchanged (no live fault) |
| 5 | `6b04072` | Selective accuracy: dev 0.953 at 64/67 answered, holdout 0.977 at 44/48; under-confident |
| 6 | — | Optional; not run. Needs B1/B2; earlier results (24, 25) stand |
| 7 | `b82ba6d` | Late reminders 181→98 and 187→112; shift detection −1.4 to −2 points |
| 8 | `c684157`, `d09a4e3` | Themes and concentration in session summaries |
| 9 | `730b945` | Cross-tab test dismissal; test superseded by a real reminder (R-8); break withdraws an open reminder |
| 10 | `c4fdbc8` | Pause for an hour or the rest of today |
| 11 | `86f6864` | Correction shown in the strip and export; aggregates keep predictions |
| 12 | `d96c7ad` and the release commit | Focus and announcement; axe-core 0 violations in 5 views |
| 13 | `157e526` | Docs; permissions unchanged; no network APIs in the bundle |
| 14 | `b71b25a` | No schema change; sessions 42–46 → 23–31 ms at 10k rows |
| 15 | release commit | No dead code; CHANGELOG, 29, BLOCKERS |
| 16 | release commit | 1.5.0; 1,280 unit and 23 browser tests pass; reproducible zip |
