# Limits

## In one session: Reels

A reminder after a chosen number of Reels in one session: 10, 25, 50, 100 or 200. Off by default. It works like the time reminder and never looks at topics, tone or any label.

- **What counts:** every Reel view Doomscroll saves in the session, the number shown in the popup. Going back to a Reel counts again. Views that began before the limit was set do not count, and counting starts again after tracking is paused.
- **Exactly once:** the total is read from saved views each time, so a view delivered twice, or a restarted worker, cannot add to it.
- **When it appears:** as the view that reaches the limit is saved, which is when you move to the next Reel. If the tab is not in front, or reminders are paused, it waits for a later view.
- **Answers:** snooze for ten more Reels, take a break (counting starts again), or keep scrolling (no more in this session). A break or "keep scrolling" is accepted however long the dialog was left open; a snooze is not, once the session is over.
- **With other limits:** each can appear once. A limit waits at least one minute after any other reminder; only this one waits ten minutes after the session's time reminder.
- **Delivery:** the same code as the time reminder, including the desktop option and its fallback to the page.

## In one day: minutes, Reels, or both

- **What counts:** the viewing time and saved views Doomscroll already measures, from all sessions of the day. There is no second counter: a new day, or a limit switched on in the evening, starts from the views saved that day.
- **Once a day:** changing the limit gives that limit its own reminder. Switching the same one off and on does not.
- **Options:** a small card at 50, 75 or 90%; and *harder to pass*: "Keep scrolling" waits ten seconds and the question returns after five more minutes or ten more Reels. Every dialog can be closed.
- **Snooze:** five minutes or ten Reels, from the dialog or the popup.
- **Both a session and a daily limit reached at once:** one dialog, the daily one.
- **The day** is the date the computer shows, from local midnight to midnight, also on days of 23 or 25 hours. Time that runs over midnight is split. The last three dates are kept, so a flight back or a corrected clock returns to the same count without a second reminder. Flying east starts the new date at zero.
- **Pausing tracking** keeps the day's count and adds nothing. **Deleting history** starts the day again.
- It needs no label, caption or model, and works with minimal collection.

## Known gaps

- It is not shown for a view that ended over a minute ago.
- Tested in Chrome with a made-up feed, not on Instagram.

## Repetition and content goals

Not changed. The repetition reminder stays off by default. Better repetition detection and goals such as "less of one topic" need the human labels first. No category is ever treated as productive or unproductive.
