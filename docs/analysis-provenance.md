# Analysis provenance

Version 1.9.2 already recorded the capture build, worker build, classifier, taxonomy, model revisions, prior label and re-analysis time. This change closes the gaps that remained.

| Gap | Change |
| --- | --- |
| The export re-read old records with today's word lists, so ten old captures looked like nine from version 20 and one from the current version | `analysis…` columns contain only what was saved, with the version that made it. No saved analysis means empty columns. `analysisOrigin` is now `outdated-snapshot` or `not-stored` in place of `computed-on-read`. |
| A later review could stamp an old saved prediction with the current version | It keeps the saved version, or none if the record does not say |
| Two edits of the same version shared one build ID | The build ID ends with a hash of the source. A tab, worker or model from another edit is refused. |
| Each source had its own status words | `captionOutcome`, `ocrOutcome`, `speechOutcome` and `modelOutcome` use one list: usable, not-opted-in, not-attempted, unavailable, incomplete, unsupported-language, low-quality, timed-out, superseded, failed, unknown |
| "The model ran" and "the model changed the result" looked the same | New `modelContributed` column |
| No timing | `queueMs` and `processMs` per view, and rolling averages in Settings under Advanced → Extraction health with the last problem |
| Speech in another language was recorded as empty | Recorded as `unsupported-language` |

## Privacy

The Settings record holds counts, times and one failure category. It has no text, creators, links or view IDs, is removed with history, and is never sent anywhere. The default diagnostic download gained only the queue time and source outcomes.

## Compatibility

No database change. Older records stay readable and show `unknown` or empty values where nothing was saved. Spreadsheets that relied on `analysis…` columns being refreshed on export will now see the saved values; the background pass still updates stored history after a word-list change. After an update, views still queued by the previous build keep their timing only, as before.

## Limits

- `fallback` does not record whether the text was unsupported or the model failed; both are shown as failed.
- Timings cover the worker, not how long the page took to read the Reel.
- `scripts/audit-live.mjs` must run from the same source as the build it checks.
