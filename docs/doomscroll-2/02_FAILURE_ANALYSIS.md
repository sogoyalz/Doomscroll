# Failure taxonomy

Each user-visible failure is mapped to a mechanism. Codes are used in ISSUE_STATUS.json.

| Code | Symptom                                 | Mechanism                                                                        | Fixed?                                                                                                                                                  |
| ---- | --------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1   | "Neutral" on reels with clear text      | Readable text with no lexicon hit returned `neutral`; UI showed it as a category | Yes: status `no-recognized-topic`, shown as such; taxonomy v2 covers 13 previously-neutral synthetic rows                                               |
| F2   | "No text" / blank tags                  | Caption absent, emoji-only or hashtags absent; all collapsed to null             | Yes: `missing-metadata`, emoji-only and no-hashtag notes; missing hashtags do not make a reel unknown                                                   |
| F3   | Label withheld on long captions         | Truncated caption ("… more") with weak evidence returns null by design           | Explained: `incomplete-caption` status and "Topic uncertain because the caption was cut off."                                                           |
| F4   | Wrong topic when two topics tie         | Tie-break order                                                                  | Reported as `ambiguous`; v2 topics may never demote a legacy label (regression test: pets reel)                                                         |
| F5   | Hindi / Hinglish reels never classified | Lexicon is English                                                               | Reported as `unsupported-language` for non-Latin/Devanagari scripts; romanised Hindi counted in coverage. Not solved: needs labelled data (BLOCKERS B2) |
| F6   | Pattern reminder never appears          | Desktop-only notify rung; permission missing or OS hides it; silent retry        | Yes: page delivery default, fallback, recorded failure reasons                                                                                          |
| F7   | Detected shift but no reminder          | Consecutive-run gate (streak ≥ 5)                                                | Yes: window-count notify rung (12_STATISTICAL_VALIDATION)                                                                                               |
| F8   | Time reminder "sent" but unseen         | Desktop acceptance suppressed the page overlay                                   | Yes: states distinguish api-accepted from rendered; page is default                                                                                     |
| F9   | No way to tell why nothing happened     | No diagnostics                                                                   | Yes: Reminder status panel                                                                                                                              |
| F10  | Dashboard slows with history            | (found during this work) re-scoring every stored reel on read                    | Yes: analysis stored at write, backfilled in the background pass, bounded on read                                                                       |

Not failures, but limits: Reels with no caption, hashtags or audio title cannot be classified from
text; nothing in the default product reads video or audio (09_MULTIMODAL_FEASIBILITY.md).
