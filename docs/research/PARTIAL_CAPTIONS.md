# How much of a caption is enough?

24 December 2026. Research only; nothing here is in the extension. All captions are made up, so this measures the method, **not accuracy on real Reels**. Run with `node research/lab/partial.mjs --models FOLDER`; the rules fixed before measuring are at the top of that file. The frozen held-out half was not opened.

Each caption keeps its first 25, 50, 75 or 100% of words. Below 100% it is marked cut off, a fact kept apart from the text. Two sets: 600 lab captions, whose wording avoids the word lists (540 have a topic), and 201 older fixtures, to which the word lists were tuned (139 have a topic).

Right / wrong answers:

| Set and method | 25% | 50% | 75% | Whole |
|---|---|---|---|---|
| **Lab** · today's rules | 14 / 33 | 18 / 47 | 23 / 56 | 61 / 92 |
| Same words, not told it is cut off | 42 / 53 | 51 / 70 | 56 / 84 | 61 / 92 |
| Today's rules + exact phrase | 19 / 35 | 25 / 49 | 29 / 58 | 61 / 92 |
| Meaning (E5 Small, no labels) | 73 / 30 | 84 / 39 | 101 / 36 | 102 / 32 |
| Broad group only, by meaning | 174 / 80 | 192 / 88 | 218 / 91 | 248 / 81 |
| **Older** · today's rules | 27 / 1 | 39 / 5 | 52 / 8 | 123 / 7 |
| Same words, not told it is cut off | 56 / 5 | 77 / 9 | 93 / 10 | 123 / 7 |
| Today's rules + exact phrase | 38 / 1 | 59 / 5 | 75 / 8 | 123 / 7 |
| Meaning (E5 Small, no labels) | 8 / 10 | 13 / 7 | 20 / 8 | 27 / 9 |
| Broad group only, by meaning | 11 / 6 | 16 / 9 | 23 / 9 | 31 / 13 |

Silent on captions without a topic, 25% → whole: today's rules and the phrase step 60 → 57 of 60 and 62 → 57 of 62; meaning 58 → 59 and 61 → 62; broad group 46 → 46 and 62 → 61.

## What this says

- **A cut-off caption often still holds enough.** The tuned set keeps 40% of its whole-caption answers in the first quarter of the words when the caution for cut-off text is ignored. The real gap is the caution, not only the missing words.
- **Dropping that caution is not safe:** on the older set it is wrong more often when it answers (92 against 96% right at 25%). It fails the rule set in advance.
- **An exact phrase of two or more words, with no other topic and no feeling present,** is the only step that passes on both sets at every length. It added 5 to 7 right and 2 wrong per length on the lab set, and 11, 20 and 23 right and none wrong on the older one. The older set was used to tune those very phrases, so it flatters the step.
- **Meaning** answers more on unfamiliar wording but was right only 44% of the time on the older set at 25%. A limit fitted on whole captions does not hold for short ones.
- **The broad group** is right about 65 to 75% of the time when it answers. That is too low, and it answers on about a quarter of the lab captions that have no topic.
- **Tones:** no candidate may add one. Today's rules name 3 to 4 tones on cut-off captions of the older set and at most 1 on the lab set, all also found in the whole caption. The bar stays, and cut-off captions still never count toward reminders.

## Decision

Nothing changes in the extension. The phrase step is the one candidate. It needs a check on people's labels of real cut-off captions first: the pilot is enough to look for harm, new Reels from other creators are needed to confirm it. Completing captions (`fix/caption-extraction`) helps more than any of these steps: whole captions of the tuned set give 123 right answers instead of 27 to 52.
