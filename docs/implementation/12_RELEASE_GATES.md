# 12 — Release gates (status 2026-12-13)

| Gate | Requirement | Status |
|---|---|---|
| **Development** | typecheck, lint, unit, integration, valid build | ✅ all pass (`evidence/`) |
| **Private alpha** (≤10 adults, unpacked/unlisted, interventions off) | Critical issues resolved | ✅ no P0/P1 code issue open |
| | Privacy guarantees validated | ✅ statically and in e2e (no extension-originated requests beyond routed fixtures); ⬜ live network capture |
| | Reliable local install | ✅ packaged zip in Chromium 158; ⬜ real Chrome on Windows/macOS |
| | Known limitations documented | ✅ README evidence note, detector limits, detectability |
| | Essential tracking tests | ✅ unit + harness + e2e; ⬜ **2 live sessions** |
| **Public beta** | Live validation completed | ⬜ blocked (owner) |
| | Privacy controls complete | ✅ retention, minimal mode, pause, delete, export |
| | False-alarm behaviour validated | ✅ simulation; ⬜ real logs; ⚠ autocorrelation limitation |
| | Accessibility reviewed | ⬜ axe/Lighthouse and manual keyboard pass not run |
| | License and name decided | ⬜ owner |
| | Store policy review | ⬜ re-check current CWS policy text at submission (`docs/store-listing.md` permissions updated) |
| | Clean-profile install | ⬜ |
| | Version bump (1.2.0) and changelog | ⬜ owner |
| **Stable** | No open high-impact blockers, reliable updates/migrations, verified artifacts, support procedure, evidence for every public claim | ⬜ needs real evaluation data and a beta |

**Private alpha: CONDITIONAL GO**, on these conditions:
1. Two recorded live sessions pass (template in [14](14_BLOCKERS_AND_DECISIONS.md)).
2. Testers are told it's English-UI, desktop-only, measures exposure (not attention), and detection is simulation-validated only.
3. Interventions stay off.
4. No tester data leaves their machine.

**Public beta / Chrome Web Store: NO-GO** until the public-beta gates close.
