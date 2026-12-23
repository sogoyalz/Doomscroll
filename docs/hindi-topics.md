# Topics in Hindi captions

Written for word list version 24; [version 25](student-topics.md) added study and work. Made-up captions only; not accuracy on real Reels.

## Problem

Fifteen of the 22 topics had no word in Devanagari and most had none in Hinglish, so a Hindi caption was rarely named. "Low coverage of Hindi" had been recorded as a limit, not looked into.

## Change

- Every topic now has everyday Hindi words in both scripts (`HINDI_TOPICS` in `src/shared/lexicon.ts`). No tone word was added, so this alone starts no reminder.
- Words that are mostly figurative are left out: safar, khel, rang, chand, a bare gaadi. So are शेयर ("share this") and sari (also "all").
- The Hinglish words are also found in other spellings. The check against an English dictionary found 14 look-alikes; all are blocked or are the same word.

## Result

The captions were written and saved before any word was added.

| Made-up captions | Before | Now |
| --- | --- | --- |
| First set, Hindi script | 5 of 22 | 20 of 22 |
| First set, Hinglish | 9 of 22 | 22 of 22 |
| Second set, Hindi script | 2 of 22 | 20 of 22 |
| Second set, Hinglish | 11 of 22 | 21 of 22 |
| Lines with no subject, wrongly named | 1 of 30 | 1 of 30 |

The same person wrote the captions and the words, so these numbers are flattering. On the owner's 61 real views nothing changed (28 with a topic before and after): only one of them is in Hindi script. English fixtures are unchanged.

## Still open

- Real Hindi and Hinglish accuracy needs the labelled Reels.
- Hindi tone words are few, and were left alone on purpose: they can start reminders.
