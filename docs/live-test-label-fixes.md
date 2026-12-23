# Fixes from the first live test (classifier v23)

Base: `ae8cd21` (`integration/recognition-next`, classifier v22).

The owner watched 61 views of 59 Reels with the rules build and exported them. The app's count matched the owner's. The export is private and is not in this repository; every caption in the tests is fictional.

## Labels

| Problem | Change |
|---|---|
| All three finance labels rested only on 📈 | 📈 and 📉 are no longer evidence. "index funds" was added, which the emoji had been hiding |
| 🖤 alone gave a sad tone | 🖤 is no longer evidence |
| "In love with" a city was romantic | It counts only when a person follows: a pronoun, "my wife", "a boy", "the way you …" |
| A breakup caption with #relationship and "couple goals" was romantic | When breakup words are written and 💔 or 🥀 is present, those emoji count, and breakup wins if it is at least as strong |

A breakup that wins narrowly scores below 0.6, so it cannot support a reminder.

## Results

| Set | Before | After |
|---|---|---|
| Fictional, used while writing the rules (21) | 14 of the first 20 | 21 |
| Fictional, scored once afterwards (22) | 14 | 22 |
| Watched-tone sets and rule benchmarks | 25/25 and 33/40; 62/67 and 43/48 | unchanged |

On the owner's 61 views, six changed (five Reels) and all were the ones reported wrong. **None of this is accuracy on real Reels.** The same author wrote the captions and the rules, and there are no human labels.

The breakup example was added to the first set after its first run. SHA-256 of the second set, `JSON.stringify(unseen)`, recorded before the rules: `ad84f2a2…f6622d`.

## Reminder setup

The 1-minute reminder did not appear in the live test. In Chrome with a simulated feed it appeared three times out of three, after 60 to 63 seconds, so the likely cause is a setting that was never saved. **This is not confirmed.** The setup box now:

- offers 1 minute, like the setting below it;
- says "Not saved yet" until the choice is saved;
- no longer undoes a change made in the section below while it is open.

## Limits

- "In love with" a person's name is no longer romantic by itself, because a name cannot be told from a place.
- 😭 alone still counts as sad.
- Missed topics from the test (film titles, qawwali) and `#relatable` counting as comedy are not addressed.
- Stored labels are re-read once after the update, as after any classifier change.
