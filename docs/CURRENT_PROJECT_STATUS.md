# Current project status

> **Newer verdict:** [final strategic assessment](DOOMSCROLL_FINAL_STRATEGIC_ASSESSMENT.md), later the same day. Where they differ, that page is right. Correction: this page calls 1.3.0 the public version; the store has **1.1.0**.

Independent check of 23 December 2026. Code tested: `integration/next-build` at `4639ef7620cb412fb8201fe3e79d207361e25a8d`, from fresh clones. No application code was changed. This page replaces earlier status reports; the list of work is in the [tracker](TRACKER.md).

Words used here: **works** = checked by running it; **made-up** = pages, captions or feeds written for testing, which never prove accuracy on Instagram; **unknown** = nobody has measured it.

## 1. Executive summary

- **The counting and limit part is good.** Counting Reels, timing, the time limit, the Reel limit, history, export and delete all work in the packaged extension on made-up pages. All 1,803 unit tests and all browser tests that apply pass.
- **The recognition part is still a word list.** It names a topic for 28 of the owner's 61 real Reels. Whether those topics are right has never been measured. No language model is in the build people would get.
- **The headline feature does not work for its owner.** The personalized reminder ("your feed has turned sad") could not have fired once on an older export of 826 views over 26 days. The best 30 Reels in a row held 3 usable emotional labels; it needs 5. The best fortnight held 10; it needs 20. Earlier reports only discussed its false alarms.
- **Its false-alarm limit is also still missed**, slightly worse than reported before: up to 5.0% against a limit of 3.5%.
- **New release blocker found.** Since 1 August 2026 the Chrome Web Store requires an extension to tell existing users when its data practices change. People who update from the public 1.3.0 are told nothing.
- **Not ready for public release.** Blockers: a signed-in live test, that notice, the public privacy page, and owner decisions.

## 2. Repository and branch state

| Question | Answer |
|---|---|
| Most complete branch | `integration/next-build`, `4639ef7`, same locally and on GitHub. 126 commits and 310 files ahead of `main` (`c417a4e8`, version 1.3.0) |
| Work stranded elsewhere | None. The 10 other project branches on GitHub, and `main`, have 0 commits missing from integration. All 18 other clean worktrees are contained in it. No stashes |
| Only unmerged commits | Five automatic dependency branches, one commit each |
| Unsaved work | The original `~/Desktop/Doomscroll` folder: 59 changed and 28 new files. All 87 are byte-identical to `baseline/v1.9.2-reviewed` (`128ff3a`), so nothing is at risk |
| Pull requests | #14 (this branch to `main`) open, 6 of 6 checks passed. #12 draft and out of date. #5, 7, 8, 9, 13 dependency updates |
| Features lost by merging | None found: tests of every merged branch are present and pass |
| Database | Version 6, upgrade is additive; `tests/db-migration.test.js` passes |
| Models | Not in Git. Pinned by hash in `scripts/model-assets.json`, `whisper-assets.json`, `encoder-models.json`, `small-encoder.json` |
| Notes left in code | No TODO or FIXME. No unit test is skipped |

**Does the package match the source?** A fresh build does, and two separate builds are byte-identical. The owner's test build in `doomscroll-next/dist` is older: its only difference is a version label of the speech model, which it does not contain. It behaves the same, but the [release candidate page](release-candidate.md) names that older build.

| Package | ZIP size | SHA-256 |
|---|---|---|
| Rules, current source (`1.9.2/rules/capture-2/8533d5ec9842`) | 154,179 bytes | `0d8e5bc122a68baa0e02651514c08c7ccea1d8aef387fb3b21b4ca8a13d21625` |
| Rules, owner's test build (`…/3a4d5be1f091`) | 154,182 bytes | `e98a21157f155ce0a552300da2993796ca955c69695534a92e4aad43171b2c9d` |
| Test build, DeBERTa | 128 MB | `f70d231126c440f2849a9774c67fe24056fe1701a96582d57c733739d757d7b8` |
| Test build, E5 Mini | 102 MB | `e2f60af19de121aba1651017e927b98281d4576f96968080e2ea9af4af89098c` |
| Test build, E5 Small | 147 MB | `547410fb8e4281fa91381c337f6ce93cbcfed95133b9876212c98af2f5118164` |

**Clutter.** Seven old reports in the main folder describe earlier versions as if current (`PROJECT_STATUS`, two `STRUCTURAL_REPORT`s, two `IMPLEMENTATION_*`, `FINAL_PRODUCT_PLAN`, `VERIFICATION_REPORT`), and so does the `docs/doomscroll-2` folder. *Done later the same day:* the seven are in [archive](archive/README.md), and the folder has a note saying it is historical.

## 3. Changes since the previous assessment

The previous status page was written at `736f498` and last edited at `c240769`.

| Change | Commit |
|---|---|
| Time reminder waits one minute, not ten, after the Reel limit | `16ed819` |
| Computer sleep is no longer counted as watch time | `17d291f` |
| Test builds: smaller E5 with the same answers and half the memory | `b7c61f8` |
| 30 of 30 views counted on real Instagram, as a visitor, three different Reels | `83a8244` |
| Test builds: speech encoded once instead of twice | `43aaf99` |

**Earlier claims corrected by this check**

| Earlier | Now |
|---|---|
| False reminders miss the limit in 3 of 80 cases, worst 4.8% | 7 of 160 with two new seeds, worst **5.0%** |
| Personalized reminders "85% done" | On the owner's own history they cannot fire at all |
| Privacy work only needs the hosted page updated | Updating users must also be told, inside the extension |
| Full E5 build and accessibility on Chrome 116 not retested | Both now pass |

## 4. The 20 cards

