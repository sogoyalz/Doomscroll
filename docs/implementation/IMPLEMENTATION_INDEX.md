# Implementation package — index

Work on branch `engineering/production-readiness` (local, not pushed), based on audit commit `33d3208`.

| File | Contents |
|---|---|
| [00_EXECUTIVE_SUMMARY.md](00_EXECUTIVE_SUMMARY.md) | Before/after table and answers to the 28 questions |
| [01_BASELINE_AND_VERIFICATION.md](01_BASELINE_AND_VERIFICATION.md) | Baseline vs final check results, environment |
| [06_DETECTOR_VALIDATION.md](06_DETECTOR_VALIDATION.md) | Statistical gate, calibration, held-out simulation, limitations |
| [08_SECURITY_PRIVACY_CHANGES.md](08_SECURITY_PRIVACY_CHANGES.md) | Security, privacy, supply-chain changes, advisory policy, rejected `use_dynamic_url` |
| [12_RELEASE_GATES.md](12_RELEASE_GATES.md) | Development / alpha / beta / stable gates and GO/NO-GO |
| [13_UPDATED_SCORECARD.md](13_UPDATED_SCORECARD.md) | 61 → 73 with evidence |
| [14_BLOCKERS_AND_DECISIONS.md](14_BLOCKERS_AND_DECISIONS.md) | Blockers, owner decisions (license, name), engineering decisions, live-session log template |
| [ISSUE_STATUS.json](ISSUE_STATUS.json) | Status of all 28 audit issues |
| `evidence/` | Detector simulations (legacy vs new), benchmarks, package size, built-manifest summary, synthetic evaluation demo |

Classifier, tracking, measurement and research details live with the code and in `docs/research/` (annotation guidelines, evaluation protocol, ethics). These files were consolidated rather than split into 18 near-empty reports. Commit messages (`git log 33d3208..HEAD`) give the per-change rationale.

## Sprint 2 (engineering/sprint-2, 1.3.0 candidate)
- [ISSUE_REGISTER.md](ISSUE_REGISTER.md): the original 28 issues with current evidence and status, plus findings made during sprint 2 (`ISSUE_STATUS.json` holds the same data)
- [13_UPDATED_SCORECARD.md](13_UPDATED_SCORECARD.md): audit rubric re-applied after sprint 2 (61 → 73 → 75)
- [06_DETECTOR_VALIDATION.md](06_DETECTOR_VALIDATION.md): clustering correction, the rejected first design, and corrected results
- [14_BLOCKERS_AND_DECISIONS.md](14_BLOCKERS_AND_DECISIONS.md): release blockers and the version decision
- [../validation/MANUAL_INSTAGRAM_TEST_PROTOCOL.md](../validation/MANUAL_INSTAGRAM_TEST_PROTOCOL.md): manual live test protocol (not yet run)
