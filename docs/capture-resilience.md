# Capture resilience (B05)

Base: `128ff3a`.

## Fixed

| Problem | Change |
|---|---|
| Finding a Reel relied on the English label "… reels" on the author link | The link path `/<handle>/reels/` is accepted too; it does not depend on language. Instagram's own paths are excluded |
| Without an English player label the search starts at the video, deeper in the page, and could stop too early | That search may climb 20 levels instead of 12. It still stops before any element holding two players |
| One field that threw lost the whole view | Each field is read on its own. A failed field is empty, named, and retried while the Reel is on screen |
| "Not there", "cut off" and "could not be read" looked the same in health data | Counted apart under Settings → Advanced → Extraction health. Counts only, no text |
| Hindi "… और" endings were treated as complete captions | Recognised as cut off |

## Already correct, covered by existing tests

Recycled containers, fast scrolling, repeat views, same creator with a different Reel, pausing, hidden tabs, tab closure, worker restart, and minimal mode.

## Limits

- **All evidence is from fixtures.** No live Instagram page, in any language, was used. The Hindi strings are translations, not captured from a live interface.
- Outside `/reels/` paths, a page without an English player label is still not tracked.
- Audio by icon and words in image descriptions still depend on English. Audio by link does not.
- Idle time is excluded after 90 seconds without input, so passive viewing is undercounted by design.
- The target of at least 98% of eligible views needs an observer's log of live viewing. It has not been measured.
