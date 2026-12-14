# Hybrid architecture

```
payload (caption, hashtags, audio title)
   │
   ├─ rules: scoreText per source → legacy decision (21 categories) ──┐
   │                               → v2 topic decision (guarded) ─────┤→ label (detector input)
   │                               → tone decision, topic decision ───┤
   ├─ language: detectScript, romanised-Hindi markers ────────────────┤→ ReelAnalysis (status, why)
   └─ [model build only] NLI combine with rules (unchanged) ──────────┘
                                   │
            stored once at write (both modes; script fields dropped in minimal)
            refreshed by the chunked lexicon-version pass; re-scored on read only within a budget
```

Cascade order is fixed: rules decide; the optional model can only combine with rules under the
existing rules; the linear model and similarity engine are report-only and never feed the detector.
Abstention is first-class: every path ends in a status, and statuses other than `classified` are
never counted as a category.
