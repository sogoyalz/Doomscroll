# Tracker

The one list of roadmap work and open problems. Where to continue: [handoff](HANDOFF.md). Which page to read: [index](README.md). Update this file at each merge. Last updated 24 December 2026.

**Nothing is merged into `main` and nothing is released.** Tests ran on made-up pages, apart from [checks on real Instagram](release-candidate.md#signed-in-check-by-the-owner) as a visitor and by the owner. "In the extension" means the rules build that would be released; "experimental" means a separate build or a research tool.

## Cards

| Card | Status | Where it is | Evidence | Still missing | Can it be released? |
|---|---|---|---|---|---|
| B01 Baseline | Completed and verified | In the extension | [baseline](v1.9.2.md) | – | Yes |
| B02 Dependencies | Completed and verified | In the extension | [audit](dependency-audit.md), 0 advisories | – | Yes |
| B03 Reminders | Implemented but not independently verified | In the extension | [delivery](reminder-visibility.md), [false reminders](reminder-reliability.md) | Live check; 7 of 160 no-change cases above 3.5%; the personalized reminder [cannot act on the owner's history](DOOMSCROLL_FINAL_STRATEGIC_ASSESSMENT.md#11-notifications) | Time and Reel limits after the live check. Personalized reminders excluded from production after the missed target |
| B04 Tone | Implemented but not independently verified | In the extension | [results](tone-precision.md) | Real accuracy (labels) | Yes, described as suggestions |
| B05 Capture | Implemented but not independently verified | In the extension | [results](capture-resilience.md) | 30-Reel live check | After the live check |
| B06 Records | Completed and verified | In the extension | [description](analysis-provenance.md) | – | Yes |
| B07 Media safety | Experimental | Model build | [results](media-benchmark.md) | Ordinary laptop | No |
| B08 Labelling | Blocked by human-labelled data | Tool | [workflow](research/ANNOTATION_WORKFLOW.md); about 6 key presses a Reel (was 67); one command compares everything | Pilot labels, a second person, ethics review | Not part of the extension |
| B09 Label list | Partially implemented | Draft contract, used by the tools and prototype | [contract](taxonomy-contract.md) | Freeze after the pilot | No |
| B10 Evaluation | Blocked by human-labelled data | Tool | [harness](research/EVALUATION_HARNESS.md); runs end to end | Labels | Not part of the extension |
| B11 Baselines | Blocked by human-labelled data | Tool | [harness](research/EVALUATION_HARNESS.md#a-dataset-with-splits); runs end to end | Labels for any result | No |
| B12 Language models | Experimental | Tool, and two engines in test builds | [candidates](research/TEXT_MODELS.md), [engines](recognition-engines.md), [small copy](research/SMALL_TEXT_MODEL.md) | Labels for any choice | No. The E5 copy states no licence |
| B12b Recognition lab | Experimental | `research/lab`, not in the extension | [23 candidates compared](research/RECOGNITION_LAB.md) on made-up captions | Labels: whether real captions look like the lists (rules win) or not (meaning wins) | No |
| B12c Multilingual | Five encoders tested | Research only | [results](research/MULTILINGUAL.md) | Human labels and recovery after load failure | No |
| B13 Confidence | Blocked by human-labelled data | Tool | [decisions](research/DECISIONS.md); runs end to end | Labels for any fit | No |
| B14 New recognition engine | Partially implemented | One interface for engines, and [save first](save-first.md) | `tests/engines.test.js` | A candidate that passes the gate | No |
| B15 Media schedule | Experimental | Model build | [schedule](media-schedule.md) | Ordinary laptop; labels to show it helps | No |
| B16 On-screen text | Experimental | Model build | [which frame](media-schedule.md#which-frame-is-read), [how it is read](media-schedule.md#how-the-frame-is-read) | Permitted real frames and labels | No |
| B17 Speech and images | Controlled image and OCR trials complete | Research only | [visual results](research/VISUAL.md): three chosen frames and reading only text regions found 65 of 126 made-up texts, today's way 26 | Permission for reference sound and frames; proof that text is not enough | No |
| B18 Insights page | Experimental | Prototype outside the extension | [prototype](content-insights.md) | B14; screen reader check | No |
| B19 Limits | Completed, not tried on Instagram | In the extension: time and Reels, per session and per day | [limits](reel-limit.md) | Live check; topic goals need B14 | Limits: yes |
| B20 Release | Partially implemented | Prepared, limits first | [release candidate](release-candidate.md) | Live test on that build, owner decisions | No |

Also joined, beyond the cards: a check of every source file, Start tracking on new installs, fixes from the first live test, separate corrections, [Hindi topics](hindi-topics.md), [study and work topics](student-topics.md).

## Open problems

| # | Priority | Problem | Next step |
|---|---|---|---|
| 1 | P1 | The owner's first missed 1-minute reminder is not explained for certain. On the current build it [appeared while signed in](release-candidate.md#signed-in-check-by-the-owner), after about 63 s, and both times as a visitor | Nothing to do unless it goes missing again; then copy the reminder report at once |
| 1a | P0 | The Chrome Web Store has version **1.1.0**: 77 MB, old model inside, records from install without asking. Its [replacement](release-candidate.md) is prepared, and updating from 1.1.0 to it was tested | Owner: live test on that build, then submit. Until then, leave 1.1.0 or unpublish it |
| 1c | P1 | Nine versions of the word lists moved named Reels in the older history from 241 to 250 of 770 and in the live test from 36 to 33 of 59 | Freeze the lists until there are labels |
| 2 | P0 | The public privacy page (24 November) was written for 1.1.0 and does not match the prepared build | Owner publishes the new text on the day of the release |
| 3 | P2 | Signed in, 31 Reels were saved and 31 counted by the owner (first given as 30), all different. Reel limit, daily limit, pause and delete were tried on Instagram only as a visitor; refused desktop permission only on made-up pages | Try them once in normal use |
| 3a | P1 | Signed in, Instagram cut 21 of 31 captions at the first line and none was completed. [Fixed on made-up pages](dom-notes.md#december-2026-captions-cut-at-the-first-line) | Owner: 15 Reels signed in, to see whether the page really holds the rest |
| 3b | P1 | Instagram has given no permission to read its page, and its terms could not be read by a program. Google has required since August that everything saved is strictly necessary | [Open questions](validation/FINAL_RELEASE_VALIDATION.md#open-questions-not-answered-here) for the owner |
| 3c | P2 | On cut-off captions, an exact phrase could safely name more topics [in made-up tests](research/PARTIAL_CAPTIONS.md) | Labels of real cut-off captions, before any use |
| 4 | P1 | Accuracy on real Reels has never been measured | Pilot labels |
| 5 | P1 | Personalized reminders miss the 3.5% limit when false sad labels come in runs: 7 of 160 cases on two new seeds, up to 5.0% | Better labels. Counting similar wording once [was refused](reminder-reliability.md#update-23-december-2026-the-same-reel-and-similar-wording): it hid real shifts and would have changed nothing in the owner's data |
| 5a | P1 | Personalized reminders cannot fire on the owner's history: at most 3 usable emotional labels in 30 Reels (needs 5) and 10 in 14 days (needs 20). The extension [now says so](reminder-visibility.md#whether-the-personalized-reminder-can-start) | Better labels. Do not lower the bar |
| 6 | P1 | About half of the owner's 61 test Reels got no topic. Adding student words did not change this ([results](student-topics.md)). In the older history most unnamed Reels have no text at all | Labels, then a language model. Not more words |
| 8 | P2 | A loop that returns in every session is caught less often than before | Decide after real use whether that is wanted |
| 9 | P2 | Test builds need about 2 GB of memory and about 4 s per Reel when they read English sound. Smaller speech models [were not good enough](research/SMALL_SPEECH_MODEL.md). Captions alone need 0.5 GB and 55 ms with E5 Mini | Decide whether sound is worth its cost once there are labels |
| 9a | P2 | Test builds only: the speech model gave words for 17 of 60 music clips. Some may be singing, but song words say little about a Reel | Test a check for likely silence on new recordings |
| 10 | P2 | The normal build still stores topic and tone as one label | Move to the new contract with B14 |
| 11 | P2 | Reminders after five Reels with similar wording also fire on templates | Needs real examples |
| 11a | P2 | Older topic phrases such as "job interview" outrank one emotional word, so "anxiety before every job interview" is learning | Decide with labels: it changes what counts toward reminders |
| 12 | P2 | Hindi tone words are few | Needs labels, because tones start reminders |
| 12a | P2 | A confident model can never correct a wrong word-list label (test builds) | The lab says: do not let it overrule. Test silence when they disagree, with labels |
| 12c | P3 | Five automatic update requests are open on GitHub. Two are covered here, one partly; React 19 is a large step nobody needs yet | Owner closes them after the merge into `main`, or says so |
| 12e | P3 | The E5 Mini test build is now made from the original MIT files with one command, and tested. That repository has no licence text with a copyright line | Settle which notice to ship before sharing such a build |
| 12f | P2 | About 45 old reports are still in `docs/`. This list now holds every open item of the older registers | Owner decided on 24 December 2026 to delete nothing for now. The [index](README.md) says which pages are current |
| 12i | P3 | A page that keeps writing new, believable Reel codes can make one Reel count as several. Viewing time stays correct, and text that is not a code is never stored (tested) | Accepted for now: a page can only spoil the viewer's own count, and Instagram has no reason to |
| 12j | P3 | Test files are plain JavaScript, so types in them are not checked | Accepted for now |
| 12g | P3 | Four listed English phrases ("never give up", "no excuses", "not okay", "still not over") can never match, because "never", "no" and "not" cancel them | Decide with labels: they are tones |
| 12h | P3 | "खुशी के आँसू" (tears of joy) and "आँसू गैस" (tear gas) now read as weakly sad, as "khushi ke aansu" and "aansu gas" already did. One such word alone scores below the bar for reminders | Decide with labels |
| 13 | P3 | A page can tell that the extension is installed | Accepted for now |
| 14 | P3 | `main` has no branch protection | Owner, in GitHub settings |
| 15 | – | Licence of the project, its name, Instagram's terms, retention wording, a personal email address in old public commits | [Owner decisions](implementation/14_BLOCKERS_AND_DECISIONS.md) |

Closed on 24 December: 18 Hindi terms that could never match (`fix/hindi-spelling`); an empty detection log export (old number 7): the normal build no longer runs that check, and now hides the log unless an earlier build left entries. Why it was empty in the owner's first test, on a build that still ran it, was never found (`fix/remaining-issues`); Settings listing picture, speech and model results that the normal build cannot have, and a unit test that failed about once in 62 runs because of its random folder name (`fix/stale-words`).

Closed in the sprint of 23 December: words hidden by invisible characters (`fix/invisible-characters`); [slow update scans and repeated classification work](research/PERFORMANCE.md), personalized reminders included despite failing their target, no daily limit (`feature/daily-limit`); a pilot form with too many choices (`research/annotation-and-evaluation`); deletions and recounts that a stopped worker left half done, and tracking, breaks or reminders blocked for days after a clock correction (`engineering/reliability-hardening`).

Closed before: three faults the unit tests did not notice, two tests that failed by chance, a release page that named an old build (`release/limits-first`); Settings long, with reminders shown twice during setup (`feature/simple-settings`, [what moved](simple-settings.md)); "waiting for more history" shown to people whose history will never be enough (`feature/honest-reminder-status`); seven old reports in the main folder, a benchmark that stopped on E5 builds and an unclear script message (`chore/cleanup`); common student subjects unknown and one everyday Hindi word naming a topic (`feature/student-topics`); a Reel watched back and forth counted as many Reels for the personalized reminder (`fix/duplicate-evidence`); people who update from a version before 1.9.2 are now told what is newly saved, and tracking waits for their choice (`fix/update-notice`, tried in Chrome from the real 1.3.0); sleep counted as watch time; the time reminder held back ten minutes when a Reel limit was also set; reminders lost after an automatic one or a stopped worker; false reminders from repeated runs (12 → 3 cases over the limit); wrong text saying corrections do not affect reminders; topics missing in Hindi; words on solid boxes not read; labelling choices lost on Back.

## What unblocks the most

1. Signed-in live test of the [prepared build](release-candidate.md) (owner, 20 minutes), then it replaces public 1.1.0.
2. The 50 pilot labels, 10 to 15 minutes ([how](research/ANNOTATION_WORKFLOW.md#how-to-label-the-first-50)), then 200 more from different creators (owner).

Stopped until labels or users say otherwise: more words, detector tuning, speech, pictures, topic goals, new assessments. Reasons and plan: [strategic assessment](DOOMSCROLL_FINAL_STRATEGIC_ASSESSMENT.md#19-prioritised-work).
