# Blockers

| Id  | Blocker                                                                     | Needs                                                                            |
| --- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| B1  | No human-labelled reels: cannot measure real accuracy or train a text model | Owner/alpha testers annotate ≥ 2,000 reels (17)                                  |
| B2  | Hindi / Devanagari / romanised Hindi coverage                               | Labelled examples in those scripts before choosing lexicon vs multilingual model |
| B3  | Live Instagram validation of this tree                                      | Owner runs 16                                                                    |
| B4  | Commit, push, store submission                                              | Explicit owner approval; privacy fields re-checked against current policy        |
| B5  | Similarity thresholds provisional                                           | Annotated reel pairs                                                             |
| B6  | ~~Late reminders after a short pattern ends (R-4 in 28)~~ Resolved in 1.5     | "Recent 2/5" adopted (22 §6, 29); revert by dropping `recentCount` in `levelFor`  |

1.5 notes: B2 is narrowed, not closed. Normalisation and romanised spelling variants are handled
(lexicon v16), but no labelled Hindi or Hinglish set exists to measure them. B3 now includes
protocol steps 38–43 (16). B5 also covers the theme grouping, which uses the same threshold.
