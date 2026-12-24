# The 1-minute reminder that did not appear

In the owner's first live test (rules build `de228e3c8312`) a 1-minute reminder was expected and did not appear. This is what was tried on 23 December 2026. Each run waited a real minute on made-up pages in Chromium; none used Instagram.

| Situation | Test build `de228e3c8312` | Newer build `dbd7f2f49221` |
|---|---|---|
| Limit set in Settings, normal scrolling | Appeared, 62–67 s | Appeared, 63–74 s |
| Quick swipes | Appeared | Appeared |
| Instagram already open when the limit was set | Appeared | Appeared |
| Diagnostic panel on | Appeared | Appeared, 63 s (run on `9c0ceb45526c`, the build with the changes below) |
| Limit chosen in the setup box and saved | 1 minute was not offered; the smallest was 5 | Appeared |
| Limit chosen in the setup box, **Save not pressed** | **No reminder** | **No reminder**; the box says "Not saved yet" |
| Visit to a profile, or switching tabs | Not run | Appeared |

**What the first test's own times show:** one session of 178 seconds with 167 seconds counted. Watch time and the reminder use the same clock, so a saved 1-minute limit was due after about a minute. That build's setup box offered 5 minutes at the least, which cannot be reached in three minutes. The most likely cause is still that no 1-minute limit was saved. It is not confirmed, because the saved settings were not exported.

## Two real faults found by following the code

Both lose a correctly saved limit. Each was reproduced in Chromium for 95 seconds with a 1-minute limit, then fixed.

On 23 December 2026 the 1-minute reminder [appeared on the real page](release-candidate.md#first-check-on-real-instagram-without-an-account) after 64 seconds, for a visitor without an account.

| Situation | Before (`b13f122d8c2a`) | After |
|---|---|---|
| An automatic reminder appeared just before | No reminder; it was held back ten minutes | Appeared after 67 s |
| Chrome stopped the background worker between asking the page and hearing back | No reminder for the rest of the session | Appeared within 21 s |
| The first test's scrolling rhythm | Appeared, 68 s | Appeared, 65 s |

- A limit the person set now waits one minute after an automatic reminder. Automatic reminders still wait ten minutes after any other. With both limits set, the time reminder waits one minute after the Reel reminder; until this was fixed it waited ten, so a 1-minute limit seemed not to work. The Reel reminder still waits ten minutes after a time reminder.
- An unanswered limit reminder is asked for again after 15 seconds. The page remembers what it has shown, so it never appears twice there.
- An answer is honoured even when the worker stopped before noting that the reminder was shown.
- The popup now names the limit in force and the time left, or says that no reminder is switched on.

Neither fault explains the first test: no automatic reminder was due in it, and a stopped worker is rare. A repeat on Instagram is still needed.

By design, a reminder also does not appear when Instagram is not the window in use, after 90 seconds without moving the pointer, typing or scrolling, or a second time in one session.

## If it happens again

The extension now writes down why the clock stood still or a due reminder was not shown: which of eight things the page was doing, five reasons for refusing a time report, five for holding back a reminder, each with a count and the last time (`src/shared/limit-trace.ts`). **Why no reminder?** says it in words, and **Copy reminder report** gives it as text with the settings. If no limit was saved, the report says so in its first lines, which would settle the first test's question.

## Found on the way

Small reminder cards opened behind the diagnostic panel, which covers the same corner. The panel is now below every reminder and warning. The full-screen time and Reel-limit reminders share its old layer, so this does not explain the missing one.

Unsaved choices in the setup box now have a marked background.

## Whether the personalized reminder can start

It compares recent Reels with the previous 14 days, and needs reliable labels on 7 of those days and 20 reliable emotional labels. Until 23 December every screen said "waiting for more history", which is fair in the first week and misleading after that: a feed can go on for months without enough clear labels.

`src/shared/reminder-outlook.ts` now decides what the popup, Settings, the setup box and **Why no reminder?** say:

| State | When | What is said |
|---|---|---|
| Learning | First week, or the present pace would reach both numbers in 14 days | The two counts so far |
| May never start | Reels on 7 or more days, but the pace falls short | The counts, and to use a time or Reel limit |
| Too few days | Two weeks of history with Reels on fewer than 7 days | The same, and that there is no reason to watch more |
| Ready | Both numbers reached | What it still needs: 5 clearly emotional Reels among the latest 30, and how many the last check found |

Days whose labels are still being read again after an update are not judged. Nothing about when the reminder fires has changed, and the bar was not lowered: that would let single-word mistakes in ([why](DOOMSCROLL_FINAL_STRATEGIC_ASSESSMENT.md#11-notifications)).

Replayed on the owner's older history (826 views on 26 days, counts only), the message would have changed from "learning" to "may never start" on day 9 and stayed there.

Limits: "at the present pace" is a simple proportion, so it can change its mind when a feed changes. Someone who has just returned after a long break is told "too few days", which may stop being true a week later.