Percentages are a judgement against each card's own acceptance list, not a measurement. "Labels" = human labels are needed.

| Card | Done | Release build? | In one line |
|---|---|---|---|
| B01 Source preservation | 100% | yes | Verified again, byte by byte |
| B02 CI and dependencies | 95% | yes | 0 known vulnerabilities; five update branches wait |
| B03 Reminders | 70% | yes | Limits work; personalized reminder does not in practice |
| B04 Emotional precision | 75% | yes | Good on made-up text; real precision unknown |
| B05 Capture | 85% | yes | Needs the signed-in live test |
| B06 Records and diagnostics | 100% | yes | Works, old history readable |
| B07 Media safety | 85% | no | Works; ordinary laptop not measured |
| B08 Labelling tools | 60% | tool | Tool ready, **zero labels** |
| B09 Label list | 60% | no | Draft, not frozen, not used by the extension |
| B10 Evaluation | 60% | tool | Runs; nothing real to evaluate |
| B11 Baselines | 50% | tool | Runs; no real result |
| B12 Language models | 50% | no | Three in test builds; none can be chosen |
| B13 Confidence and fusion | 40% | no | Tool only; scores are not probabilities |
| B14 New engine | 30% | no | Interface exists, no accepted engine |
| B15 Media schedule | 80% | no | Works; benefit unproven |
| B16 On-screen text | 50% | no | Works on drawn frames only |
| B17 Speech and visual | 20% | no | English speech in test builds; visual not built |
| B18 Insights page | 50% | no | Prototype outside the extension |
| B19 Repetition and goals | 60% | part | Reel limit and wording reminder in; topic goals not |
| B20 Release | 55% | – | Prepared; new blocker found |

### Card details

**B01 Source preservation.** *Goal:* keep the real 1.9.2 work safe and identifiable. *Built and works:* baseline branch, build identity, hashes; all 87 files compared. *Missing or broken:* nothing. *Labels:* no. *Files:* `scripts/lib/build-id.mjs`, [v1.9.2](v1.9.2.md). *Next:* none.

**B02 CI and dependency security.** *Goal:* green checks, no unacceptable advisories. *Built and works:* six GitHub jobs, all actions pinned; `npm audit` 0, signatures verified, private-data scan of 1,644 files including history clean. *Missing:* the accessibility scan does not run on GitHub (it needs `DOOMSCROLL_AXE`); `main` is unprotected. *Labels:* no. *Can be done now:* scan in CI, batch the dependency branches. *Files:* `.github/workflows/ci.yml`. *Next:* `chore/dependencies`.

**B03 Notification reliability.** *Goal:* reminders that arrive, once, for the right reason. *Built:* time, Reel, wording and personalized reminders; page and desktop delivery with fallback; status log. *Works:* limits, snooze, pause, break, several tabs, worker restarts, refused permission, one real minute in the packaged build. *Broken:* false-alarm limit missed (7 of 160 cases); personalized reminder starved of evidence (section 11). *Labels:* for the personalized one, yes. *Can be done now:* count near-identical Reels once; say honestly in Settings when it cannot work yet. *Files:* `src/background/{detect,intervene,time-reminder,count-reminder,coordination}.ts`, `src/shared/{patterns,reminder-evidence}.ts`. *Left:* live test, ≤3.5% in every case. *Next:* `fix/duplicate-evidence`.

**B04 Emotional precision.** *Goal:* stop false emotional labels. *Built and tested:* negation, everyday uses of sad words, cut-off captions. Literal captions wrongly called emotional: 0 of 25 and, on the unseen set, 3 of 40; genuine ones kept 25 of 25 and 33 of 40. Both guardrails pass. *Broken:* new made-up captions still gave false tones: a game caption with "dhokha" and a film edit with 💔 were both called breakup. Neither is strong enough to start a reminder. *Labels:* yes, for real precision (gate 90%). *Files:* `src/shared/{tone-evidence,classifier}.ts`. *Next:* pilot labels.

**B05 Capture and extraction.** *Goal:* right Reel, right time, right caption. *Works:* 200 and 100 fast views on a made-up feed that reuses its slots: all saved, none missing a caption, **none given another Reel's caption**. 30 of 30 live as a visitor. *Missing:* 30 different Reels signed in; the 98% goal over hundreds of views. *Labels:* no. *Files:* `src/content/{index,extractor,dom,main-world,dwell-timer}.ts`. *Next:* the owner's live test.

**B06 Provenance and diagnostics.** *Goal:* know which version made each label. *Works:* build, word list and engine versions saved with each view; diagnostics panel; exports; old rows readable. *Missing:* nothing on the card. *Labels:* no. *Files:* `src/shared/{analysis,provenance,csv}.ts`, `src/background/audit.ts`. *Next:* none.

**B07 Media safety and benchmarks.** *Goal:* measured cost, off by default, nothing kept. *Works:* mismatched requests refused, no samples in history, text fallback. *Tool, since repaired:* `scripts/bench-media.mjs` could not time text in the E5 builds because it always sent DeBERTa's version; the extension correctly refused it. *Missing:* an ordinary 8 GB laptop. *Labels:* no. *Files:* `src/content/media.ts`, `src/background/model.ts`. *Next:* time it on an ordinary laptop.

**B08 Annotation.** *Goal:* trustworthy human labels. *Built and tested:* blind labelling page, checks, agreement, leak-free splits, on made-up data. *Missing:* every label, a second reader, ethics advice. *Labels:* this card is the labels. *Files:* `scripts/annotation.mjs`, `scripts/lib/annotation.mjs`. *Left:* agreement of at least 0.70. *Next:* 50 pilot Reels.

