# Simpler Settings

> Later the same day the personalized reminder moved into a closed part, **Experimental: personalized reminder**, in both the setup box and the reminder controls.

Done on 23 December 2026 in `feature/simple-settings`. Only the page changed: no setting was removed, none has a new default, and stored settings, reminder rules, permissions and saved data are as before.

## Counted

The normal build, a 1,000-pixel window, made-up data. A control is anything visible that can be pressed or changed; words are the visible words. Same script before and after.

| State | Controls | Words | Page height |
|---|---|---|---|
| New install, before Start tracking | 26 → 18 | 710 → 439 | 2,892 → 1,970 |
| Just started, setup box open | 34 → 16 | 1,030 → 493 | 3,950 → 2,227 |
| Just started, setup box closed | 25 → 17 | 730 → 389 | 2,827 → 1,849 |
| 40 Reels saved | 26 → 18 | 675 → 374 | 2,788 → 1,822 |

The earlier review counted 43 controls and 940 words in its own way, so compare only the numbers in this table. Fewer words does not prove people understand the page: nobody but the owner has used it.

## Where things are now

| Group | What is in it |
|---|---|
| Reminders | Time limit, Reel limit, repeated wording, personalized reminder, where reminders appear, how they work, Why no reminder?, Full status, one test button |
| Tracking and your data | Tracking switch, minimal collection, how long history is kept, Export reels, Delete history |
| What you watched | Why some Reels stay "Unknown", each day, sessions, creators |
| Advanced (closed) | Categories worth flagging, detection log export and interruptions export moved here; everything that was already here |

## Behaviour to know

- While the "Choose your reminders" box is open, it stands in for the reminder controls. Before, both were on the page.
- Changing a reminder with the normal controls counts as having chosen. Otherwise switching the last one off would bring the setup box up in place of the control just used. A browser test caught this.
- The test button follows "Show reminders": the Instagram page or the desktop.
- How soon the personalized reminder comes, and full-screen prompts, are still set only through "Walk me through choosing reminders".

Tests: `tests/simple-settings.test.js`. In the browser tests some steps changed (answer the setup box first, choose the desktop before testing it); no expectation did.
