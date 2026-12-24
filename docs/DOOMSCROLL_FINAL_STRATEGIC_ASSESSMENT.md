# Final strategic assessment

23 December 2026. Code reviewed: `feature/simple-settings` at `92a0721`, one local commit ahead of `integration/next-build` (`f56e665`). No application code was changed for this review. It replaces the verdicts in [the status page](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/CURRENT_PROJECT_STATUS.md); the detailed tables there still hold unless corrected here. Open work is in the [tracker](TRACKER.md).

**How to read it.** *Fact* = run or read today. *Estimate* = my judgement. *Made-up* = captions, pages or feeds written for testing; they never show accuracy on Instagram.

## 1. Executive summary

1. **You have built a reliable counter with an unproven brain.** Counting, limits, history and privacy controls are well made. Recognition is a word list, and nobody has checked one real answer.
2. **The public is not getting any of this work.** The Chrome Web Store serves **1.1.0** (77 MB, old model inside, no ratings). It starts recording at install without asking. Our own pages say the public version is 1.3.0. That is wrong: 1.2.0 and 1.3.0 were never published.
3. **Recognition has not measurably improved in real use.** From word list 16 to 25, named Reels in your older history went from 241 to 250 of 770, and in your own live test from 36 **down** to 33 of 59. On the reserved practice set the score is 43 of 48 at version 16, 21 and 25.
4. **The feature that got the most detector work cannot fire for you.** About 2,840 lines serve the personalized reminder. The time and Reel limits that work take about 410.
5. **The limits have a design hole.** They are per session, and two minutes away starts a new session. There is no daily limit. The closest competitors (ScrollCut, ReelBlock, Doomless) have one.
6. **Instagram has moved onto your idea.** Since January 2026 all English-speaking users can see and edit the topics behind their Reels. "See what your feed is made of" is no longer special by itself.
7. **"No labelled data exists" was half true.** A public research set of 50,000 human-labelled Indian short videos exists ([3MASSIV](https://github.com/ShareChatAI/3MASSIV)). It cannot ship in a product, but it can carry a research project. Earlier reviews missed it.
8. **Effort is upside down.** 93 of the 220 commits up to the reviewed one are from today. There are 105 documents with about 115,000 words. There are 0 labels, and this build has 0 outside testers and 0 signed-in tests.

**Verdict:** ship a small, honest limits-and-counting version, label Reels yourself, and stop improving recognition until labels exist. Worth continuing on those terms. Not worth three more months of the current pattern.

## 2. Repository state

| Question | Answer | Evidence |
|---|---|---|
| Latest working version | `feature/simple-settings`, `92a0721`, local only | 1,870 unit tests, browser tests below |
| Most complete on GitHub | `integration/next-build`, `f56e665`, same locally and remotely; all checks green | `gh pr checks 14` |
| `main` | `c417a4e`, version 1.3.0, 142 commits behind | `git rev-list` |
| **Public in the store** | **1.1.0**, updated 12 December 2026, 76.88 MiB, no ratings | [Listing](https://chromewebstore.google.com/detail/doomscroll/oohcmgfhnjpehplpanogbchkohhpjdmn) |
| Work lost or stranded | None. Only the new local branch and five automatic update branches are unmerged | `git branch --no-merged` |
| Unsaved work | 87 files in the original folder, preserved earlier in `baseline/v1.9.2-reviewed` | File comparison of the previous check, not repeated |
| Folders | 21 worktrees; 18 are finished work | `git worktree list` |
| Pull requests | #14 mergeable; #12 draft and obsolete; #5, 7, 8, 9, 13 updates | `gh pr list` |
| Package equals source | Yes. Two clean builds are identical: `b62c7eb7…0efb1`, 158 KB. The owner's test build (`e98a2115…2c9d`) is older on purpose | `package:verify` |
| Several versions of one feature | Three text engines and two issue registers. The code itself has one implementation per feature | Source |
| Documents match code | Mostly. **Wrong:** public version; release page names an older build | Section 3 |
| Leftover notes in code | No TODO or FIXME, no skipped unit test | `git grep` |

## 3. What changed since the last review

| Recommendation | Result |
|---|---|
| Notice for updating users | Done. Tested here against the **real 1.1.0**, not a renamed copy: tracking stops, the notice appears, the database upgrades from 5 to 6 |
| Count a Reel once as evidence | Done; the wider idea was tried and refused |
| Student topics | Done; +3 of 770 real Reels |
| Honest status for the personalized reminder | Done |
| Shorter Settings | Done locally: 34 → 16 controls and 1,030 → 493 words during setup |
| Clean-up | Done, though 105 documents remain |
| Refreshed release | Not done |
| Signed-in test, 50 labels | **Not done** |

Six of nine are finished. The three open ones (release, live test, labels) matter most, and the last two need you.

**Corrections to earlier reports**

| Earlier claim | Now |
|---|---|
| Public version is 1.3.0 | It is 1.1.0 |
| No human-labelled data can be had | True for Instagram; a public set exists for research |
| E5 Mini build is reproducible | Not from a clean copy: its shrunk model file is not published |
| Limits are finished | They work as written, but reset after two minutes away |

## 4. The twenty requirements

No percentages: most acceptance rules need labels or a live test, so a number would be invented.

| Card | State | In release build | Proof | What is missing | Needs you | Next |
|---|---|---|---|---|---|---|
| B01 Source | [VERIFIED] | yes | Identical rebuilds; no stranded work | – | no | Nothing |
| B02 CI, dependencies | [VERIFIED] | yes | 0 advisories, 119 attestations, all jobs green | Accessibility scan is not in CI | close 5 requests | Leave |
| B03 Reminders | Limits [IMPLEMENTED], personalized [BROKEN] in practice | yes | Browser tests; replay of history | Daily limit; live proof | live test | Daily limit |
| B04 Tone | [IMPLEMENTED] | yes | Made-up sets only | Real precision | labels | Stop |
| B05 Capture | [IMPLEMENTED] | yes | 300 fast made-up views; 30 as a visitor | 30 different Reels signed in | live test | Live test |
| B06 Records | [VERIFIED] | yes | Unit, migration, browser | – | no | Stop |
| B07 Media safety | [EXPERIMENTAL] | no | Browser tests | Ordinary laptop | hardware | [DEFER] |
| B08 Labelling | [BLOCKED] | tool | Runs on made-up data | Every label | **yes** | 50 labels |
| B09 Label list | [PARTIAL] | no | Contract and tests | Too large, see section 12 | decision | Shrink before labelling |
| B10 Evaluation | [BLOCKED] | tool | Runs on made-up data | Real input | labels | First table |
| B11 Baselines | [BLOCKED] | no | Tool tests | Training text | labels | Run on 200 |
| B12 Language models | [EXPERIMENTAL] | no | Loads and answers in Chrome | Proof it helps; reproducible, licensed file | labels | Freeze |
| B13 Confidence | [BLOCKED] | no | Tool tests | Labels to fit | labels | [DEFER] |
| B14 New engine | [PARTIAL] | no | Interface tested | An engine worth using | labels | Wait |
| B15 Media schedule | [EXPERIMENTAL] | no | Browser tests | Any evidence it helps | – | [DEFER] |
| B16 On-screen text | [EXPERIMENTAL] | no | Drawn frames | Real frames | permission | [DEFER] |
| B17 Speech, pictures | Speech [EXPERIMENTAL], pictures [MISSING] | no | 26 to 46% of words wrong on real recordings | Nearly everything | permission | Research only |
| B18 Insights | Dashboard [IMPLEMENTED], page [EXPERIMENTAL] | part | Browser and accessibility tests | A reason to look at it | – | [DEFER] |
| B19 Repetition, goals | Reel limit [IMPLEMENTED], goals [MISSING] | part | Tests | Topic goals need recognition | labels | Goals [REMOVE] from the plan |
| B20 Release | [PARTIAL] | – | Reproducible package | Section 18 | decisions | Now |

**Where it lives, and what remains**

| Card | Main files | Tests | Known faults or debt | Effort left (estimate) |
|---|---|---|---|---|
| B01 | `scripts/lib/build-id.mjs`, `verify-package.mjs` | `build-guard`, `build-variant` | – | none |
| B02 | `.github/workflows/ci.yml` | CI | `main` unprotected | small |
| B03 | `src/background/{time,count}-reminder.ts`, `detect.ts`, `intervene.ts`; `src/shared/patterns.ts` | `time-reminder*`, `count-reminder`, `pipeline`, `patterns` | Session reset; "once per session" is not covered by a unit test | medium |
| B04 | `src/shared/{classifier,tone-evidence,lexicon}.ts` | `tone-evidence`, `classifier*` | One word or emoji can still name a tone on the dashboard | none now |
| B05 | `src/content/{index,extractor,dom,dwell-timer}.ts` | `extractor`, `dom`, `capture-resilience` | Depends on Instagram's page and internal data | small after live test |
| B06 | `src/shared/{analysis,provenance,csv}.ts`, `src/background/audit.ts` | `provenance`, `csv`, `db-migration` | – | none |
| B07, B15–B17 | `src/content/{media,frame-text}.ts`, `src/model/*`, `src/background/media-schedule.ts` | `media*`, `recognize`, `speech` | About 880 lines with no proven benefit | freeze |
| B08–B11, B13 | `scripts/{annotation,evaluate,decide,predict-baseline}.mjs` | `annotation`, `evaluation`, `research-pipeline` | Tools far ahead of data | small, after labels |
| B12, B14 | `src/shared/engines.ts`, `src/model/engines/*` | `engines`, `encoder`, `model` | Model cannot correct a wrong word-list answer | medium, after labels |
| B18, B19 | `src/options/*`, `src/popup/*`, `src/shared/repetition.ts` | `simple-settings`, `repetition-review` | – | small |
| B20 | `PRIVACY.md`, [listing](store-listing.md), [release page](release-candidate.md) | `store-permissions`, `data-notice` | Wrong public version in the text | small |

## 5. What works, and how far it was checked

Apple M5, 16 GB, macOS 27.2.1, Node 26.15.0, fresh clone and clean install of `92a0721`.

| Check | Command | Result | How much it proves |
|---|---|---|---|
| Clean install | `npm ci` | Pass, 0 advisories. Install scripts of some packages are listed for review | High |
| Types, lint | `npm run typecheck`, `npm run lint` | Pass | Basic |
| Unit and integration, incl. database upgrade, retention, deletion | `npm test` | **1,870 of 1,870**, 88% of statements | See below |
| Python research | `pytest research/tests` | 10 of 10 | Tools only |
| Private data, signatures | `npm run security:check`, `npm audit signatures` | Pass, 1,745 files | Good |
| Rebuild | `npm run package:verify` | Identical | High |
| Release build in Chromium, packaged ZIP, with accessibility scan | `npx playwright test`, 4 parts | 37 passed, 3 skipped (model features it lacks) | Good for logic, weak for Instagram |
| Test build, E5 Mini | same | 39 passed, 1 skipped (other engine) | Says it runs, not that it is right |
| Update from the real 1.1.0 | update test pointed at a 1.1.0 build | Pass | High |
| 50,000 saved views | `bench-browser.mjs` | Reports 0.48 s, 22 MB | Good |

**Not repeated today:** Chrome 116, DeBERTa and E5 Small in the browser on this machine (GitHub ran DeBERTa on `f56e665`), and speech and picture timings. **Never done:** Windows, an 8 GB laptop, battery, a real screen reader, a signed-in run of this build.

**Are the tests any good?** I put 18 realistic faults into throwaway copies, one at a time, and ran the unit suite.

- **15 caught**: another Reel's caption accepted, minimal mode saving text, history kept too long, messages pages read, recording before consent, wrong thresholds.
- **3 missed**: a time limit staying due after it was shown; time reports accepted from any extension page; sound titles counting as full words. The first two have a second safeguard (the page remembers what it showed; only our own pages could send such a report), so they are test gaps, not known bugs.
- **One unreliable file**: `tests/pipeline.test.js` failed three tests once while four browsers ran beside it, then passed every later run. It waits one second for a queue.

**Where the tests mislead.** The Instagram page in the browser tests is one we wrote. If Instagram changes its layout, all tests stay green while the product fails. All language tests were written by the author of the word lists. A perfect test score therefore says "the code does what we meant", not "this is useful" or "this is right".

## 6. Broken or unreliable

| # | Pri. | Finding | Evidence |
|---|---|---|---|
| 1 | P0 | The public version is old, records before consent, and is not what we describe | Store listing; `trackingEnabled: true` in the 1.1.0 source |
| 2 | P0 | The missed one-minute reminder of your first live test is still unexplained | Repeats passed; the original cause was never found |
| 3 | P1 | A two-minute pause resets every limit (adjustable, but only under Advanced) | `sessionGapThresholdMs: 2 * 60 * 1000` |
| 4 | P1 | The personalized reminder cannot act on your history | At most 3 strong emotional labels in 30 Reels, needs 5 |
| 5 | P1 | Its false-reminder limit is still missed, narrowly | New seed: 2 of 80 cases above 3.5%, worst 3.6% (2.9 to 4.5). Earlier seeds: 7 of 160, worst 5.0% |
| 6 | P2 | E5 Mini cannot be rebuilt by anyone else | Clean build stops: file "is not published" |

On your older history (826 views, 26 days, counts only, from builds that missed some views):

| Limit | Sessions reaching it | Days reaching it |
|---|---|---|
| 5 minutes | 5 | 8 |
| 25 Reels | 6 | 10 |
| 30 Reels | 5 | 9 |

A daily limit would have spoken on more days than the session limit could, with no recognition at all.

## 7. Incomplete or missing

A daily limit. Anything stronger than a pop-up for people who ask for it. Any real label. A signed-in test. Feedback from anyone but you. Understanding of pictures. Usable Hindi speech. Other sites such as YouTube Shorts. Phones, which an extension cannot reach.

## 8. How recognition really works

| Stage | In → out | Thrown away or assumed | Typical failure | Recovers? | Best improvement |
|---|---|---|---|---|---|
| Find the Reel | Page → the player in the middle | One player is watched | Layout change stops everything | Warns, cannot fix | Live test, quick updates |
| Read text | Caption, tags, sound, loaded subtitles | Pictures, speech, comments | 304 of 770 older Reels had no caption or tag; 4 of 59 in the newer test | Cut captions partly | Already good |
| Language | Script and some Hinglish words | No true detection | Mixed text | – | Not a priority |
| Match | Words → points: tag 3, phrase 2, word 1 | **Meaning**, order, irony | New names, slang, jokes | No | Learned model, after labels |
| Combine | Points → one label | Second subject | Topic and tone compete | Dashboard shows both | Store them apart |
| Confidence | Points → 0 to 1 | It is not a probability | A phrase can look certain and be wrong | No | Fit on labels |
| Text model (test build) | Caption → topic | – | Word list always wins, even when wrong | – | Let a proven model overrule |
| Words in pictures, speech (test build) | 3 frames, 5 seconds | Rest of the video | Invented words over music | Ignored | Stop until text is measured |
| Store, dashboard | Label → totals | – | Wrong labels become neat charts | Your corrections | Show "unknown" plainly (done) |
| Pattern | Strong labels → shift against 14 days | Weak labels | Too few to act | Says so | Better labels only |
| Notify | Limit or pattern → card | – | See section 11 | Yes | Daily limit |

**Does it understand meaning? No.** It recognises vocabulary. Your 30 usual subjects (made-up examples): 17 right, 1 wrong, 12 unknown, and those 30 are the ones the last change was written for.

| Kind of Reel | Today |
|---|---|
| Admissions, internships, scholarships, hackathons, coding | Common phrases work since version 25; anything phrased differently does not |
| Film and superhero edits | Only with a film word or tag. Names are endless |
| Sketches, animated comedy, memes | Only with a tag or 😂. The joke is in the video |
| Gaming, music, fashion, travel | Fair with a tag, poor with place or brand names alone |
| Technology news | Weak |
| Relationships | Advice without the word is missed or read as romantic |
| Hindi, Hinglish | Everyday topic words yes; dialogue, slang, sarcasm no |
| No caption, or the picture says something else | Impossible for text, and the second kind is wrong silently |

**Can small steps fix it?** No. Nine versions show it: large gains on captions we wrote, about nothing on yours. A learned text model with several hundred labels could plausibly help. Pictures would be needed for the rest. The architecture around it (capture, storage, engines behind one interface) is good enough. **Leave it alone.**

## 9. Accuracy

**Real accuracy is unknown.** There is no human label, so no honest number exists.

Same captions, each version of the word lists, run today:

| Version | Reserved set (48) | Later set, topics (66) | English / Hindi / Hinglish (of 22) | Your history, named (770) | Your live test, named (59) |
|---|---|---|---|---|---|
| 16 | 43 | 32 | 16 / 2 / 14 | 241 | 36 |
| 21 | 43 | 35 | 16 / 5 / 14 | 250 | 36 |
| 23 | not run | 35 | 16 / 5 / 14 | 247 | 33 |
| 24 | not run | 46 | 16 / 14 / 16 | 248 | 33 |
| **25** | 43 | 46 | 16 / 14 / 16 | 250 | 33 |

- The practice sets are made-up, by the author of the lists. The later set was written during version 24, so only versions 16 to 23 meet it unseen. "Named" means a label was given, topic or tone, not that it is right.
- **English did not move at all** across nine versions. Hindi script did, on made-up lines.
- Naming fewer Reels can be progress if the lost labels were wrong. Some were (📈 is not finance). Without labels nobody can say how many.

**The old figures (41, 44, 54 and 84 of 176)** come from the engineering playbook. The 176 captions are not in the repository or its history, so **I could not reproduce them**. Do not quote them. The nearest fair comparison, on 78 captions at word list 24, was: lists alone named 47 of 66 topics correctly, lists then E5 Mini 51. Four more right and none lost could still be luck.

## 10. Machine learning findings

| Approach | Built / in extension / in release | Judged fairly? | Cost | Verdict |
|---|---|---|---|---|
| Word lists | yes / yes / **yes** | Made-up only | about 0 | Keep, **freeze** |
| TF-IDF, logistic regression | yes / no / no | No data | tiny | First thing to run on labels |
| DeBERTa zero-shot | yes / test / no | Made-up | 1.3 s, 0.7 GB | **Remove**: no Hindi, slowest |
| E5 Small, E5 Mini | yes / test / no | Made-up | about 55 ms, 0.5 to 1 GB, 100 MB | Freeze; the one model candidate |
| MiniLM | tool / no / no | Made-up | 20 to 30 ms | Drop: answers when it should not |
| Prototypes, trained heads | tool / no / no | Too little data | small | Second thing to run on labels |
| Topic groups, several labels, open set | contract only | No | – | Groups yes; the rest later |
| Confidence fitting, evidence fusion | tool / no / no | No data | tiny | Needs about 200 or more labels |
| On-screen text | yes / test / no | Drawn frames | 0.2 to 0.4 s | Postpone |
| Speech | yes / test / no | Public recordings | 4 to 7 s, about 2 GB | Stop |
| Pictures | timed only | No | – | Research project only |
| Adaptive inference | yes / test / no | Timing only | – | Stop; nothing yet to schedule |

Model times and sizes are from [earlier measurements today](research/SMALL_TEXT_MODEL.md). Recall, macro-F1 and calibration on real Reels cannot be given for any row.

**What published work adds**

- [3MASSIV](https://arxiv.org/abs/2203.14456) (CVPR 2022): 50,000 labelled short videos from an Indian app, 34 concepts, 11 languages, three reviewers each. [Terms](https://github.com/ShareChatAI/3MASSIV): non-commercial research only, and a supervisor must sign for the videos. I did not download it, because downloading accepts its licence. Whether captions are included must be checked.
- Its annotators agreed only moderately: 0.40 to 0.77 depending on the question. **Your gate of 0.70 may be out of reach for tone and format.** Decide what to do about that before you see your own numbers, not after.
- [SetFit](https://arxiv.org/abs/2209.11055): useful results from about 8 examples per class on some text tasks. Hope, not a promise, for Hinglish.
- [Cheaper labelling with picture grids](https://aclanthology.org/2026.aacl-long.29.pdf): a grid of frames comes close to full video for topics, with large models. It suggests pictures matter, and that small local models are the hard part.
- [ToxVidLM](https://arxiv.org/abs/2405.20628): Hindi-English videos, where adding sound and frames beat text alone. The task is toxicity, not topics.

## 11. Notifications

| Question | State |
|---|---|
| Time and Reel limits, snooze, pause, break, several tabs, worker restart, refused permission | Pass in the packaged build on a made-up page |
| Time limit on real Instagram | Once, as a visitor, after 64 s |
| One-minute reminder missing live | **Unverified** |
| Uncertain labels blocking reminders | Resolved |
| False reminders above 3.5% | **Not resolved**, close |
| Reminder after the pattern ended | Partly: about one in five in the hardest case (earlier run) |
| Short loops missed | Partly: loops of 8 found in 49%, of 6 in 25% |
| Sudden change noticed | 47 to 49% at 80% usable labels; **5% at 30%** |

New seed 1224202611, written down before running; 400 simulated people, 5 sessions, ten label qualities. Simulated people are not people.

**Is the statistical detector worth it?** Not today. It is careful work solving the second problem first. Its input is too poor: about 3% of your test Reels carried a strong emotional label (2 of 61; range 0.4 to 11%). At that rate, if Reels came independently, five in thirty has a chance of about 0.3%. Keep the code, hide the switch in the first release, do not tune it again.

**Do reminders help people?** Unknown for Doomscroll. A [2026 field study with 104 people](https://arxiv.org/abs/2607.15818) found a pop-up worked at first and lost its effect quickly. Doomscroll's main tool is a pop-up. [one sec](https://one-sec.app/research/), a short delay before an app opens, can point to published studies. Doomscroll has no such evidence.

Doomscroll describes content. It must never say how a person feels.

## 12. Data and labelling

| Item | State |
|---|---|
| 50-Reel pilot | Prepared; **0 labels saved** |
| Interface, checks, creator-separated splits, duplicates, leak checks | Built and tested on made-up data |
| Second reader, ethics advice | Not started |

**The label list is too big for the data.** The pilot asks for 28 topics, 9 tones, 12 formats and 6 languages. Fifty Reels cannot fill that. "Lifestyle", "vlog" and "everyday humour" will not be told apart consistently, and "uplifting" and "none evident" probably not either.

**Plan for one student**

1. **50 now, alone.** Topic *group* first (6 choices), exact topic only when obvious, tone as "clearly emotional: yes or no" plus which. Skip format. About an hour. *Tells you* whether the list works and roughly how bad things are. If 75% were right, the true figure could be anywhere from 62 to 87%.
2. **Label 20 again after a week** without looking. If you disagree with yourself, the definition is wrong.
3. **200.** 100 at random, never trained on, plus 100 chosen where the word list and E5 disagree or both say nothing. Those teach most. *Allows* a first choice between lists, TF-IDF and E5 on groups. The honest score rests on the random 100 only: 75% right would mean somewhere from 65 to 83%, so only a large difference counts.
4. **600 or more, from more people's feeds,** before any claim about single topics, languages or fitted confidence. Your feed alone only describes you.

Choosing uncertain Reels saves training labels. It does not replace the random 100, because hand-picked Reels make a misleading score.

*Can improve without labels:* limits, capture, release, test gaps. *Cannot:* accuracy, model choice, confidence, tone. Other people's data needs consent, and research with it needs [ethics advice first](research/ETHICS.md).

## 13. Performance, security, code

**Speed.** The release build is light: 158 KB, no model. Earlier today: about 3 ms per Reel and no memory growth over 200 Reels. Only an Apple M5 was tested. *Estimates:* any student laptop runs the release build; E5 Mini is probably fine with 8 GB; speech is not. Battery is unmeasured.

**Security and privacy.** Good: three narrow permissions, one site, no network calls, checked messages, formula-safe exports, no private data in Git. Better than most student projects.

**Open compliance questions.** This is an engineer's reading, not legal advice.
- Since 1 August 2026 the [store rules](https://developer.chrome.com/blog/cws-policy-updates-2026) want all collection prominently disclosed and changes announced. The new build answers this. **The public 1.1.0 may not.**
- [Instagram's terms](https://help.instagram.com/581066165581870) restrict automated collection. Reading your own screen locally is a grey area you accept knowingly.
- The licence is "all rights reserved". Fine for a product, but nobody can reuse or reproduce your research code.
- The converted E5 file states no licence.

**Code.** No rewrite is justified.

| Issue | Judgement |
|---|---|
| `content/index.ts`, `background/index.ts`, `Options.tsx` near 1,000 lines | Tolerable. Split only when you next change them |
| Word lists of 1,640 lines | The clearest sign that this approach is exhausted |
| Personalized detector, about 2,840 lines plus two tuning panels | Too much for a feature that does not fire |
| 59 scripts, three engines, one release engine | Research and product share one house. Freeze, do not extend |
| 105 documents | Real cost: the wrong public version survived in the middle of them |

## 14. Market

Read from public store pages on 23 December 2026. Users are what the store shows.

| Product | What it does | Price | Users, rating | Overlap | Difference |
|---|---|---|---|---|---|
| [ReelGuard](https://chromewebstore.google.com/detail/reelguard/jpihdcenjbchbkhpjjekhemdcjmnfhfg) | Turns Instagram into messages only | Free, licence from March 2027 | 656 | Low | Blocks, no insight |
| [Better Instagram](https://chromewebstore.google.com/detail/better-instagram-stop-scr/hbaefnliifnjeegbijmkjognpfcgcjja) | Hides feeds, Reels timer, stats | Not checked | 541, 4.2 | High | More tools, no topics |
| [ReelBlock](https://chromewebstore.google.com/detail/reelblock/akoomibooffblbmhlghelidbjmmkpkjh) | Blocks, daily allowance | Not checked | 88, 3.6 | Medium | Enforces |
| [ScrollCut](https://chromewebstore.google.com/detail/scrollcut-%E2%80%94-reels-shorts/hddbmbfcnfachcmfmjbokjkghlmakoeo) | Daily time limit, own reason shown | Free | 55, 4.7 | High | Daily, two sites |
| [Doomless](https://chromewebstore.google.com/detail/doomless-block-limit-shor/kgjamfofdhiccoabekfgfcinjnmlppcp) | Count and time limits, several sites | Not checked | 49, 4.8 | **Very high** | Per day or session, pauses the player |
| [ScrollX](https://chromewebstore.google.com/detail/scrollx/nlmmlpbapleibggglmopdbbhoodmfoek) | Reel time, count, gentle reminders | Not checked | 6 | **Same idea** | – |
| [one sec](https://one-sec.app/research/) | Delay before opening an app | Free tier; paid prices vary by source | not checked | Low | Phones; published study |
| [Instagram itself](https://www.socialmediatoday.com/news/instagram-rolls-out-algorithm-control-option-to-all-english-speaking-users/809524/) | Shows and edits your Reels topics | Free | built in | **Your headline idea** | Knows the real topics |
| [Meta's teen reminders](https://about.fb.com/news/2026/12/introducing-strongest-standard-teens-instagram-and-facebook/) | Break reminder every 15 minutes | Free | US teens | Reminders | Built in, on phones |

Strengths and privacy promises are the makers' own words; I installed none of them.

**What it means.** The direct competitors I found have between 3 and 656 users. Either few people want this on a computer or nobody has reached them. Both are bad news for growth. [Traffic figures](https://gs.statcounter.com/platform-market-share/instagram/worldwide) put web visits to Instagram near half desktop worldwide and one third in India, but they do not count the phone app properly. **Doomscroll cannot see scrolling on a phone.**

## 15. Product

- **Meaningful problem?** Overuse of short video, yes. Whether *your* tool eases it is untested.
- **Who would install it?** People who watch Reels on a laptop, notice it, and want a nudge rather than a block. Students at a desk are a plausible small group. That is a guess.
- **Why stay?** A limit they trust, and a weekly look back. **Why leave?** It misses once; the pop-up becomes noise; labels look silly; an update records nothing until they open Settings.
- **Is recognition the best difference?** No longer. Instagram knows the topics, you guess them. What it will not give you: a neutral count, history you own, export, limits that serve you, and no data leaving the computer.
- **Is recognition needed for the main benefit?** No. Counting and limits work without it.
- **Real problem or interesting problem?** On the evidence, the interesting one. Demand has been discussed in documents and tested on nobody.

**Smallest version worth releasing:** Start tracking, count and time today, a **daily** and session limit, snooze and pause, history, export, delete. Topics shown as "guesses from captions". No personalized reminder.

**Evidence that would justify more:** ten people who are not friends doing you a favour, at least four still using it after two weeks, two asking for something. The numbers are my suggestion; fix yours before you start.

## 16. Blind spots

From the repository only. I cannot see your skills or your week.

| Question | Honest answer |
|---|---|
| Too many audits? | **Yes.** This is at least the fourth full assessment. None of them can answer what the 20-minute live test would |
| Needless documents? | **Yes.** 115,000 words is a long novel |
| Using coding help faster than you can follow? | Risk, not a finding: 93 commits in one day is more than anyone can review. Test yourself with the list below |
| Building faster than validating? | **Yes.** Every built feature after B08 waits on the same missing hour of labelling |
| Avoiding data work? | The record shows it undone. You said you could not do it at the time, which is fair. It is still the bottleneck |
| Sophistication over use? | **Yes.** Significance tests before a daily limit |
| Too many problems at once? | **Yes.** Capture, language, speech, statistics, research tools and a product |
| Repeating what failed? | **Yes.** Word lists, nine versions |

**Explain these without help, or do not claim them:** how the active Reel is found and why page-context code is needed; how a view survives a stopped worker without being counted twice; why the baseline uses your own history; why the score is not a probability; what leak-free splitting prevents; one bug you found, from symptom to test.

**An interviewer would ask:** Who uses it? Why word lists? What is the accuracy? Why 14 days and 5 Reels? Why two issue registers? **A machine learning researcher would say:** no labels, one feed, same author for rules and tests, a detector validated on a simulator of its own assumptions.

**Impressive:** recovery after crashes, consent and migration, reproducible packages, refusing ideas on evidence. **Superficial:** test counts, model count, page count, anything called "AI" that is not in the release.

**Learn next:** evaluation design and confidence intervals; basic text classification by hand; browser extension lifecycle; talking to users.

## 17. Résumé and research

| Reader | Today | What would change it |
|---|---|---|
| Recruiter | Complete, unusual project | A working public link and users |
| Senior engineer | Strong reliability work | You explaining it unaided |
| Machine learning engineer | Good hygiene, no result | One honest table on real labels |
| Admissions, supervisor | Promising setting, no finding | A question, a dataset, a result |
| Founder | No known users, weak distribution | Retention from ten strangers |

**You can say today:** built a local-only Chrome extension (TypeScript, MV3, IndexedDB) that counts Reels and enforces limits, with crash recovery, consent flow, migrations, about 1,870 automated tests and byte-identical builds; designed an evaluation workflow; rejected several changes on pre-set criteria.
**You cannot say yet:** any accuracy, "understands content", "AI-powered" for the release, "reduces scrolling", user numbers, "multilingual recognition".

**Research question worth asking:** *For Hindi-English short videos, how much does each source (caption, words on screen, speech, frames) add, and can a small on-device system decide when the costly ones are worth it?* It uses what you have built, and 3MASSIV may remove most of the labelling. Related work exists on [the dataset](https://arxiv.org/abs/2203.14456), [mixed-language video](https://arxiv.org/abs/2405.20628) and [short-video interaction tools](https://dl.ifip.org/db/conf/networking/networking2026/1571276090.pdf), so **do not claim novelty before a proper literature review**. Realistic: a supervised project and a poster in one semester. A paper needs a second reader, several baselines and a supervisor. The detector and mood angle is the weaker topic: hard to validate, easy to overclaim.

## 18. What blocks a release

1. Signed-in test: 30 different Reels, one-minute limit, export at once if it fails. *You, 20 minutes.*
2. Decide what happens to public 1.1.0 meanwhile: leave, or unpublish until the new one is ready. *You.*
3. Listing, public privacy page and release page describe the same build. *Can be prepared.*
4. Version number, merge to `main`, licence, Instagram's terms accepted knowingly. *You.*
5. Personalized reminder hidden or plainly marked experimental. *Can be built.*

A daily limit is not a blocker, but it is the best reason to come back on day two.

## 19. Prioritised work

| Pri. | Work | Root cause and evidence | Solution, files | Impact | Effort | Needs | Speed / privacy | Done when | Branch | Parallel? |
|---|---|---|---|---|---|---|---|---|---|---|
| **P0** | Replace public 1.1.0 | Work never reached users; section 2 | Limits-first release: texts, version, hide the personalized switch. `PRIVACY.md`, listing, `src/options` | Highest | S | Live test, your approval | none / much better | Store build equals tagged source; update from 1.1.0 passes | `release/limits-first` | with labels |
| **P0** | Signed-in test | Never done | [Protocol](live-session-protocol.md) | Settles B03, B05 | 20 min | You | none | ≥98% counted, reminder seen | – | yes |
| **P1** | Daily limit | Limits reset after 2 minutes | Daily target beside session. `time-reminder.ts`, `count-reminder.ts`, Settings, popup | High | M | – | tiny / a few counters | Survives restart, midnight, clock change, two tabs | `feature/daily-limit` | yes |
| **P1** | First 50, then 200 labels | Everything in recognition waits | Shrink the form, label, score. `scripts/annotation.mjs`, contract | High | S + your time | You | none / stays local | First real table with ranges | `research/first-labels` | yes |
| **P2** | Three test gaps and the unreliable file | Section 5 | Tests only | Small | S | – | none | All 18 faults caught; passes under load | with the first branch | yes |
| **P2** | One issue register, fewer documents | Wrong version survived | Archive `docs/doomscroll-2`, `docs/implementation` | Medium | S | – | none | One register, about 15 live pages | `chore/fewer-docs` | yes |
| **P3** | E5 for unknowns | Half of Reels unnamed | Only after 200 labels; publish and license the file | Unknown | M | Labels | 55 ms, 100 MB / local | Clear gain on the random 100 | later | no |
| **P3** | Multimodal study | Captions have a ceiling | 3MASSIV, outside the product | Research | L | Supervisor | none | One table | separate repository | yes |
| **P4** | More words, detector tuning, speech, topic goals, new audits | No measurable gain | Stop | – | – | – | – | – | – | – |

**1. Stop:** adding words; tuning the detector; speech and picture work; new assessments; quoting practice scores.
**2. Start:** labelling; signed-in tests; showing it to strangers; a daily limit; writing down what would make you quit.
**3. Continue:** refusing changes without evidence; privacy by default; reproducible builds; recovery tests.
**4. Remove or simplify:** DeBERTa build; second issue register; old document folders; finished worktrees; personalized switch in the first release.
**5. Postpone until validated:** E5, confidence fitting, insights page, on-screen text, topic goals, other sites.

**The three that matter:** (1) test signed in and replace 1.1.0; (2) daily limit; (3) label 50, then 200.

## 20. Next sprint

`release/limits-first`, `feature/daily-limit`, `research/first-labels`, in that order of merging. If you want the daily limit in the first release, merge it before the live test, because the test must run on the final build.

## 21. Seven days

| Day | You | Building |
|---|---|---|
| 1 | 20-minute signed-in test. Decide about 1.1.0 | Limits-first build and texts |
| 2 | Label 25 | Daily limit |
| 3 | Label 25. Read the privacy page aloud | First real table |
| 4 | Decide version, licence, merge | Fixes from the live test only |
| 5 | Submit, if day 1 passed | Test gaps |
| 6 | Ask ten people outside your circle | Nothing |
| 7 | Write one page, by hand, on how it works | Nothing |

## 22. Thirty days

- **Week 2:** first users; 100 random labels. **Week 3:** 100 chosen labels; lists against TF-IDF against E5 on groups. **Week 4:** count who still uses it; choose a road.
- **Roads:** *people stay* → product: daily limits, YouTube Shorts. *Nobody stays, labels are interesting* → research: supervisor, 3MASSIV. *Neither* → finish it, write it up, start something else with what you learned.
- Ask a professor in week 2, not week 4. The dataset needs a supervisor's signature.

## 23. Remaining effort

- **Building:** the release, daily limit and test gaps are small, about one sprint like the last ones. Code is not the constraint.
- **You:** about 20 minutes, then an hour, then 3 to 5 hours for 200 labels, plus finding ten people. These are estimates.
- **Not predictable:** store review, Instagram's page, whether any model is good enough, whether anyone stays.

## 24. Final verdict

The engineering is good, the direction was not. You polished the part a computer can check and postponed the part only you can do. Keep the architecture. Ship the small thing. Get labels. Let users, not another review, decide the next three months.

## Limits of this review

No signed-in Instagram, no Windows, no ordinary laptop, no users asked. Competitors were read, not used. Papers were read as abstracts or summaries, not reproduced. The previous assessments and this one come from the same project and may share its blind spots: **get one outside engineer or teacher to read section 1.**

## The 25 questions

1. **What have I built?** A private Chrome extension that counts Reels, measures time, reminds you, guesses topics from words and keeps your history. Plus test builds with models and a set of research tools.
2. **What works?** Counting, time, session limits, snooze, pause, history, export, delete, consent, updates: in tests, on a made-up page.
3. **Looks finished, not verified?** All of that signed in on real Instagram; every topic and tone label.
4. **Completely broken?** Nothing crashes. In practice the personalized reminder does not work, and the public version is the wrong one.
5. **Missing?** Labels, a daily limit, a live test, users, understanding of pictures.
6. **Has recognition improved?** On captions we wrote in Hindi, yes. On your Reels, not measurably.
7. **Real accuracy?** Unknown.
8. **Reels without captions?** No.
9. **Hindi and Hinglish reliably?** No. Common topic words only.
10. **Notifications?** Time and Reel limits: yes in tests, seen once live as a visitor. Personalized: no.
11. **Biggest technical bottleneck?** No labels.
12. **Biggest product bottleneck?** No known users (the store shows no count), and the good version is not public.
13. **Biggest mistake?** Building and reviewing instead of the 20-minute test and the hour of labels.
14. **Stop now?** Words, detector tuning, speech, pictures, topic goals, audits.
15. **Possible without labels?** Release, daily limit, test gaps, fewer documents.
16. **Needs you?** Live test, labels, store decisions, users, a supervisor.
17. **Next three branches?** `release/limits-first`, `feature/daily-limit`, `research/first-labels`.
18. **Today?** The signed-in test, one-minute limit, 30 different Reels.
19. **Within seven days?** 50 labels, store decisions, the small release submitted.
20. **Better within thirty days?** A daily limit, ten strangers, 200 labels and one honest table.
21. **How close to a responsible release?** The limits-only version: close, if the live test passes. One that promises to understand Reels: far.
22. **Architecture worth continuing?** Yes. Do not rewrite it.
23. **Another three months?** One month on the plan above, yes. Three only if people stay or a supervisor joins.
24. **Impressive for an undergraduate?** The reliability engineering, yes. The machine learning, not yet.
25. **As CTO?** Live test today. Decide about 1.1.0. Freeze recognition. Ship limits. Label 200. Talk to ten people. Then decide.