**B09 Taxonomy and contract.** *Goal:* separate topic, tone, format and unknown. *Built:* draft contract used by the tools. *Missing:* freeze; the release build still stores one combined label. *Labels:* the pilot shows whether the list fits. *Files:* `src/shared/{taxonomy,content-contract}.ts`, [contract](taxonomy-contract.md). *Next:* freeze after the pilot.

**B10 Evaluation.** *Goal:* one fair judge for every model. *Built and tested:* scoring, coverage, intervals, leak checks. *Missing:* any real result. *Labels:* yes. *Files:* `scripts/evaluate.mjs`, `scripts/lib/evaluation.mjs`. *Next:* run on the pilot.

**B11 Baselines.** *Goal:* simple models to beat. *Built:* TF-IDF with logistic regression. *Result here:* trained on the 233 made-up captions in the repository it answered nothing on new ones, so that is far too little text. *Labels:* yes, several hundred. *Files:* `scripts/predict-baseline.mjs`, `src/shared/linear-model.ts`. *Next:* rerun with labels.

**B12 Multilingual recognition.** *Goal:* understand English, Hindi and Hinglish. *Built:* DeBERTa, E5 Small and E5 Mini in test builds; trained heads as tools. *Works:* E5 Mini runs in 55 ms per caption with 0.5 GB (earlier today). *Missing:* evidence that it is right; the converted E5 file states no licence. *Labels:* yes. *Files:* `src/model/engines/*.ts`, `scripts/predict-encoder.mjs`. *Next:* score it on the pilot.

**B13 Calibration and fusion.** *Goal:* know when to stay silent. *Built:* fitting tool with four policies. *Weakness:* in test builds a named word-list result always beats the model, so a model can fill gaps but never correct a mistake. *Labels:* yes. *Files:* `scripts/decide.mjs`, `src/shared/{evidence,model-labels}.ts`. *Next:* wait for labels.

**B14 Production engine.** *Goal:* ship the winner. *Built and tested:* one interface for all engines; views are saved first and improved later. *Missing:* a winner. *Labels:* yes. *Files:* `src/shared/engines.ts`, `src/background/{classify,index}.ts`. *Next:* wait.

**B15 Media scheduling.** *Goal:* never slow the feed. *Works:* 20 views, one every 0.7 s, all saved in 15 ms typical; 14 skipped image and sound because the queue was full. *Missing:* proof that reading them helps. *Labels:* yes. *Files:* `src/background/media-schedule.ts`. *Next:* none now.

**B16 On-screen text.** *Goal:* read words in the picture. *Works:* on drawn frames, English and Hindi. *Missing:* real frames that may be used, and a measured gain. *Labels:* yes, and permission. *Files:* `src/model/recognize.ts`, `src/content/frame-text.ts`, `src/shared/reading.ts`. *Next:* wait.

**B17 Speech and visual.** *Goal:* help with Reels that have no caption. *Built:* English speech from the first 5 seconds, in test builds. *Weak:* on unseen real recordings 26 to 46% of words were wrong; words were invented for 17 of 60 music clips. Hindi speech is not used as evidence. Visual recognition does not exist; two models were only timed. *Labels:* yes, and permission. *Files:* `src/model/speech.ts`, `src/content/media.ts`. *Next:* stop work here until text results exist.

**B18 Insights and dashboard.** *Goal:* show people what their feed was. *Built:* popup, sessions, corrections and exports in the extension; a better page as a prototype. *Missing:* the prototype inside the extension; a real screen reader. *Labels:* no, if it shows unknowns honestly. *Files:* `src/options/*`, `prototypes/content-insights`. *Next:* simplify Settings first.

**B19 Repetition and goals.** *Goal:* reminders about themes the person chooses. *Works:* Reel limit; prompt after five of six Reels with similar wording. *Missing:* topic goals; how often the wording prompt annoys real people. *Labels:* for topic goals. *Files:* `src/shared/repetition.ts`, `src/background/count-reminder.ts`. *Next:* wait for B14.

**B20 Release.** *Goal:* an honest, reproducible release. *Built:* release page, listing text, reproducible package. *Missing:* section 15. *Labels:* no, if no accuracy or AI is claimed. *Files:* `PRIVACY.md`, [listing](store-listing.md), [release candidate](release-candidate.md). *Next:* `fix/update-notice`.

### What is left to accept, and where the code is

| Card | Main functions | Tested how | Left before it can be accepted | Why this percentage |
|---|---|---|---|---|
| B01 | `buildId`, `sourceId` | Compared 87 files | Nothing | All met |
| B02 | CI jobs | Run today | Update branches handled | Only upkeep left |
| B03 | `runDetection`, `maybeIntervene`, `tickBudget`, `checkReelCount`, `asEvidence` | Unit, browser, 160 simulated cases | ≤3.5% everywhere; live check; enough evidence to act | Limits done; the fourth reminder does not work in practice |
| B04 | `toneIsSupported`, `maskLiteralIdioms` | Made-up captions | 90% right on real watched tones | Both practice limits pass; real one unmeasured |
| B05 | `activeReelContainer`, `reconcileActiveReel`, `readCaption`, `isSameReel`, `mergeExtractions` | Unit, browser, 300 fast views, visitor check | 98% of signed-in Reels | One live test left |
| B06 | `analyze`, `sourceOutcomes`, `auditView` | Unit, migration, browser | Nothing | All met |
| B07 | `samplePlayer`, `recognizeMedia`, `cancelInference` | Browser, timing | 8 GB laptop | One measurement left |
| B08 | `prepare`, `validate`, `agreement`, `linkedGroups` | Made-up labels | 50 labels, second reader, agreement 0.70 | Tool only |
| B09 | `fromEvent`, `effective`, `labelProblems` | Unit | Freeze; use in the extension | Draft only |
| B10 | `evaluate`, `compare`, `clusterIntervals` | Made-up labels | First real result | Tool only |
| B11 | `vectorize`, `predict` | Made-up labels | Result on real labels | Tool only |
| B12 | `classifyWithModel`, `modelResult` | Browser, made-up captions | One model chosen fairly | Runs, unproven |
| B13 | `resolveEvidence`, `combineWithRules` | Made-up labels | Levels fitted on real labels | Tool only |
| B14 | `classifyReel`, engine interface | Unit, browser | ≥75% right when named, and better than the lists | Frame without an engine |
| B15 | `createMediaSchedule`, `textIsEnough` | Unit, browser | Shown to help; laptop | Works, value unknown |
| B16 | `readFrame`, `confidentText`, `isBetterFrame` | Drawn frames | Real frames, measured gain | No real test |
| B17 | `listen`, `fuseText` | Public recordings | 10 points gain on Reels without captions | Half of it does not exist |
| B18 | Popup and settings pages | Browser, accessibility scan | Page inside the extension, screen reader | Prototype only |
| B19 | `checkReelCount`, wording check | Unit, browser | Topic goals | One of two parts |
| B20 | `package:verify` | Two identical builds | Section 15 | Prepared, blocked |

