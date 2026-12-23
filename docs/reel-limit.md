# Reel limit

A reminder after a chosen number of Reels in one session: 10, 25, 50, 100 or 200. Off by default. It works like the time reminder and never looks at topics, tone or any label.

- **What counts:** every Reel view Doomscroll saves in the session, the number shown in the popup. Going back to a Reel counts again. Views that began before the limit was set do not count.
- **Exactly once:** the total is read from saved views each time, so a view delivered twice, or a restarted worker, cannot add to it.
- **When it appears:** as the view that reaches the limit is saved, which is when you move to the next Reel. If the tab is not in front, or reminders are paused, it waits for a later view.
- **Answers:** snooze for ten more Reels, take a break (counting starts again), or keep scrolling (no more in this session).
- **With the time reminder:** each can appear once per session, at least ten minutes apart.
- **Delivery:** the same code as the time reminder, including the desktop option and its fallback to the page.

## Limits

- In the experimental build a view is saved after it is analysed, so on a slow computer the reminder can come some Reels late. It is not shown for a view that ended over a minute ago.
- Tested in Chrome with a made-up feed, not on Instagram.

## Repetition and content goals

Not changed. The repetition reminder stays off by default. Better repetition detection and goals such as "less of one topic" need the human labels first. No category is ever treated as productive or unproductive.
