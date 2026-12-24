# Study, work, coding and film-edit topics

Word list version 25, 23 December 2026. Made-up captions show coverage, not accuracy on real Reels.

## Problem

In the [assessment](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/CURRENT_PROJECT_STATUS.md), 18 of 27 examples of the owner's usual subjects got no topic: college admissions, internships, coding, film edits. Separately, one everyday Hindi word could name a Reel: "khana kha liya?" was food.

## Change

- Words, phrases and hashtags for admissions, jobs, coding and film edits, in English, Hindi and Hinglish (`STUDENT_TOPICS` in `src/shared/lexicon.ts`). No tone word was added.
- Words with a common other meaning count only inside a phrase: "campus placement" but not "placement", "job offer" but not "offer", "learn java" but not "java".
- Tags that say who a Reel is for or by (#college, #filmmaker) are left out. An early version had them, and jokes about college became learning.
- **A feeling comes first.** A phrase scores more than one emotional word, so "anxious about my college application" could have turned into learning. The new terms are read only after the emotional decision, so they cannot replace a feeling.
- **One everyday word is not a subject.** khana, rasoi, sangeet, naukri, कॉलेज and इंटरव्यू name a topic only beside other evidence for it, or as a hashtag. A song title does not step in instead.

Stored labels are read again after the update where their text is still available.

## Result

The captions were saved before any word was added. The second set was measured once, on the finished word choice, and its misses were not repaired.

| Captions | Before | Now |
| --- | --- | --- |
| First set, right | 18 of 48 | 46 of 48 |
| First set, wrong topic | 4 | 0 |
| Second set, right | 15 of 48 | 36 of 48 |
| Second set, wrong topic | 8 | 4 |
| Assessment, 78 captions on all topics: right / wrong | 46 / 3 | 46 / 2 |
| Assessment, 30 of the owner's subjects: right / wrong / unknown | 11 / 1 / 18 | 17 / 1 / 12 |
| Emotional lines about study and work, still emotional | 14 of 16 | 14 of 16 |
| **Owner's real history, 770 Reels, with a topic** | 202 | **205** |
| **Owner's real test, 59 Reels, with a topic** | 28 | **28** |
| Real Reels whose emotional label changed | – | 0 of 829 |

"Right" includes lines where no topic is the right answer. The 30 subjects are the examples that prompted this work, so they are not an independent test. The same person wrote the captions and the words, so the made-up results are flattering.

**On real Reels this changed almost nothing.** Three more got a topic, five moved from one topic to another, and none lost its topic. At least one move is doubtful: a joke about college is now learning. Nobody has labelled these Reels, so none of the moves is known to be right.

In the larger history, 321 of the 524 Reels without any label had no text at all, and 95 had fewer than four words. No word list can name those. It also means that adding more words is not the way to better coverage.

## Still missed

- "Anxiety before every job interview" is learning, not anxious: "job interview" is an older phrase that still outranks a feeling. Changing it would change what counts toward reminders, so it is left for a separate decision.
- दुखी ("sad") is not a known tone word.
- "M.Tech" is read as tech. A python under the porch is still coding. "White cast" (sunscreen) is still entertainment.
- "घर में खाना है … 😂" now gets no topic or family, not comedy.
- "Sangeet ke liye humne ye steps…" gets no topic. It was wrongly music; it is dance.
