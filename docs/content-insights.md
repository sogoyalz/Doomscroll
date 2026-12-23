# Content insights (prototype)

Roadmap B18, step 1. **Not in the extension.** It joins the settings page only after the recognition branch (B14) stores contract records. A test fails if it is imported early.

Try it with made-up Reels: `npx vite -c prototypes/content-insights/vite.config.ts`

## What it shows

- Time watched, views and different Reels. Views without a Reel ID are named, not guessed.
- Topic, tone, format and language in separate tables. Every view is in exactly one row of each table, so each table adds up to the number of views.
- Unknown views in their own part of each table, with the reason in words.
- Secondary topics in a separate sentence, outside every total.
- Topic and tone correction that saves when you choose, with one-step undo. The reason for a missing label is shown there.

It says labels describe the Reels, not the person.

## Checks

- 11 tests: totals, repeats, corrections, undo, failed saves, wording.
- In Chrome: correcting and undoing with the keyboard alone, focus kept after undo, no sideways scrolling at 360 and 760 pixels.
- Not done: a real screen reader, reduced motion and contrast measurements.
- Speed: 1,000 views 0.7 ms, 10,000 5 ms, 50,000 29 ms, 100,000 78 ms (median of 5, views with a saved analysis). Calculation only, in Node on an Apple M5; reading the database and drawing are not included.

## Found for the contract (B09)

1. A correction always holds both topic and tone. When someone fixes only the topic, the automatic tone is copied into the correction and later looks checked by a person. Each axis should be corrected separately.
2. Format and secondary topics cannot be corrected, although the roadmap asks for it.
3. The current `REVIEW_REEL` message uses the old 30-label list, so saving these corrections needs a new message.

## Left for integration

Saving corrections, session details, the advanced view with versions, moving diagnostic panels, and deletion, export and minimal mode for the new record.
