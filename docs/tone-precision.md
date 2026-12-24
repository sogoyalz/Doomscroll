# Tone precision (classifier v22)

Base: `128ff3a` (`integration/recognition-next`, classifier v21).

## Problem

Watched-tone words counted even when used literally. "The broken pipe under the sink" was labelled sad, and such labels feed pattern reminders.

## Change

`src/shared/tone-evidence.ts` lists watched-tone words with common literal uses. They count only when the caption also has one of these:

- a clear emotional word or curated hashtag of the same tone;
- a cue that it is about feelings ("I feel", "without him", "cheated on me");
- a matching emoji (not 😭 or 🖤, which are also used for delight and style);
- a second, separate word of the same tone;
- nothing else at all ("Broken.").

Otherwise the tone is withdrawn, any topic is kept, and tone is reported as unknown. "mat" negates in Hindi imperatives. "suna" ("heard") is no longer a sadness word. Not having "closure" is no longer read as a negated breakup.

## Results

| Set | Literal captions given a watched tone | Genuine captions with the right tone |
|---|---|---|
| Development, 25 + 25 | 21 → 0 | 21 → 25 |
| Unseen, 40 + 40 | 31 → 3 | 35 → 33 |

**These are synthetic captions by one author, chosen to be difficult. They are not accuracy on real Reels.** The unseen set was written and hashed before the rules (SHA-256 `708d2086…5684f`), and its errors were not used for tuning. The same author wrote both the captions and the rules, so it is only partly independent. Now that its errors have been read, a new set is needed for any further claim.

Existing rule benchmarks: development 61/67 → 62/67; holdout stays at 43/48. Labels on the 188 audit captions are unchanged.

Reproduce: `node scripts/eval-tone.mjs tests/fixtures/tone-unseen.json --rows`.

## Known errors

- Still labelled: "Anger management the film", "Lonely planet picks", "Akela travel karne ke tips".
- Newly missed: "The house is so empty since dad passed", "Broken people know how to hide it best", "Result ki tension se neend nahi aa rahi". Precision was preferred to recall. One caption missed before is now right.
- Missed before and now: "Eating dinner alone again", and feelings with no listed word, such as "Nobody asks if I am okay".

## Compatibility

Stored rows keep their v21 result until normal re-reading. Media and minimal-mode rows cannot be re-read and stay v21, so the reminder check treats them as outdated. No schema, permission, dependency or network change.