## 5. Completed and verified

Environment: Node 26.15.0, npm 11.21.3, macOS, Apple M5, 16 GB, Chrome 156 for tests. Every row was run today on `4639ef7`.

| Check | Command | Result |
|---|---|---|
| Clean install | `npm ci` | Pass, 0 vulnerabilities. Warning: 5 packages have install scripts |
| Types, lint | `npm run typecheck`, `npm run lint` | Pass |
| Unit and integration, incl. old databases and exports | `npm test` | **1,803 of 1,803**, 95 files; 87% of statements covered |
| Python research tests | `pytest research/tests` | 10 of 10 |
| Advisories, signatures | `npm audit`, `npm audit signatures` | 0, pass |
| Private-data and secret scan with history | `npm run security:check` | Pass |
| Package and identical rebuild | `npm run package`, `package:verify` | Pass |
| Rules build in the browser, with accessibility scan | `npx playwright test` | 35 passed, 3 skipped |
| Same on Chrome 116, the oldest supported | same | 35 passed, 3 skipped |
| DeBERTa, E5 Mini, E5 Small builds, with generated speech | same | 37 passed, 1 skipped, each |
| Real one-minute reminder, unshortened | `DOOMSCROLL_REAL_MINUTE=1` | Pass |
| 200-Reel scroll, with and without the extension | one-off script | Pass, no growth |

**Skipped tests explained.** The rules build skips three tests of model features it does not contain. Each test build skips the one test meant for the other engine. Together every test ran.

**Failures met.** `bench-media.mjs` stopped on E5 builds (B07); repaired since. *Correction:* this page also said that `eval-evidence.mjs` rejects its sample file. It does not. That file holds practice rows and needs `--dev`, which was left out; the script's message did not say so, and now does. Both are research tools; the extension is not affected.

## 6. Partially implemented

- Personalized reminder: built, tested, rarely able to act.
- Topic and tone are worked out separately but the release build stores one winner.
- Language models, on-screen text and English speech: in test builds only, unproven.
- Insights page: prototype only.

## 7. Missing

- Any human label, so any accuracy figure.
- Recognition of video by its pictures.
- Usable Hindi or Hinglish speech.
- A notice to existing users about new data practices.
- Measurements on an ordinary laptop, Windows, or with a real screen reader.
- Topic goals.

## 8. Confirmed bugs and regressions

No regression was found against the previous assessment.

| # | Priority | Finding | Evidence |
|---|---|---|---|
| 1 | P0 | Updating users get no notice of changed data practices | `src/background/index.ts:950` opens Settings on install only; nothing tells an updated user. The build now also saves on-screen text and reminder records |
| 2 | P1 | Personalized reminder cannot fire on the owner's history | Section 11 |
| 3 | P1 | False reminders above the limit | 7 of 160 cases, worst 5.0% |
| 4 | P1 | A single Hindi word can name the wrong topic | "घर में खाना है … 😂" (comedy) became food; "Rasoi … organize" (home) became food |
| 5 | P2 | One word or emoji still makes a false tone on the dashboard | "dhokha" in a game caption, 💔 on a film edit |
| 6 | P2 | A model can never overrule a wrong word-list answer | `src/shared/model-labels.ts:114` |
| 7 | P2 | A pattern that has ended can still trigger a reminder | 107 of 507 simulated reminders came after a 15-Reel pattern, typically 7 Reels late |
| 8 | P3 | Release page names an older build | Section 2 |
| 9 | P3 | Two research tools fail | Section 5 |

## 9. Classification: how it works and why it fails

| Step | What happens | What is lost |
|---|---|---|
| 1. Find the Reel | The player crossing the middle of the screen (`dom.ts`, `activeReelContainer`) | If Instagram changes its page, this breaks first |
| 2. Identify it | The Reel's code is read from the page's own data; otherwise creator and file name | – |
| 3. Time it | Only while the tab is in front and in use; under a quarter second is ignored (`dwell-timer.ts`) | – |
| 4. Read text | Caption, hashtags, sound name, and subtitles **only if the page already loaded them** (`extractor.ts`) | Most speech and all pictures. A cut-off caption is recovered when the full text is on the page |
| 5. Clean | Reach tags such as #fyp removed, long letters and Hindi spelling variants folded (`caption.ts`, `text-normalize.ts`) | – |
| 6. Match | Fixed word lists for 22 topics and 7 tones (`classifier.ts`, `lexicon.ts`) | **Meaning.** Anything phrased without a listed word is unknown |
| 7. Score | Tag 3, phrase 2, word or emoji 1. One word gives 0.33 | It is a point count, not a chance of being right |
| 8. Decide | Highest wins; ties and weak evidence become unknown; one combined label is stored | The second topic is a hint only |
| 9. Test builds | A model reads the caption; the word lists still win when they named something | The model's better answer, when they disagree |
| 10. Reminder | Only scores of 0.6 or more from a whole caption count (`reminder-evidence.ts`) | Nearly every single-word label |

