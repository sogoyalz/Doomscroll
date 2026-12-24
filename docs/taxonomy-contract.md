# Content contract, draft 3

Status: **draft for review.** The lists may change after the labelling pilot. The running extension does not use this yet, so capture, reminders, dashboard, export and stored data are unchanged.

Code: `src/shared/content-contract.ts`. Published examples: `tests/fixtures/content/contract-v3.json`.

## Why

Taxonomy 2 gives a Reel one label out of 30, mixing subjects with emotions. A sad song and a film edit with a sad caption both had to choose. This contract has four separate axes:

| Axis | Answers |
| --- | --- |
| Topic | 28 topics in 6 groups, plus optional secondary topics. The group alone can be the answer |
| Tone | none evident, humorous, uplifting, romantic, sad, breakup, anxious, angry, other |
| Format | talking head, tutorial, sketch, meme, edit, montage, vlog, animation, performance, podcast clip, advertisement, other |
| Language | English, Hindi, Hinglish, mixed, other, none |

The lists are the ones annotators use (`research/annotation/labels.json`). A test fails if they drift apart.

## Rules

- **Unknown is never neutral.** An axis is either known or unknown with one of ten reasons.
- `other` means a clear subject outside the list. `no-clear-subject` means there was none. Neither means "we could not tell".
- A score says whether it is calibrated. Every score today is not.
- A correction is stored beside the automatic answer and wins, for that axis only. Both stay visible. Topic, tone and format can be corrected.
- Labels describe the content, never the viewer.

## Old records

Decision: **read them through an adapter, do not migrate the database.**

| | Adapter (chosen) | Migration |
| --- | --- | --- |
| Risk to history | None, records are only read | Every record rewritten |
| Interrupted half way | Cannot happen | Needs restart logic |
| Going back | Remove the code | Needs a reverse migration |
| Cost | 15 ms for 50,000 views with a saved analysis; 149 ms for 2,000 that must be re-read (Node, Apple M5, one run) | One long pass |

What is not claimed for old records:

- `learning` covered education and careers, `entertainment` covered film, TV and celebrities, and `comedy` was any joke. Only the group is kept.
- `joyful` and `motivational` both become `uplifting`. The original label is kept in the provenance.
- Format is always unknown.
- Language is known only for Hinglish and for Reels without words. Latin letters are not proof of English, nor Devanagari of Hindi.
- Tone is unknown, not "none", when the old topic was comedy.

## Reminders

`detectorTone` translates a record back to the tone the detector uses. Tests check that it gives the same tone as today for every tone, automatic or corrected. Whether a view is reliable enough stays in `reminder-evidence.ts`.

## For the recognition branch (B14)

New results need a place in the stored view. Proposal: one optional field holding `ContentRecord`, written beside the current fields, so an older version ignores it. Minimal mode must drop the language axis. Not built, because nothing produces such records yet.

## Questions for the pilot

1. Can people tell `everyday-humour` (topic) from `humorous` (tone)?
2. Is `lifestyle` used consistently, or is it a second "other"?
3. Do `uplifting` and `none-evident` separate, and was merging joyful and motivational right?
4. Are `edit` and `montage` two formats?

Merge what people cannot separate. Any change to a list raises `guidelineVersion` and `CONTRACT_LABELS` together.

## Changing the contract

Other branches build on this file. Change it in its own commit with the reason, updated examples and a reviewer. IDs are never reused with a new meaning.
