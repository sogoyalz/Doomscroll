# Release gates

| Gate                                                             | Status                         |
| ---------------------------------------------------------------- | ------------------------------ |
| typecheck, lint, unit, coverage run                              | PASS                           |
| Packaged browser tests, both builds                              | PASS                           |
| Packaging permission/network audit                               | PASS                           |
| npm audit                                                        | PASS (0)                       |
| Sensitive-data scan                                              | PASS                           |
| Mutation checks on key fixes                                     | PASS (8/8)                     |
| Detector false-reminder rate ≤ detector alarm rate, two seeds    | PASS (simulation)              |
| Dashboard < 1 s at 100k reels with stored analyses               | PASS (0.89 s, one machine)     |
| Real-world classifier accuracy measured                          | **BLOCKED** (no labelled data) |
| Live Instagram run of this tree (16)                             | **NOT RUN** (owner)            |
| Store listing / privacy fields re-checked against current policy | **OWNER**                      |
| Owner approval to commit, push, publish                          | **NOT GIVEN**                  |

## Version

Stays **1.3.0**. The changes alter defaults (page delivery) and stored schema (analysis), which
argue for a minor bump (1.4.0) at release; 2.0.0 would be justified only by a breaking export
format or a new default engine, neither of which happened. The CSV adds columns at the end, so
existing column positions are unchanged.