Other points. Language is judged by script and a few Hinglish words; there is no real language detection in the release build. Corrections by the user win and survive relabelling. When the word list changes, history is relabelled from the saved caption. In 300 fast made-up views no caption went to the wrong Reel.

**Why the listed kinds of Reel are misread.** 30 made-up examples through the real classifier; 27 of them have a subject. The word lists got **8 right, 1 wrong, 18 unknown**.

| Kind | Result | Why |
|---|---|---|
| Movie edits | 1 of 3 | A film or character name is not in the list; a sad line becomes "breakup" |
| Comedy sketches | 1 of 2 | The joke is in the video; "papa" pulled one to family |
| Admissions | 0 of 2 | "Got me into", "cutoff", exam and college names unknown |
| Internships | 1 of 2 | Works with the word itself; "referrals", "SDE" unknown |
| Programming | 1 of 2 | "Python" known, "useEffect" and "reactjs" not |
| Technology | 0 of 1 | "Folding this phone" has no strong listed word |
| Travel | 0 of 1 | Place names unknown |
| Fashion | 1 of 1 | A lifestyle vlog honestly stayed unknown |
| Music video | 1 of 2 | "Out now everywhere" says nothing; the sound title is deliberately weak |
| Gaming | 1 of 2 | Needs the game's tag |
| Relationships | 0 of 2 | Advice without the word "relationship"; one read as romantic |
| Memes | 1 of 2 | Needs a tag or 😂 |
| Educational | 0 of 2 | A question about the world has no topic word |
| Hindi or Hinglish dialogue | 0 of 1 | A famous line is not in any list |
| No caption | Unknown, correctly | Nothing to read |
| Subject only in the picture | 0 of 2 | "look at him" over a dog. Text alone can never solve this |

**Can this design solve it?** Not by adding words: names, slang and places never end. What has to change, in this order: labels; a meaning model for what the lists miss; permission for a confident model to overrule a one-word match; topic and tone stored apart. Pictures come last, only if text proves insufficient. Capture, storage and reminders do not need rewriting.

## 10. Model comparison

**Same test for all:** 78 new made-up captions (22 topics in English, Hindi and Hinglish, plus 12 with no subject), written before any run, SHA-256 `bc843c2d…04a`. Thresholds as shipped or as the tools' default; none adjusted afterwards.

**Read with care.** The captions were written by the same author as the word lists, which **flatters the word lists**. The owner's real Reels got a topic 46% of the time, not 76%. The groups are small, 22 per language. This shows how the methods behave, not how accurate they are on Instagram.

| Method | Named a topic (of 66) | Right when named | Right overall | Macro-F1 | Wrong (of 78) | Correct silence (of 12) | Right: English / Hindi / Hinglish (of 22) |
|---|---|---|---|---|---|---|---|
| **Word lists** (release build) | 50 | 92% | 71% | 0.77 | 4 | 11 | 16 / 14 / 17 |
| DeBERTa zero-shot | 14 | 93% | 20% | 0.26 | 1 | 12 | 8 / 0 / 5 |
| E5 Small or Mini, topic descriptions | 24 | 92% | 33% | 0.40 | 2 | 12 | 9 / 8 / 5 |
| MiniLM, English only | 47 | 50% | 41% | 0.44 | 27 | 5 | 15 / 0 / 12 |
| MiniLM, multilingual | 62 | 61% | 67% | 0.62 | 28 | 2 | 15 / 17 / 12 |
| TF-IDF + logistic regression* | 0 | – | 0% | 0 | 0 | 12 | 0 / 0 / 0 |
| E5 averages (prototypes)* | 0 | – | 0% | 0 | 0 | 12 | 0 / 0 / 0 |
| E5 trained head* | 27 | 81% | 33% | 0.36 | 5 | 12 | 6 / 10 / 6 |
| MiniLM averages (prototypes)* | 42 | 74% | 48% | 0.46 | 11 | 11 | 10 / 11 / 11 |
| Word lists, then DeBERTa | 52 | 92% | 74% | 0.80 | 4 | 11 | 18 / 14 / 17 |
| **Word lists, then E5 Mini** | 54 | **93%** | **77%** | **0.82** | 4 | 11 | 18 / 16 / 17 |
| Word lists, then multilingual MiniLM | 63 | 75% | 83% | 0.80 | 18 | 2 | 19 / 19 / 17 |

\* Trained only on the 233 older made-up captions in this repository, 4 to 20 per topic. That is too few; the numbers show the need for labels, not the limit of the method.

**What it says**
- E5 after the word lists added 4 right answers and lost none. That is promising, not proof: with 4 changes a coincidence is still plausible (p = 0.13).
- E5 is too quiet. Forced to answer, its first choice was right for 44 of 66, but it spoke for 24. The right level for speaking can only be set with real labels.
- Multilingual MiniLM talks too much: 10 of 12 subjectless captions got a topic.
- DeBERTa reads no Hindi and is the slowest. There is no reason to keep it as the main candidate.

| Method | State | In the release build? | Time per caption in Chrome | Extra memory | Files |
|---|---|---|---|---|---|
| Word lists | Finished | **Yes** | 0.05 ms, slow 0.17 ms (in Node) | about 0 | under 0.1 MB |
| DeBERTa | Test build | No | 1.3 to 1.4 s, slow 1.7 s | 0.7 GB | [see note](research/TEXT_MODELS.md) |
| E5 Small | Test build | No | 51 ms, slow 101 ms | 1.0 GB | 135 MB |
| E5 Mini | Test build | No | 55 ms, slow 103 ms | 0.5 GB | 59 MB |
| MiniLM, both | Tool only | No | 20 to 30 ms | 0.6 to 1.0 GB | 24 / 135 MB |
| TF-IDF, trained heads, averages | Tools only | No | not measured | – | – |
| On-screen text | Test build | No | 0.16 to 0.37 s per frame | not measured alone | 2 languages |
| English speech | Test build | No | 4 to 7 s | 2.4 GB peak | Whisper Base |
| Visual | Only timed, never built in | No | – | – | – |
| Combining all of these | Test build | No | as above | 2.4 GB peak | 102 to 147 MB |

Browser times and memory for the text models are from earlier today ([notes](research/SMALL_TEXT_MODEL.md)); they were not repeated because the computer was busy. On-screen text, speech and visual could not be compared on the same test: there are no real clips that may be used.

**Cannot be known without human labels:** real accuracy, precision, recall and macro-F1; whether E5 beats the word lists on real Reels; the right level for staying silent; whether pictures or sound help; tone precision.

**What published work suggests**
- [SetFit](https://arxiv.org/abs/2209.11055) reports results close to full training from as few as 8 labelled examples per class on some tasks, using small sentence models. That fits this project: a few hundred labelled Reels may be enough to try.
- An [October 2026 preprint on 7,311 TikTok videos](https://arxiv.org/abs/2610.33043) combined text, speech and picture descriptions with large models. Its agreement with experts was only 0.40, and the two experts agreed 0.42 with each other. Labelling short video is hard for people too, so a second reader matters.
- No paper was found that tests short-video topics in Hinglish on a small device. That is a real gap this project could fill.
- Newer small multilingual models exist, such as [EmbeddingGemma](https://arxiv.org/abs/2509.20354). Trying them before labels exist would not settle anything.
- Licences: [E5 Small](https://huggingface.co/intfloat/multilingual-e5-small) is MIT and Whisper Base is Apache 2.0. The [converted E5 file](https://huggingface.co/Xenova/multilingual-e5-small) states none.

**Recommended design.** Word lists first; E5 Mini for what they leave unknown; then a small head trained on real labels; a confident model may overrule a one-word match; otherwise unknown. Models never start emotional reminders. Leave speech and pictures out until text has been measured.

## 11. Notification reliability

| Reported problem | Status |
|---|---|
| One-minute reminder missing in the live test | **Awaiting live check.** Real faults fixed, a full real minute passes in the package and it appeared after 64 s live as a visitor. The original failure was never explained |
| Uncertain labels blocking reminders | **Resolved.** They are left out instead of vetoing |
| False reminders above 3.5% | **Reproducible.** See below |
| Reminder after the pattern ended | **Partly resolved.** About one in five in the hardest case, typically 7 Reels late |
| Short loops missed | **Partly resolved.** See below |

**New simulations.** Two new seeds (1224202601 and 1224202602) were written down before running. Scenarios, levels and limits unchanged; 400 simulated people with 5 sessions per case.

- **No change in the feed:** 7 of 160 cases above 3.5%. Worst 5.0% (4.1 to 6.0). All seven are runs of Reels wrongly labelled sad, with mostly reliable labels. Average over all cases: 1.0%.
- **Sudden change noticed**, at 80% usable labels: 50.0% and 47.8%. Goal 40%: passed. At 56% usable: 31 to 32%. At 30%: 5 to 6%.
- **Mild change noticed:** 9 to 13% at 80% or better. **Gradual:** 24 to 30%.
- **Loop of 8:** 49 to 50% at 80% usable. **Loop of 6:** 22 to 24%.
- Two older simulators with new seeds (…603, …604) agree on the shape. Each has a feed that strongly repeats itself above the limit: 3.6% and 5.1%. They are not the main test: they do not model unreliable labels.

**The bigger problem: too little evidence in real life.** Counts only, from exports the owner supplied, relabelled by today's rules:

| | Latest test, 61 Reels | Older export, 826 views, 26 days |
|---|---|---|
| Any topic | 28 | 214 |
| Any emotional label | 8 | 99 |
| Emotional label strong enough to count | **2** | **11** |
| Most in any 30 Reels in a row (needs 5) | – | **3** |
| Most in any 14 days (needs 20) | – | **10** |

So the reminder stays silent however the feed changes. The older export came from earlier builds that missed more captions, so today's figure may be somewhat better, but the 61-Reel test points the same way. Lowering the bar is not the answer: it would let in single-word mistakes and raise false alarms. Better labels are.

**Checked by automated tests and passing:** baselines, corrections, pause, snooze, cooldowns, several tabs, browser and worker restarts, refused desktop permission with page fallback, expiry, no duplicates. **Known gaps:** switching between two tabs every few seconds delays the time reminder; after a time reminder the Reel reminder waits ten minutes by design.

## 12. Security and privacy

**Confirmed good.** Permissions are only `storage`, `alarms`, optional `notifications`, and `www.instagram.com`. No network call exists in the source. Messages from other senders are refused. The package holds 25 files: no model, no test data. New installs record nothing until **Start tracking**. Direct messages and account pages are excluded. Minimal mode keeps no text. Test builds keep no image or sound.

**Confirmed requirements** (official pages read today)

| Requirement | State |
|---|---|
| [Tell existing users when data practices change](https://developer.chrome.com/docs/webstore/program-policies/disclosure-requirements), [enforced since 1 August 2026](https://developer.chrome.com/blog/cws-policy-updates-2026) | **Not met** |
| Show what is collected and get consent first | Met for new installs |
| [Collect only what the single purpose needs](https://developer.chrome.com/docs/webstore/program-policies/limited-use) | Arguable. Saving creator names and full captions by default needs a clear reason; minimal mode is the safer default |
| Limited Use statement | In `PRIVACY.md`; the public page is the 24 November version |
| [Privacy policy even if data stays local](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) | Exists, out of date |

**Unresolved questions**
- **Instagram's terms.** They forbid collecting information [in an automated way without permission](https://help.instagram.com/581066165581870). Meta's [developer page](https://developers.facebook.com/documentation/development/terms-and-policies/automated-data-collection) also rules out scripts that gather data outside its interfaces. Doomscroll only reads what the person has on screen, sends nothing and clicks nothing, but no rule clearly allows it. It also reads the Reel's code from the page's internal data. This is a risk to accept knowingly, or to ask a professional about.
- The project's licence and name ([decisions](implementation/14_BLOCKERS_AND_DECISIONS.md)).
- Whether a study with other people needs ethics approval.
- One closed pull request on GitHub has an old branch name containing a tool name the owner does not want shown. Closed pull request names cannot be changed.

## 13. Performance

Apple M5, 16 GB. Other programs were busy, so times are on the slow side.

| Measured today | Result |
|---|---|
| Extra page work per Reel, release build | about 3 ms of main-thread time |
| Page memory after 200 Reels | 1.62 to 1.66 MB, **no growth**; 0.84 MB without the extension |
| Fast scrolling, one Reel every 0.3 s | 100 of 100 saved |
| 50,000 saved views | Full reports 0.76 s, 38 MB on disk |
| 10,000 saved views | Full reports 0.09 s |
| Release package | 154 KB |
| Test build, 20 fast Reels with image and sound | All saved, 15 ms typical; labels up to 11 s late; 1.4 GB for the whole browser |
| Speech | 6 to 7 s today under load; 4.3 s when quiet; peak 2.5 GB |

**On an ordinary 8 GB student laptop.** The release build should be fine: it is tiny and does little. E5 Mini is probably usable. Speech is not practical. These are expectations; only a real 8 GB laptop can confirm them, along with battery use, Windows, and heat.

## 14. What needs human labels

The 50 pilot Reels are prepared in `~/doomscroll-data/pilot-1`. **No label file exists**, so there are no labels.

| Group | Work |
|---|---|
| A. Can be done now | Update notice; count near-identical Reels once; honest status for the personalized reminder; simpler Settings; dependency updates; archive old reports; fix two tools |
| B. With made-up tests | Better handling of admissions, internships, code and film edits, judged on captions not used for the change |
| C. Needs labels | Every accuracy figure; choosing a model; when to stay silent; whether tone is good enough for reminders |
| D. Needs Instagram | 30 signed-in Reels; the one-minute reminder; Reel limit, pause, export and delete there |
| E. Needs permission or a decision | Merge, version, licence, privacy page, Instagram's terms, ethics advice, E5 licence |
| F. Optional research | Pictures, sound, a second reader, a small Hinglish data set |

**Exactly what the owner does for the pilot**
1. Open `~/doomscroll-data/pilot-1/annotate.html` in Chrome.
2. For each of the 50 Reels choose topic, tone, format and language from what is shown. Choose "unsure" when unsure. Do not look at Doomscroll's own guess.
3. Save. The file `labels-reader-1.json` lands in Downloads. Move it into the `pilot-1` folder.
4. Say so. Checking, scoring and comparing the models is then automatic.

Fifty labels show whether the label list works and roughly how wrong things are. Choosing a model needs several hundred, and a second person for part of them.

## 15. Release blockers

1. Signed-in live test of 30 different Reels, including the one-minute reminder. *Owner.*
2. Notice for updating users. *Can be built now.*
3. Public privacy page matching the build. *Owner approves.*
4. Release page and test build brought to the current source. *Can be done now.*
5. Decisions: version number, licence, Instagram terms, merge. *Owner.*
6. The personalized reminder must stay off by default and not be advertised as working.

## 16. Next sprint: the ten most valuable changes

| # | Pri. | Problem and cause | Change | Why it helps, and evidence | Files | Size | Speed / privacy | Done when | Branch |
|---|---|---|---|---|---|---|---|---|---|
| 1 | P0 | Never proven signed in | Owner runs the 30-Reel test | Settles B03, B05, B20 | [protocol](live-session-protocol.md) | S | none / stays local | 98% counted, reminder seen | – |
| 2 | P0 | Updating users are told nothing | One-time card listing what changed, with "pause" and "minimal mode" | Store rule since August | `src/background/index.ts`, `src/options` | S | none / better | Update test shows it once; nothing new is collected before it | `fix/update-notice` |
| 3 | P0 | Public privacy page and release page are old | Refresh both to one build | Store rule | `PRIVACY.md`, release page | S | none / better | Text matches code | `release/refresh-candidate` |
| 4 | P1 | Accuracy unknown | Label 50, then several hundred | Unlocks B08 to B14 | `scripts/annotation.mjs` | S, then L | none / labels stay local | Agreement ≥0.70; first real table | – |
| 5 | P1 | Personalized reminder silently cannot work | Say so: "10 of 20 found, may never be enough"; suggest a limit instead | 3 of 5 and 10 of 20 above | `src/options`, `src/popup` | S | none / none | Status is right on old and new histories | `feature/honest-reminder-status` |
| 6 | P1 | False reminders from runs of one wrong label | Reels with nearly the same wording or creator count once as evidence | All 7 failing cases are such runs | `src/shared/reminder-evidence.ts` | M | tiny / none | ≤3.5% in every case on new seeds, sudden change still ≥40% | `fix/duplicate-evidence` |
| 7 | P1 | Half of Reels unknown | E5 Mini for unknowns, judged on labels | +4 right, 0 lost on made-up text | `src/model/engines`, `src/shared/evidence.ts` | M | 55 ms, 0.5 GB, 100 MB / local | ≥75% right when named, clear gain over the lists; licence settled | `feature/recognition-engine` |
| 8 | P2 | Common student topics missed; one Hindi word misleads | Phrases for admissions, internships, code, edits; no topic from one everyday Hindi word | 18 of 27 examples unknown | `src/shared/lexicon.ts`, `classifier.ts` | M | none / none | Unseen captions improve, no old one lost | `feature/student-topics` |
| 9 | P2 | Settings is long: 43 controls, 940 words, reminders shown twice | Two groups, everything else under Advanced | Screenshot check, section below | `src/options/Options.tsx` | M | none / none | One place per setting; accessibility passes | `feature/simple-settings` |
| 10 | P3 | Clutter: seven old reports, five update branches, two broken tools | Archive, batch, fix | Section 2 and 5 | `docs`, `package.json`, `scripts` | S | none / none | One status page; checks green | `chore/cleanup` |

**Result of 6, later the same day:** tried and [refused](reminder-reliability.md#update-23-december-2026-the-same-reel-and-similar-wording). It hid real shifts and would have changed nothing in the owner's data. A related fault was found and fixed: a Reel watched back and forth counted as many. The 3.5% limit is still missed. Items 2, 5, 8 and 10 are done. Item 5: the extension [says when the reminder may never start](reminder-visibility.md#whether-the-personalized-reminder-can-start). Item 8 helped made-up captions and [almost no real Reels](student-topics.md). Item 10: the seven reports are archived, both tools work, and developer tools are updated ([what was left out, and why](dependency-audit.md#update-23-december-2026)). The five update requests on GitHub are still open.

The caution written before trying 6: if the simulated runs have different creators and wording, this will not help and must be reported so. The present simulator has neither, so both must be added without making the existing cases easier.

**The journey today.** Install opens a clear page that says what is saved, with one button. Tracking and the popup are easy to follow. After that Settings is hard: a setup card and the full settings show the same reminders one above the other. "Unknown" labels are explained only behind a button. Correcting, pausing, exporting and deleting all work. An ordinary person can use the time and Reel limits without help. They would be let down by the personalized reminder and puzzled by how many Reels are unknown.

## 17. Parallel branches and merge order

These touch different files and can be built together:

1. `fix/update-notice` (background and a new card)
2. `fix/duplicate-evidence` (reminder evidence and simulator)
3. `feature/student-topics` (word lists)
4. `chore/cleanup`

Merge in that order, all checks after each one. Then `feature/honest-reminder-status`, then `feature/simple-settings`: both edit the settings page, so not at the same time. Changing the word list relabels history, so it must land before the final live test. `feature/recognition-engine` waits for labels. The release branch comes last.

## 18. Remaining effort

- **Without the owner:** items 2, 3, 5, 6, 8, 9 and 10. At the pace of 23 December (nine branches in one day) that is one to two working days including checks.
- **Owner, soon:** live test about 20 minutes; 50 labels about an hour; reading the privacy page and decisions about half an hour.
- **Owner, later:** several hundred labels and a second reader. This decides how long recognition takes, not programming.
- **Not predictable:** store review, ethics advice, and whether any model is good enough.

## Fifteen plain answers

1. **What have we built?** A private Chrome extension that counts Instagram Reels, measures the time, reminds you, guesses topics from words, and shows your history. Beside it: test versions with language models, and tools for labelling and scoring.
2. **Does it work right now?** Counting, limits, history and export: yes in every test, and briefly on real Instagram as a visitor. Not yet confirmed with your account.
3. **Most complete version?** `integration/next-build` at `4639ef7`.
4. **Real recognition accuracy?** Unknown. It names a topic for 28 of your 61 Reels; nobody has checked whether they are right.
5. **English, Hindi, Hinglish?** Partly. It knows many words in all three but does not understand meaning.
6. **Videos without captions?** No. It correctly says unknown.
7. **Are notifications working?** Time and Reel limits: yes in tests. The personalized one: in practice no.
8. **Five biggest problems?** No labels; half of Reels unknown; the personalized reminder cannot act and still gives too many false alarms in some cases; no signed-in test; updating users are not told what changed.
9. **What can be done without the owner?** Section 14, groups A and B.
10. **What needs the owner?** The live test, the labels, the privacy page, and the decisions in section 15.
11. **Which branches next?** `fix/update-notice`, `fix/duplicate-evidence`, `feature/student-topics`, `chore/cleanup`.
12. **Today?** The 20-minute signed-in test with a one-minute limit.
13. **This week?** Label the 50 Reels, read the privacy page, decide version and licence.
14. **Ready for the public?** No. A version with counting and limits only is close; one that promises to understand Reels is not.
15. **What would make it impressive?** A small, openly described Hinglish short-video label set with two readers, a fair comparison of word lists and small models that run on the device, honest "unknown" results, and a report that includes what failed. The engineering for this exists. The labels are the missing part, and collecting them from other people needs permission and ethics advice first.

## How to repeat this

Commands are in section 5. The made-up captions, scripts, seeds and raw simulation results are in `.dev/assessment-2026-12-23/`, which is not on GitHub. No private caption or creator name was printed or saved.
